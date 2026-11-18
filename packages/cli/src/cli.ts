#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { cacheDir, createOsvClient, loadFeed, parseOverlays, scan, type FeedStatus, type Overlay, type Verifier } from "@zero-day-hat/engine";

const USAGE = `Usage:
  zdh scan [path] [--json] [--offline] [--feed-dir <dir>] [--max-feed-age-hours N]
  zdh feed-status [--json] [--feed-dir <dir>] [--max-feed-age-hours N]

Exit codes: 0 nothing surfaced, 1 surfaced findings, 2 error.
Cache: $ZDH_CACHE_DIR, else the OS cache directory plus zero-day-hat.`;

// No Sigstore library is installed yet, so no signature can be checked. Every feed is refused,
// and scan runs match only. When a real verifier is added, set VERIFIER_AVAILABLE with it.
const VERIFIER_AVAILABLE = false;
const UNAVAILABLE = "signature verification is not available in this build";
const verifier: Verifier = { verify: async () => ({ ok: false, signer: null, reason: UNAVAILABLE }) };
const ENGINE_VERSION: string = JSON.parse(readFileSync(new URL("../../engine/package.json", import.meta.url), "utf8")).version;

const unverified = (failure: string): FeedStatus => ({
  version: null,
  signature_verified: false,
  signer: null,
  generated_at: null,
  age_hours: null,
  tiers: null,
  min_engine_version: null,
  engine_compatible: false,
  failure,
  warnings: [],
});

async function feed(root: string, feedDir: string | undefined, maxAgeHours: number): Promise<{ status: FeedStatus; overlays: Overlay[]; warnings: string[] }> {
  if (feedDir === undefined && !existsSync(join(root, "feed", "verified"))) {
    return { status: unverified("no feed: none was given with --feed-dir and none is stored in the cache"), overlays: [], warnings: [] };
  }
  const loaded = await loadFeed({ candidateDir: feedDir, cacheDir: root, verifier, maxAgeHours, engineVersion: ENGINE_VERSION });
  if (!loaded.status.signature_verified) return { status: loaded.status, overlays: [], warnings: [] };
  // Only a stored bundle can get here: loadFeed trusts the signer recorded when it was stored.
  // This build cannot have stored it and cannot check it, so it is not used or called verified.
  if (!VERIFIER_AVAILABLE) {
    return { status: unverified(`a stored feed bundle (${loaded.status.version}) is in the cache, but this build cannot verify signatures, so it is not used`), overlays: [], warnings: [] };
  }
  const parsed = parseOverlays(loaded.files);
  return { status: loaded.status, overlays: parsed.overlays, warnings: parsed.refused.map((r) => r.reason) };
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean", default: false },
      offline: { type: "boolean", default: false },
      "feed-dir": { type: "string" },
      "max-feed-age-hours": { type: "string", default: "48" },
    },
  });
  const [command, path, ...extra] = positionals;
  const maxAgeHours = Number(values["max-feed-age-hours"]);
  if (!Number.isFinite(maxAgeHours) || maxAgeHours < 0) throw new UsageError("--max-feed-age-hours must be a number of hours");
  if (extra.length || (command === "feed-status" && path !== undefined)) throw new UsageError("too many arguments");
  const root = cacheDir();
  const feedDir = values["feed-dir"] === undefined ? undefined : resolve(values["feed-dir"]);

  if (command === "feed-status") {
    const { status } = await feed(root, feedDir, maxAgeHours);
    if (values.json) console.log(JSON.stringify(status, null, 2));
    else {
      console.log(`feed: ${status.version ?? "none in use"}`);
      console.log(`signature verified: ${status.signature_verified ? "yes" : "no"}`);
      if (status.age_hours !== null) console.log(`age: ${status.age_hours} hours`);
      if (status.failure) console.log(`failure: ${status.failure}`);
      for (const w of status.warnings) console.log(`warning: ${w}`);
    }
    return 0;
  }
  if (command !== "scan") throw new UsageError(command ? `unknown command ${command}` : "no command");

  const loaded = await feed(root, feedDir, maxAgeHours);
  const osv = createOsvClient({ cacheDir: join(root, "osv"), offline: values.offline });
  const result = await scan({ path: resolve(path ?? "."), osv, feed: loaded.status, overlays: loaded.overlays });
  result.warnings.push(...loaded.warnings);
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else {
    const { surfaced, watch, dropped } = result.summary;
    console.log(`zdh scan ${path ?? "."}: ${surfaced} surfaced, ${watch} watch, ${dropped} dropped (${result.findings.length} findings)`);
    for (const f of result.findings.filter((x) => x.disposition === "surfaced")) {
      const { ecosystem, name, version, location } = f.subject;
      console.log(`SURFACED ${f.advisory.id} ${ecosystem} ${name}@${version}${location ? ` (${location})` : ""}: ${f.reason}`);
    }
    for (const w of result.warnings) console.log(`warning: ${w}`);
  }
  return result.summary.surfaced > 0 ? 1 : 0;
}

class UsageError extends Error {}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  const usage = err instanceof UsageError || (err as { code?: string }).code?.startsWith("ERR_PARSE_ARGS");
  console.error(`zdh: ${(err as Error).message}${usage ? `\n\n${USAGE}` : ""}`);
  process.exitCode = 2;
}
