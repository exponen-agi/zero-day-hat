#!/usr/bin/env node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  cacheDir,
  cachedAdvisory,
  createOsvClient,
  downloadFeed,
  explainFinding,
  feedVerifierFromEnv,
  findFinding,
  importFeed,
  joinedOverlay,
  loadFeed,
  loadLastScan,
  parseOverlays,
  proposeFix,
  relatedFindings,
  saveLastScan,
  scan,
  unreviewedWarning,
  type Explanation,
  type FeedStatus,
  type FixProposal,
  type Overlay,
  type Verifier,
} from "@zero-day-hat/engine";

const USAGE = `Usage:
  zdh scan [path] [--json] [--offline] [--feed-dir <dir>] [--max-feed-age-hours N]
  zdh feed-status [--json] [--feed-dir <dir>] [--max-feed-age-hours N]
  zdh feed-update [--tag <vX.Y.Z|latest>] [--from-dir <dir>] [--json] [--max-feed-age-hours N]
  zdh explain <finding-id> [path] [--json]
  zdh propose-fix <finding-id> [path] [--json]

explain and propose-fix read the last scan of [path], saved by zdh scan. propose-fix changes nothing.
feed-update is the only command that downloads the feed (a GitHub release, default latest);
--from-dir takes the release files from a directory instead. A feed is used only once verified.
Exit codes: scan 0 nothing surfaced, 1 surfaced findings, 2 nothing was checked (no dependency of
a supported ecosystem was read); the others 0 on success; 2 error, and feed-update 2 when the
release was refused.
Cache: $ZDH_CACHE_DIR, else the OS cache directory plus zero-day-hat.
Feed signer policy: $ZDH_FEED_IDENTITY (anchored regular expression), $ZDH_FEED_ISSUER and, for a
private Sigstore, $ZDH_FEED_TRUSTED_ROOT. The defaults are the feed repository's release workflow.`;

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
  let verifier: Verifier;
  try {
    verifier = feedVerifierFromEnv();
  } catch (err) {
    // A bad ZDH_FEED_* setting means no feed is checked, so none is used. Never a silent fallback.
    return { status: unverified(`signature verification is not configured: ${(err as Error).message}`), overlays: [], warnings: [] };
  }
  const loaded = await loadFeed({ candidateDir: feedDir, cacheDir: root, verifier, maxAgeHours, engineVersion: ENGINE_VERSION });
  if (!loaded.status.signature_verified) return { status: loaded.status, overlays: [], warnings: [] };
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
      tag: { type: "string" },
      "from-dir": { type: "string" },
      "max-feed-age-hours": { type: "string", default: "48" },
    },
  });
  const [command, ...args] = positionals;
  const takesId = command === "explain" || command === "propose-fix";
  const [id, path, ...extra] = takesId ? args : [undefined, ...args];
  const maxAgeHours = Number(values["max-feed-age-hours"]);
  if (!Number.isFinite(maxAgeHours) || maxAgeHours < 0) throw new UsageError("--max-feed-age-hours must be a number of hours");
  if (extra.length || ((command === "feed-status" || command === "feed-update") && path !== undefined)) throw new UsageError("too many arguments");
  if (command !== "feed-update" && (values.tag !== undefined || values["from-dir"] !== undefined)) throw new UsageError("--tag and --from-dir are for feed-update");
  if (command === "feed-update" && values["feed-dir"] !== undefined) throw new UsageError("feed-update takes --from-dir, not --feed-dir");
  const root = cacheDir();
  const feedDir = values["feed-dir"] === undefined ? undefined : resolve(values["feed-dir"]);

  if (command === "feed-status") {
    printStatus((await feed(root, feedDir, maxAgeHours)).status, values.json);
    return 0;
  }
  if (command === "feed-update") {
    if (values.tag !== undefined && values["from-dir"] !== undefined) throw new UsageError("--tag and --from-dir cannot be used together");
    // A fresh, empty candidate directory beside the stored feed. Only loadFeed decides whether
    // anything in it is kept; the candidate itself is always removed.
    mkdirSync(join(root, "feed"), { recursive: true });
    const tmp = mkdtempSync(join(root, "feed", "download-"));
    try {
      const fromDir = values["from-dir"];
      if (fromDir !== undefined) importFeed(resolve(fromDir), tmp);
      else await downloadFeed({ tag: values.tag ?? "latest", destDir: tmp });
      const { status } = await feed(root, tmp, maxAgeHours);
      printStatus(status, values.json);
      return status.failure ? 2 : 0;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  if (takesId) {
    if (!id) throw new UsageError(`${command} needs a finding ID`);
    const repoPath = resolve(path ?? ".");
    // FindingNotFoundError when there is no saved scan or no such ID; it says to run zdh scan first.
    const saved = loadLastScan(root, repoPath)?.result ?? null;
    const finding = findFinding(saved, id);
    const loaded = await feed(root, feedDir, maxAgeHours);
    // Read offline from the cache that zdh scan filled: neither command calls the network.
    const osvCacheDir = join(root, "osv");
    if (command === "explain") {
      const explanation = await explainFinding(finding, { osvCacheDir, overlays: loaded.overlays, feed_version: loaded.status.version });
      if (values.json) console.log(JSON.stringify(explanation, null, 2));
      else printExplanation(explanation);
      return 0;
    }
    const record = (await cachedAdvisory(osvCacheDir, finding))?.record ?? null;
    const related = await relatedFindings(saved!.findings, finding, osvCacheDir);
    const proposal = proposeFix(finding, repoPath, record, { overlay: joinedOverlay(finding, loaded.overlays, loaded.status.version), related });
    if (values.json) {
      console.log(JSON.stringify(proposal, null, 2));
      console.error(DRY_RUN);
    } else printProposal(proposal);
    return 0;
  }
  if (command !== "scan") throw new UsageError(command ? `unknown command ${command}` : "no command");

  const loaded = await feed(root, feedDir, maxAgeHours);
  const client = createOsvClient({ cacheDir: join(root, "osv"), offline: values.offline });
  // Counts the packages looked up. None means nothing was checked, which is not a clean result.
  let checked = 0;
  const osv = { queryPackage: (...a: Parameters<typeof client.queryPackage>) => (checked++, client.queryPackage(...a)) };
  const repoPath = resolve(path ?? ".");
  const result = await scan({ path: repoPath, osv, feed: loaded.status, overlays: loaded.overlays });
  result.warnings.push(...loaded.warnings);
  // Kept in the cache for explain and propose-fix, dropped findings included (constitution IV).
  try {
    saveLastScan(root, repoPath, result);
  } catch (err) {
    result.warnings.push(`the scan result could not be saved, so explain and propose-fix cannot use it: ${(err as Error).message}`);
  }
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
  if (checked === 0) {
    console.error(`zdh: nothing was checked: no dependency of a supported ecosystem (npm, PyPI) was read under ${repoPath}. This is not a clean result.`);
    return 2;
  }
  return result.summary.surfaced > 0 ? 1 : 0;
}

const DRY_RUN = "Nothing was changed. Applying a fix needs your approval (v0.3).";

function printStatus(status: FeedStatus, json: boolean) {
  if (json) return console.log(JSON.stringify(status, null, 2));
  console.log(`feed: ${status.version ?? "none in use"}`);
  console.log(`signature verified: ${status.signature_verified ? "yes" : "no"}`);
  if (status.age_hours !== null) console.log(`age: ${status.age_hours} hours`);
  if (status.failure) console.log(`failure: ${status.failure}`);
  for (const w of status.warnings) console.log(`warning: ${w}`);
}

function printExplanation(e: Explanation) {
  const { ecosystem, name, version, location } = e.subject;
  const a = e.advisory;
  console.log(`${a.id} ${ecosystem} ${name}@${version}${location ? ` (${location})` : ""}: ${e.disposition}`);
  console.log(`reason: ${e.reason}`);
  console.log(`advisory: ${a.id}${a.aliases.length ? `, aliases ${a.aliases.join(", ")}` : ""}, severity: ${a.severity || "none given upstream"}, source: ${a.source}`);
  if (a.summary !== null) console.log(`summary: ${a.summary}`);
  for (const r of a.references) console.log(`reference: ${r.url}`);
  console.log(`upstream: ${a.upstream}`);
  console.log("stages:");
  for (const s of e.stages) console.log(`  ${s.name}: ${s.status}, ${s.reason}`);
  console.log(`overlay: ${e.overlay.note}`);
  for (const ev of e.overlay.evidence) console.log(`  evidence: ${ev.url} (${ev.title})`);
  const p = e.overlay.provenance;
  if (p?.reviewed) console.log(`overlay review: reviewed by ${p.reviewed_by.join(", ")} on ${p.reviewed_on}, drafted by ${p.drafted_by}`);
  const warning = unreviewedWarning(e);
  if (warning) console.log(`warning: ${warning}`);
  console.log(`exploit status: ${e.exploit_status.status} (${e.exploit_status.source})`);
  if (e.limits.length === 0) console.log("limits: none, every stage decided");
  else console.log(`limits:\n${e.limits.map((l) => `  - ${l}`).join("\n")}`);
}

function printProposal(p: FixProposal) {
  const list = (items: string[]) => (items.length ? items.map((i) => `\n  - ${i}`).join("") : " none");
  console.log(p.finding_id);
  console.log(`kind: ${p.kind}`);
  console.log(`summary: ${p.summary}`);
  if (p.diff) console.log(`diff:\n${p.diff.trimEnd()}`);
  console.log(`test plan:${list(p.test_plan)}`);
  console.log(`mitigations:${list(p.mitigations)}`);
  console.log(DRY_RUN);
}

class UsageError extends Error {}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  const usage = err instanceof UsageError || (err as { code?: string }).code?.startsWith("ERR_PARSE_ARGS");
  console.error(`zdh: ${(err as Error).message}${usage ? `\n\n${USAGE}` : ""}`);
  process.exitCode = 2;
}
