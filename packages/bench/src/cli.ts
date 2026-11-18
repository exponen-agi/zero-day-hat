#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { cacheDir, createOsvClient, parseNpmLockfile, scan } from "@zero-day-hat/engine";
import { osvQueryApi, runReplay, verifyAgainstOsv, type ReplayCase } from "./replay.ts";

const USAGE = `Usage:
  replay <dataset.json> [--offline] [--json]   run the dataset through stage 1 (match)
  verify <dataset.json>                        check the dataset itself against the OSV query API
  stage1 <package-lock.json> [--offline] [--json]
                                               stage-1 counts for one npm lockfile

OSV responses are cached under <cache>/osv, where <cache> is $ZDH_CACHE_DIR or the OS cache
directory plus zero-day-hat (on Linux ~/.cache/zero-day-hat).`;

const [command, file, ...flags] = process.argv.slice(2);
if (!command || !file || !["replay", "verify", "stage1"].includes(command)) {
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
