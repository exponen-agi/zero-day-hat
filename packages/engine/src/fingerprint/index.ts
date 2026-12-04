import { readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { Dependency } from "../types.ts";
import { readNpmLockfile } from "./npm.ts";
import { parsePypiLockfile } from "./pypi.ts";

// Hand-written to mirror schemas/fingerprint.schema.json. T006 replaces it with a generated type.
export interface Fingerprint {
  schema_version: 1;
  generated_at: string;
  repo: { name: string; ref?: string };
  ecosystems: string[];
  dependencies: Dependency[];
}

/** Something the fingerprint does not cover, and why. `file` is relative to the repo root. */
export interface FingerprintProblem {
  file: string;
  message: string;
}

export interface FingerprintResult {
  fingerprint: Fingerprint;
  problems: FingerprintProblem[];
  /**
   * npm only, keyed by the objects in `fingerprint.dependencies`: whether another installed package
   * requires that installed copy (see readNpmLockfile). Not in the schema, so kept out of the fingerprint.
   */
  requiredByOthers: Map<Dependency, boolean>;
}

export interface BuildFingerprintOptions {
  /** Repo name. Defaults to the directory name. */
  name?: string;
  /** Branch, tag or commit the caller knows the tree is at. Not read from git here. */
  ref?: string;
  /** Clock for `generated_at`, for tests. */
  now?: Date;
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".venv", "venv", "dist", "build"]);
const REQUIREMENTS = /^requirements[\w.-]*\.txt$/;
const SUPPORTED = "package-lock.json, requirements*.txt, poetry.lock, uv.lock, Pipfile.lock";
// Lockfiles of the two v0.1 ecosystems that no parser here reads.
const UNSUPPORTED = new Set(["yarn.lock", "pnpm-lock.yaml", "pdm.lock"]);
// Manifest and the lockfile kinds that cover it, in the same folder or one above (workspaces).
const MANIFESTS: Record<string, string[]> = {
  "package.json": ["package-lock.json"],
  Pipfile: ["Pipfile.lock"],
  "pyproject.toml": ["poetry.lock", "uv.lock", "requirements"],
};

/** The kind of lockfile a file name is, or undefined when it is not one we read. */
function lockfileKind(name: string): { kind: string; ecosystem: string } | undefined {
  if (name === "package-lock.json") return { kind: name, ecosystem: "npm" };
  if (name === "poetry.lock" || name === "uv.lock" || name === "Pipfile.lock") return { kind: name, ecosystem: "PyPI" };
  if (REQUIREMENTS.test(name)) return { kind: "requirements", ecosystem: "PyPI" };
  return undefined;
}

/**
 * Builds the fingerprint of a repository from its lockfiles, at the root and in subfolders.
 * Only lockfiles are opened: no source file is read and nothing is executed. Manifests are
 * noticed by name only, to report one that has no lockfile.
 *
 * `fingerprint` validates against schemas/fingerprint.schema.json. Everything that was found but
 * could not be covered is in `problems`; an empty fingerprint with problems is not a clean result.
 */
export function buildFingerprint(repoPath: string, options: BuildFingerprintOptions = {}): FingerprintResult {
  const root = resolve(repoPath);
  const dependencies: Dependency[] = [];
  const problems: FingerprintProblem[] = [];
  const ecosystems = new Set<string>();
  const requiredByOthers = new Map<Dependency, boolean>();

  const walk = (dir: string, rel: string, above: Set<string>) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    const files = entries.filter((e) => e.isFile()).map((e) => e.name);
    const covered = new Set(above);
    for (const name of files) {
      const lockfile = lockfileKind(name);
      if (!lockfile) continue;
      covered.add(lockfile.kind);
      // A lockfile that cannot be parsed still means the ecosystem is present in the repo.
      ecosystems.add(lockfile.ecosystem);
      const file = rel + name;
      try {
        const text = readFileSync(join(dir, name), "utf8");
        if (lockfile.ecosystem === "npm") {
          const parsed = readNpmLockfile(text, file);
          dependencies.push(...parsed.dependencies);
          for (const [dep, required] of parsed.requiredByOthers) requiredByOthers.set(dep, required);
        } else {
          const parsed = parsePypiLockfile(text, file);
          dependencies.push(...parsed.dependencies);
          for (const s of parsed.skipped) {
            problems.push({ file, message: `${s.line ? `line ${s.line}: ` : ""}"${s.entry}" was not read: ${s.reason}` });
          }
        }
      } catch (err) {
        problems.push({ file, message: `Lockfile could not be read, so its packages are not covered: ${(err as Error).message}` });
      }
    }
    for (const name of files) {
      if (UNSUPPORTED.has(name)) {
        problems.push({ file: rel + name, message: `${name} is not a supported lockfile format, so its packages are not covered. Supported: ${SUPPORTED}.` });
      }
      const needs = MANIFESTS[name];
      if (needs && !needs.some((kind) => covered.has(kind))) {
        problems.push({ file: rel + name, message: `${name} has no supported lockfile (${needs.join(", ").replace("requirements", "requirements*.txt")}) in its folder or above it, so its packages are not covered.` });
      }
    }
    // Symlinks are not followed: isDirectory() is false for them.
    for (const e of entries) {
      if (!e.isDirectory() || SKIP_DIRS.has(e.name)) continue;
      try {
        walk(join(dir, e.name), `${rel}${e.name}/`, covered);
      } catch (err) {
        problems.push({ file: rel + e.name, message: `Folder could not be read: ${(err as Error).message}` });
      }
    }
  };
  walk(root, "", new Set());

  if (ecosystems.size === 0) {
    problems.push({ file: ".", message: `No supported lockfile found (${SUPPORTED}). Nothing was checked, so this is not a clean result.` });
  }
  return {
    fingerprint: {
      schema_version: 1,
      generated_at: (options.now ?? new Date()).toISOString(),
      repo: { name: options.name ?? basename(root), ...(options.ref ? { ref: options.ref } : {}) },
      ecosystems: [...ecosystems].sort(),
      dependencies,
    },
    problems,
    requiredByOthers,
  };
}
