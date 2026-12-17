import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ScanResult } from "./scan.ts";
import type { Finding } from "./types.ts";

/** The last scan of one repository, as saved on the user's machine. */
export interface StoredScan {
  /** Absolute path of the repository that was scanned. */
  repo: string;
  saved_at: string;
  result: ScanResult;
}

/** explain_finding and propose_fix were given an ID that is not in the last scan (contract error code). */
export class FindingNotFoundError extends Error {
  readonly code = "FINDING_NOT_FOUND";
}

/**
 * Where the last scan of a repository is kept: `<cacheRoot>/scans/<sha256 of the absolute repo
 * path>.json`. In the cache, never inside the repository, so scan still writes nothing there.
 */
export function scanFile(cacheRoot: string, repoPath: string): string {
  return join(cacheRoot, "scans", `${createHash("sha256").update(resolve(repoPath)).digest("hex")}.json`);
}

/**
 * Saves the whole scan result. It is also the full record of dropped findings (constitution IV),
 * so nothing is filtered out. Returns the file written.
 */
export function saveLastScan(cacheRoot: string, repoPath: string, result: ScanResult, now = new Date()): string {
  const file = scanFile(cacheRoot, repoPath);
  const stored: StoredScan = { repo: resolve(repoPath), saved_at: now.toISOString(), result };
  mkdirSync(join(cacheRoot, "scans"), { recursive: true });
  writeFileSync(file, JSON.stringify(stored));
  return file;
}

/** The last saved scan of a repository, or null when there is none. A corrupt file is an error. */
export function loadLastScan(cacheRoot: string, repoPath: string): StoredScan | null {
  const file = scanFile(cacheRoot, repoPath);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  let stored: StoredScan;
  try {
    stored = JSON.parse(text);
  } catch (err) {
    throw new Error(`the saved scan ${file} is not valid JSON (${(err as Error).message}); run zdh scan again`);
  }
  return stored.repo === resolve(repoPath) ? stored : null;
}

/** The finding with this ID in a saved scan. Throws FindingNotFoundError when there is no scan or no such finding. */
export function findFinding(result: ScanResult | null, id: string): Finding {
  const finding = result?.findings.find((f) => f.id === id);
  if (finding) return finding;
  // A finding merged into another one (mergeAliasedFindings) is found by its old ID: that ID is
  // an alias of the kept finding, on the same installed copy.
  const merged = result?.findings.find((f) => {
    const rest = f.id.slice(f.advisory.id.length);
    return id.endsWith(rest) && (f.advisory.aliases ?? []).includes(id.slice(0, id.length - rest.length));
  });
  if (merged) return merged;
  throw new FindingNotFoundError(
    result
      ? `finding ${id} is not in the last scan of this repository; run zdh scan first, then use an ID it printed`
      : `no saved scan for this repository, so finding ${id} cannot be found; run zdh scan first`,
  );
}
