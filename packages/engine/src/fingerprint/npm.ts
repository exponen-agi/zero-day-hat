import type { Dependency } from "../types.ts";

interface LockPackage {
  name?: string;
  version?: string;
  dev?: boolean;
  link?: boolean;
  resolved?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

export interface NpmLockfile {
  dependencies: Dependency[];
  /**
   * For each entry of `dependencies` (by identity, one per installed path): whether another
   * installed package, a workspace included, requires it. In memory only: the fingerprint schema
   * has no such field. True whenever the lockfile cannot settle it, because a wrong false lets the
   * usage stage hide a finding.
   */
  requiredByOthers: Map<Dependency, boolean>;
}

const MARKER = "node_modules/";

/**
 * Reads an npm `package-lock.json` (lockfileVersion 2 or 3) and lists every installed package
 * version. Nothing is executed and nothing but names and versions is read.
 */
export function parseNpmLockfile(text: string, sourceFile: string): Dependency[] {
  return readNpmLockfile(text, sourceFile).dependencies;
}

/** The lockfile path Node loads `name` from when `from` requires it: its own node_modules, then each parent folder's. */
function resolveFrom(packages: Record<string, LockPackage>, from: string, name: string): string | undefined {
  for (let dir = from; ; dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "") {
    // Node does not look for node_modules/node_modules.
    if (dir.slice(dir.lastIndexOf("/") + 1) !== "node_modules") {
      const candidate = `${dir ? dir + "/" : ""}${MARKER}${name}`;
      if (packages[candidate]) return candidate;
    }
    if (dir === "") return undefined;
  }
}

/** parseNpmLockfile, plus which installed packages another installed package requires. */
export function readNpmLockfile(text: string, sourceFile: string): NpmLockfile {
  let lock: { lockfileVersion?: number; packages?: Record<string, LockPackage> };
  try {
    lock = JSON.parse(text);
  } catch (err) {
    throw new Error(`${sourceFile} is not valid JSON: ${(err as Error).message}`);
  }
  if (!lock.packages) {
    // v1 has no root entry, so direct and transitive cannot be told apart from the lockfile alone.
    throw new Error(
      `${sourceFile}: lockfileVersion ${lock.lockfileVersion ?? "unknown"} is not supported. ` +
        "Regenerate it with npm 7 or newer (lockfileVersion 2 or 3).",
    );
  }
  const root = lock.packages[""] ?? {};
  const declared = new Set([
    ...Object.keys(root.dependencies ?? {}),
    ...Object.keys(root.devDependencies ?? {}),
    ...Object.keys(root.optionalDependencies ?? {}),
  ]);
  const packages = lock.packages;
  // Lockfile paths that some package other than the root requires.
  const required = new Set<string>();
  const everyCopy = (name: string) => {
    for (const [path, pkg] of Object.entries(packages)) {
      if (path.endsWith(`/${MARKER}${name}`) || path === MARKER + name || pkg.name === name) required.add(path);
    }
  };
  for (const [from, pkg] of Object.entries(packages)) {
    // The root is the project itself. Every other entry, workspaces included, is another package.
    // devDependencies of an installed package are counted although npm does not install them.
    if (from === "" || pkg.link) continue;
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.devDependencies })) {
      const to = resolveFrom(packages, from, name);
      // A name the lockfile cannot place could be any installed copy.
      if (to === undefined) everyCopy(name);
      else {
        required.add(to);
        const target = packages[to]!;
        if (target.link && target.resolved) required.add(target.resolved);
      }
    }
    // Which copy satisfies a peer is decided by the installing tree, so every copy counts.
    for (const name of Object.keys(pkg.peerDependencies ?? {})) everyCopy(name);
  }

  const deps: Dependency[] = [];
  const requiredByOthers = new Map<Dependency, boolean>();
  for (const [path, pkg] of Object.entries(packages)) {
    const at = path.lastIndexOf(MARKER);
    // Paths without node_modules/ are the project itself or its workspaces; links point at those.
    if (at === -1 || pkg.link || !pkg.version) continue;
    const installedAs = path.slice(at + MARKER.length);
    const dep: Dependency = {
      ecosystem: "npm",
      name: pkg.name ?? installedAs,
      version: pkg.version,
      direct: at === 0 && declared.has(installedAs),
      scope: pkg.dev ? "dev" : "prod",
      source_file: sourceFile,
    };
    deps.push(dep);
    requiredByOthers.set(dep, required.has(path));
  }
  return { dependencies: deps, requiredByOthers };
}
