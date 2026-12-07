import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateTriageOutput } from "./prompt.ts";
import type { TriageInput, TriageOutput } from "./types.ts";

const file = (cacheDir: string, key: string) => join(cacheDir, "llm", `${createHash("sha256").update(key).digest("hex")}.json`);

/** A cached output for the key, or null. A missing, corrupt or no-longer-valid entry is a miss. */
export function readCached(cacheDir: string | undefined, key: string, input: TriageInput): TriageOutput | null {
  if (!cacheDir) return null;
  try {
    const entry = JSON.parse(readFileSync(file(cacheDir, key), "utf8"));
    if (entry?.key !== key) return null;
    const checked = validateTriageOutput(entry.output, input);
    return checked.ok ? checked.output : null;
  } catch {
    return null;
  }
}

/** Best effort: a cache that cannot be written never fails a scan. */
export function writeCached(cacheDir: string | undefined, key: string, output: TriageOutput, source: { provider: string; model: string }, now = new Date()): void {
  if (!cacheDir) return;
  try {
    const target = file(cacheDir, key);
    mkdirSync(join(cacheDir, "llm"), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ key, ...source, created: now.toISOString(), output }));
    renameSync(tmp, target);
  } catch {
    // not cached
  }
}
