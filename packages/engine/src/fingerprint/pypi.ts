import type { Dependency } from "../types.ts";

/** A line or entry that was read but is not in the dependency list, with the reason. */
export interface SkippedEntry {
  /** 1-based line where the entry starts. Absent for JSON lockfiles. */
  line?: number;
  entry: string;
  reason: string;
}

export interface PypiLockfile {
  dependencies: Dependency[];
  skipped: SkippedEntry[];
}

// None of these files says which packages the project declared itself (that is in the
// manifest, which is not read), and the schema has no "unknown". false is the safe value: the
// usage stage may drop a direct dependency that the repo never imports, so calling a
// transitive package direct could hide a real finding. false only ever keeps a finding.
const DIRECT_UNKNOWN = false;

/**
 * Reads a pinned Python lockfile and lists every package version in it. The format is chosen
 * by file name: `poetry.lock`, `uv.lock`, `Pipfile.lock`, or a `.txt` requirements file.
 * Nothing is executed and nothing but names, versions and dev markers is read. Names are kept
 * as written; the match stage normalizes them.
 *
 * scope is "dev" only where the file says so (Pipfile.lock `develop`, poetry `category` or
 * `groups`). Everything else is "prod", so nothing is ranked down on a guess.
 */
export function parsePypiLockfile(text: string, sourceFile: string): PypiLockfile {
  const result: PypiLockfile = { dependencies: [], skipped: [] };
  const add = (name: string, version: string, scope: "prod" | "dev") =>
    result.dependencies.push({ ecosystem: "PyPI", name, version, direct: DIRECT_UNKNOWN, scope, source_file: sourceFile });
  const base = sourceFile.split(/[\\/]/).pop() ?? "";
  if (base === "Pipfile.lock") readPipfileLock(text, sourceFile, add, result.skipped);
  else if (base === "poetry.lock" || base === "uv.lock") readPackageTables(text, sourceFile, add, result.skipped);
  else if (base.endsWith(".txt")) readRequirements(text, add, result.skipped);
  else throw new Error(`${sourceFile} is not a supported Python lockfile (requirements .txt, poetry.lock, uv.lock, Pipfile.lock).`);
  return result;
}

type Add = (name: string, version: string, scope: "prod" | "dev") => void;

