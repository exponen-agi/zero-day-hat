import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Overlay, Stage, Subject } from "../types.ts";
import { normalizeName } from "../versions.ts";

// Stage 2 (FR-014): import and symbol-reference checks only, no call graph. Everything here
// reads local files and nothing leaves the machine. A wrong drop hides a real finding, so the
// stage drops only when every way it knows of loading the package has been ruled out.

const MAX_BYTES = 1024 * 1024;
const SOURCE: Record<string, RegExp> = {
  npm: /\.(?:[cm]?[jt]s|[jt]sx|vue|svelte)$/,
  PyPI: /\.pyw?$/,
};
const ANY_SOURCE = new RegExp(Object.values(SOURCE).map((r) => r.source).join("|"));
// Third-party or generated trees. A directory merely named build or dist may hold hand-written
// scripts, so those are scanned.
const SKIP_DIRS = new Set(["node_modules", ".git", "__pycache__"]);
// Declaring a dependency is not a use of it. package.json is handled apart for its scripts.
const MANIFEST =
  /^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|pyproject\.toml|uv\.lock|poetry\.lock|Pipfile|Pipfile\.lock|setup\.py|setup\.cfg|(?:requirements|constraints)[^/]*\.(?:txt|in))$/;

export interface RepoFiles {
  /** Paths relative to the repository root, with forward slashes. */
  files: { path: string; text: string }[];
  /** Why the scan is not complete, one entry per file or directory. Any entry forbids a drop. */
  incomplete: string[];
}

/** Reads the repository's own files once, so that one scan can check many findings. */
export function readRepo(root: string): RepoFiles {
  const repo: RepoFiles = { files: [], incomplete: [] };
  const walk = (dir: string, rel: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch (err) {
      repo.incomplete.push(`${rel || "."} could not be listed (${(err as Error).message})`);
      return;
    }
    if (entries.some((e) => e.name === "pyvenv.cfg")) return; // a Python virtual environment
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) repo.incomplete.push(`${path} is a symlink and was not followed`);
      else if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), path);
      } else if (e.isFile()) {
        try {
          if (statSync(join(dir, e.name)).size > MAX_BYTES) {
            if (ANY_SOURCE.test(e.name)) repo.incomplete.push(`${path} is larger than ${MAX_BYTES} bytes and was not read`);
          } else repo.files.push({ path, text: readFileSync(join(dir, e.name), "utf8") });
        } catch (err) {
          repo.incomplete.push(`${path} could not be read (${(err as Error).message})`);
        }
      }
    }
  };
  walk(root, "");
  return repo;
}

export interface UsageInput {
  overlay: Overlay | null;
  subject: Pick<Subject, "ecosystem" | "name">;
  /**
   * From the fingerprint. `required_by_others` says whether another installed package also
   * depends on this one; scan.ts fills it from the npm lockfile's dependents. Without it there
   * is no drop.
   */
  dependency?: { direct: boolean; required_by_others?: boolean };
  repo?: RepoFiles;
}

