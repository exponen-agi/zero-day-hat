#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { cacheDir, createFakeProvider, createOsvClient, parseNpmLockfile, scan } from "@zero-day-hat/engine";
import { formatPilot, parseLabels, runPilot, type SavedScan } from "./pilot.ts";
import { osvQueryApi, runReplay, verifyAgainstOsv, type ReplayCase } from "./replay.ts";
import { runTriageEval, type TriageCase } from "./triage.ts";

const USAGE = `Usage:
  replay <dataset.json> [--offline] [--json]   run the dataset through stage 1 (match)
  verify <dataset.json>                        check the dataset itself against the OSV query API
  stage1 <package-lock.json> [--offline] [--json]
                                               stage-1 counts for one npm lockfile
  triage <dataset.json> [--json]               score the LLM triage dataset with the offline fake provider
                                               (no network, no key); exit 1 below the threshold
  pilot <labels.json> (--scan <saved scan.json> | --repo <path>) [--offline] [--json]
                                               join person-made labels to findings (SC-002, SC-003);
                                               exit 1 if a finding labelled relevant was dropped.
                                               --repo scans live, match only (no feed)

OSV responses are cached under <cache>/osv, where <cache> is $ZDH_CACHE_DIR or the OS cache
directory plus zero-day-hat (on Linux ~/.cache/zero-day-hat).`;

const [command, file, ...flags] = process.argv.slice(2);
if (!command || !file || !["replay", "verify", "stage1", "pilot", "triage"].includes(command)) {
  console.error(USAGE);
  process.exit(2);
}
const json = flags.includes("--json");
const osv = createOsvClient({
  cacheDir: join(cacheDir(), "osv"),
  offline: flags.includes("--offline"),
});
const loadCases = () => {
  const data = JSON.parse(readFileSync(file, "utf8"));
  return { cases: (Array.isArray(data) ? data : data.cases) as ReplayCase[], threshold: (data.threshold ?? 1) as number };
};

if (command === "triage") {
  const data = JSON.parse(readFileSync(file, "utf8"));
  const report = await runTriageEval(data.cases as TriageCase[], createFakeProvider());
  const threshold = (data.threshold ?? 1) as number;
  console.log(json ? JSON.stringify(report, null, 2) : `triage eval (fake provider): ${report.total - report.failures.length}/${report.total} pass, threshold ${threshold}${report.failures.map((f) => `\n  FAIL ${f.id}: ${f.problems.join("; ")}`).join("")}`);
  process.exit(report.pass_rate !== null && report.pass_rate >= threshold ? 0 : 1);
}

if (command === "pilot") {
  const option = (name: string) => (flags.includes(name) ? flags[flags.indexOf(name) + 1] : undefined);
  const savedScan = option("--scan");
  const repo = option("--repo");
  let labels;
  try {
    labels = parseLabels(JSON.parse(readFileSync(file, "utf8")));
  } catch (err) {
    console.error(`pilot: ${file}: ${(err as Error).message}`);
    process.exit(2);
  }
  if (!savedScan === !repo) {
    console.error(`pilot: give exactly one of --scan <saved scan.json> or --repo <path>\n\n${USAGE}`);
    process.exit(2);
  }
  // A crash would exit 1, which here means "SC-003 failed". Bad input must exit 2 instead.
  let result: SavedScan & { warnings?: string[] };
  try {
    result = savedScan ? JSON.parse(readFileSync(savedScan, "utf8")) : await scan({ path: resolve(repo!), osv });
  } catch (err) {
    console.error(`pilot: ${savedScan ?? repo}: ${(err as Error).message}`);
    process.exit(2);
  }
  const isFinding = (f: SavedScan["findings"][number]) =>
    typeof f?.id === "string" && ["surfaced", "watch", "dropped"].includes(f.disposition) && typeof f.stages === "object";
  if (!Array.isArray(result?.findings) || !result.findings.every(isFinding)) {
    console.error(`pilot: ${savedScan ?? repo}: not a scan result (needs "findings" with id, disposition and stages); save the output of \`zdh scan --json\``);
    process.exit(2);
  }
  const report = runPilot(labels, result);
  if (json) console.log(JSON.stringify(report, null, 2));
  else {
    const reasons = new Map(result.findings.map((f) => [f.id, f.reason]));
    for (const line of formatPilot(labels, report, (id) => reasons.get(id) ?? "")) console.log(line);
    for (const w of result.warnings ?? []) console.log(`warning: ${w}`);
  }
  process.exit(report.sc003_failed ? 1 : 0);
}

if (command === "verify") {
  const { cases } = loadCases();
  const problems = await verifyAgainstOsv(cases, osvQueryApi);
  for (const p of problems) console.log(`MISMATCH ${p.id}: ${p.problem}`);
  console.log(`verify: ${cases.length} case(s) checked against the OSV query API, ${problems.length} mismatch(es)`);
  process.exit(problems.length ? 1 : 0);
}

if (command === "replay") {
  const { cases, threshold } = loadCases();
  const report = await runReplay(cases, osv);
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const r of report.results) if (!r.ok) console.log(`FAIL ${r.id}: expected ${r.expected}, got ${r.actual} (${r.reason})`);
    for (const e of report.errors) console.log(`ERROR ${e.id}: ${e.error}`);
    console.log(`replay: ${report.total} case(s), ${report.evaluated} evaluated, ${report.unsupported.length} in ecosystems not supported yet, ${report.errors.length} error(s)`);
    console.log(`  expected surfaced: ${report.surfaced.correct}/${report.surfaced.expected} surfaced`);
    console.log(`  expected dropped:  ${report.dropped.correct}/${report.dropped.expected} dropped at match`);
    if (report.unsupported.length) console.log(`  not evaluated: ${report.unsupported.join(", ")}`);
  }
  const failed =
    report.errors.length > 0 || report.missed_surfaced.length > 0 || report.pass_rate === null || report.pass_rate < threshold;
  process.exit(failed ? 1 : 0);
}

// stage1: measurements for one lockfile. Counts only; this is not the scan command (T020).
const deps = parseNpmLockfile(readFileSync(file, "utf8"), basename(file));
const fingerprint = { schema_version: 1 as const, generated_at: new Date().toISOString(), repo: { name: basename(file) }, ecosystems: ["npm"], dependencies: deps };
const { findings } = await scan({ fingerprint, osv });
const count = (d: string) => findings.filter((f) => f.disposition === d).length;
const summary = {
  lockfile: file,
  dependencies: deps.length,
  advisories_considered: findings.length,
  surfaced: count("surfaced"),
  dropped_at_match: count("dropped"),
  match_unknown: findings.filter((f) => f.stages.match.status === "unknown").length,
};
console.log(json ? JSON.stringify({ summary, findings }, null, 2) : JSON.stringify(summary, null, 2));
