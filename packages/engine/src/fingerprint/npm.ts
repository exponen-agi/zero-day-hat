import type { Dependency } from "../types.ts";

interface LockPackage {
  name?: string;
  version?: string;
  dev?: boolean;
  link?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

const MARKER = "node_modules/";

/**
 * Reads an npm `package-lock.json` (lockfileVersion 2 or 3) and lists every installed package
 * version. Nothing is executed and nothing but names and versions is read.
 */
export function parseNpmLockfile(text: string, sourceFile: string): Dependency[] {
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
  const deps: Dependency[] = [];
  for (const [path, pkg] of Object.entries(lock.packages)) {
    const at = path.lastIndexOf(MARKER);
    // Paths without node_modules/ are the project itself or its workspaces; links point at those.
    if (at === -1 || pkg.link || !pkg.version) continue;
    const installedAs = path.slice(at + MARKER.length);
    deps.push({
      ecosystem: "npm",
      name: pkg.name ?? installedAs,
      version: pkg.version,
      direct: at === 0 && declared.has(installedAs),
      scope: pkg.dev ? "dev" : "prod",
      source_file: sourceFile,
    });
  }
  return deps;
}