interface Import {
  module: string;
  names: string[];
  line: number;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lineAt = (text: string, index: number) => text.slice(0, index).split("\n").length;
const word = (s: string, flags = "") => new RegExp(`(?<![\\w$-])${s}(?![\\w$-])`, flags);

function jsImports(text: string): { imports: Import[]; dynamic: number | null } {
  const imports: Import[] = [];
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(["'`])([^"'`\n$]+)\1/g)) {
    imports.push({ module: m[2]!, names: [], line: lineAt(text, m.index) });
  }
  // A computed argument can name any package. One that starts with ./ or / can only name a file.
  for (const m of text.matchAll(/\b(?:require|import)\s*\(\s*/g)) {
    const arg = text.slice(m.index + m[0].length, m.index + m[0].length + 400);
    if (!/^(["'`])[^"'`\n$]*\1\s*[,)]/.test(arg) && !/^["'`][./]/.test(arg)) return { imports, dynamic: lineAt(text, m.index) };
  }
  return { imports, dynamic: null };
}

function pyImports(text: string): { imports: Import[]; dynamic: number | null } {
  const imports: Import[] = [];
  const first = (s: string) => s.trim().split(/\s+/)[0] ?? "";
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([^\n]+)/gm)) {
    for (const part of m[1]!.split(",")) imports.push({ module: first(part), names: [], line: lineAt(text, m.index) });
  }
  for (const m of text.matchAll(/^[ \t]*from[ \t]+([\w.]+)[ \t]+import[ \t]+(\([^)]*\)|[^\n]*)/gm)) {
    const names = m[2]!.replace(/[()\\]/g, " ").split(",").map(first).filter(Boolean);
    imports.push({ module: m[1]!, names, line: lineAt(text, m.index) });
  }
  const dyn = /\b(?:import_module|__import__)\s*\(/.exec(text);
  return { imports, dynamic: dyn ? lineAt(text, dyn.index) : null };
}

const under = (module: string, root: string, sep: string) => module === root || module.startsWith(root + sep);

/** Stage 2: does the repository's own code import the affected package and name the affected symbol? */
export function checkUsage({ overlay, subject, dependency, repo }: UsageInput): Stage {
  if (!overlay) return { status: "skipped", reason: "no overlay for this advisory" };
  const { ecosystem, name } = subject;
  const wanted = normalizeName(ecosystem, name);
  const symbols = (overlay.affected_symbols ?? []).filter((s) => normalizeName(ecosystem, s.package) === wanted);
  if (symbols.length === 0) {
    return { status: "skipped", reason: `overlay ${overlay.id} lists no affected symbols for ${name}` };
  }
  const unknown = (reason: string): Stage => ({ status: "unknown", reason: `${reason}, so it is not dropped` });
  const source = SOURCE[ecosystem];
  if (!source) return unknown(`there is no usage check for ${ecosystem} packages`);
  if (!repo) return unknown("no repository path was given to scan");

  const py = ecosystem === "PyPI";
  const sep = py ? "." : "/";
  const modules = symbols.filter((s) => s.kind === "module").map((s) => s.symbol);
  // The names a symbol can be found under: the last identifier of a function or class symbol.
  const idents = symbols
    .filter((s) => s.kind === "function" || s.kind === "class")
    .map((s) => s.symbol.match(/[A-Za-z_$][\w$]*/g)?.at(-1))
    .filter((s): s is string => Boolean(s));
  // PyPI: the distribution name is not the import name (PyYAML is imported as yaml). The name
  // with underscores is a guess that may confirm a use. Only a module symbol states an import path.
  const roots = py ? [...new Set([wanted.replace(/-/g, "_"), ...modules.map((m) => m.split(".")[0]!.toLowerCase())])] : [name];
  const isPackage = (module: string) => roots.some((r) => under(py ? module.toLowerCase() : module, r, sep));
  const isAffectedModule = (i: Import) =>
    modules.some((m) => under(i.module, m, sep) || i.names.some((n) => `${i.module}.${n}` === m));

  let imported: string | null = null;
  let dynamic: string | null = null;
  let named: string | null = null;
  for (const { path, text } of repo.files) {
    if (!source.test(path)) continue;
    const { imports, dynamic: dynamicLine } = py ? pyImports(text) : jsImports(text);
    if (dynamicLine !== null) dynamic ??= `${path}:${dynamicLine}`;
    const ident = idents.map((id) => ({ id, at: word(escape(id)).exec(text) })).find((x) => x.at);
    if (ident) named ??= `${ident.id} at ${path}:${lineAt(text, ident.at!.index)}`;
    const hits = imports.filter((i) => isPackage(i.module));
    if (hits.length === 0) continue;
    const module = hits.find(isAffectedModule);
    if (module) return { status: "pass", reason: `affected module ${module.module} is imported at ${path}:${module.line}` };
    if (ident) {
      return { status: "pass", reason: `${name} is imported in ${path} and ${ident.id} is referenced at ${path}:${lineAt(text, ident.at!.index)}` };
    }
    imported ??= `${path}:${hits[0]!.line}`;
  }

  const listed = symbols.map((s) => s.symbol).join(", ");
  if (imported) {
    return unknown(`${name} is imported at ${imported} but ${listed} is not referenced by name there; it may be reached inside the package`);
  }
  const other = symbols.find((s) => !modules.includes(s.symbol) && !idents.some((id) => s.symbol.endsWith(id)));
  if (other) return unknown(`${other.symbol} is a ${other.kind}, which an import and symbol check cannot look for`);
  if (!dependency?.direct) {
    return unknown(`${name} is a transitive dependency (or its origin is not known): the repository's own code not importing it proves nothing`);
  }
  if (dependency.required_by_others !== false) {
    return unknown(`it is not known that no other installed package also loads ${name}`);
  }
  if (py && modules.length < symbols.length) {
    return unknown(`the import name of ${name} cannot be derived from the overlay for ${listed}`);
  }
  if (repo.incomplete.length) return unknown(`the scan is incomplete: ${repo.incomplete[0]}`);
  if (dynamic) return unknown(`a module is loaded by a computed name at ${dynamic}`);
  if (named) return unknown(`${name} is not imported, but the name ${named} could be the affected symbol`);
  // Loaded by name from a config file, or run as a command, without any import statement.
  const mentions = [py ? wanted.split("-").map(escape).join("[-_.]+") : escape(name), ...(py ? roots.map(escape) : [])];
  const mention = word(`(?:${mentions.join("|")})`, py ? "i" : "");
  for (const { path, text } of repo.files) {
    const base = path.split("/").at(-1)!;
    if (MANIFEST.test(base)) continue;
    let searched = text;
    if (base === "package.json") {
      try {
        searched = Object.values(JSON.parse(text).scripts ?? {}).join("\n");
      } catch {
        return unknown(`${path} could not be parsed`);
      }
    }
    const at = mention.exec(searched);
    if (at) return unknown(`${name} is not imported, but ${path} names it (it may be loaded by name or run as a command)`);
  }
  // A repository whose code is in another language (npm for build tooling in a Go project), or in
  // file types this stage does not read, imports nothing it could see.
  if (!repo.files.some((f) => source.test(f.path))) {
    return unknown(`no ${ecosystem} source files were found in the repository, so the absence of an import of ${name} proves nothing`);
  }
  return {
    status: "drop",
    reason:
      `${name} is a direct dependency that no other installed package requires, and none of the ${repo.files.length} files ` +
      `in the repository imports ${roots.join(" or ")}, names it, or references ${listed} (overlay ${overlay.id})`,
  };
}