const PIN = /^([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(?:\[[^\]]*\])?\s*==\s*([^\s=,*]+)$/;
const OTHER_FILE = /^(-[rc]|--(requirement|constraint)(?=[\s=]|$))/;
const EDITABLE = /^(-e|--editable(?=[\s=]|$))/;

function readRequirements(text: string, add: Add, skipped: SkippedEntry[]): void {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    let logical = lines[i]!;
    // pip joins a line ending in a backslash with the next one before it strips comments.
    while (logical.endsWith("\\") && i + 1 < lines.length) logical = logical.slice(0, -1) + lines[++i]!;
    const entry = logical.replace(/(^|\s+)#.*$/, "").trim();
    if (!entry) continue;
    if (OTHER_FILE.test(entry)) {
      skipped.push({ line, entry, reason: "refers to another file, which is not followed; that file is read only if it is found as a lockfile itself" });
    } else if (EDITABLE.test(entry)) {
      skipped.push({ line, entry, reason: "editable install with no pinned version to match" });
    } else if (entry.startsWith("-")) {
      // Remaining options (--index-url, --require-hashes and so on) configure pip and name no package.
    } else {
      // Drop per-requirement options (--hash=…) and the environment marker after ";". A package
      // whose marker excludes this machine is still listed: the lockfile may be installed elsewhere.
      const pin = PIN.exec(entry.replace(/\s+--.*$/, "").split(";")[0]!.trim());
      if (pin) add(pin[1]!, pin[2]!, "prod");
      else if (/:\/\/|\s@\s|^[./]/.test(entry)) {
        skipped.push({ line, entry, reason: "URL, path or VCS requirement, not an exact name==version pin" });
      } else {
        skipped.push({ line, entry, reason: "not an exact name==version pin, so the installed version is unknown" });
      }
    }
  }
}

/**
 * poetry.lock and uv.lock. This is NOT a TOML parser: it reads line by line and looks only at
 * `name`, `version`, `category`, `groups` and `source` written on one line directly inside a
 * `[[package]]` table, which is how both tools write them. Sub-tables and other tables are ignored.
 */
function readPackageTables(text: string, sourceFile: string, add: Add, skipped: SkippedEntry[]): void {
  interface Pkg {
    line: number;
    name?: string;
    version?: string;
    dev: boolean;
    local: boolean;
  }
  const packages: Pkg[] = [];
  let current: Pkg | undefined; // set only while directly inside a [[package]] table
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (/^\[\[?[^[\]]+\]\]?\s*(#.*)?$/.test(line)) {
      current = undefined;
      if (line.startsWith("[[package]]")) packages.push((current = { line: i + 1, dev: false, local: false }));
      return;
    }
    if (!current) return;
    const str = /^(name|version|category)\s*=\s*"([^"]*)"/.exec(line);
    const groups = /^groups\s*=\s*\[(.*)\]/.exec(line);
    if (str?.[1] === "name") current.name = str[2];
    else if (str?.[1] === "version") current.version = str[2];
    // poetry before 1.5 wrote category = "main" | "dev"; poetry 2 writes groups = ["main", …].
    else if (str?.[1] === "category") current.dev = str[2] === "dev";
    else if (groups) current.dev = !groups[1]!.includes('"main"');
    // uv lists the project itself and its workspace members as editable or virtual packages.
    else if (/^source\s*=\s*\{\s*(editable|virtual)\s*=/.test(line)) current.local = true;
  });
  if (packages.length === 0 && !/^(\[metadata\]|version\s*=\s*\d|package\s*=\s*\[\s*\])/m.test(text)) {
    throw new Error(`${sourceFile}: no [[package]] tables found, so it does not look like a poetry.lock or uv.lock.`);
  }
  for (const pkg of packages) {
    if (!pkg.name) throw new Error(`${sourceFile}: the [[package]] table at line ${pkg.line} has no name.`);
    // Like the root project in an npm lockfile, the project's own packages are not dependencies.
    if (pkg.local) continue;
    if (pkg.version) add(pkg.name, pkg.version, pkg.dev ? "dev" : "prod");
    else skipped.push({ line: pkg.line, entry: pkg.name, reason: "the lockfile gives no version for this package, so it cannot be matched" });
  }
}

function readPipfileLock(text: string, sourceFile: string, add: Add, skipped: SkippedEntry[]): void {
  let lock: Record<string, Record<string, { version?: unknown }> | undefined> | null;
  try {
    lock = JSON.parse(text);
  } catch (err) {
    throw new Error(`${sourceFile} is not valid JSON: ${(err as Error).message}`);
  }
  if (typeof lock !== "object" || lock === null || (!lock.default && !lock.develop)) {
    throw new Error(`${sourceFile} has neither a "default" nor a "develop" section, so it is not a Pipfile.lock.`);
  }
  const seen = new Set<string>();
  for (const [section, scope] of [["default", "prod"], ["develop", "dev"]] as const) {
    for (const [name, entry] of Object.entries(lock[section] ?? {})) {
      const pin = /^==([^\s=,*]+)$/.exec(typeof entry?.version === "string" ? entry.version : "");
      if (!pin) {
        skipped.push({ entry: name, reason: `no "==" version in "${section}" (a VCS, path or editable entry), so it cannot be matched` });
      } else if (!seen.has(`${name}\0${pin[1]}`)) {
        // A package pinned in both sections is listed once, as prod.
        seen.add(`${name}\0${pin[1]}`);
        add(name, pin[1]!, scope);
      }
    }
  }
}
