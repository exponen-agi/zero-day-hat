import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LABELS, parseLabels, runPilot, type PilotLabels, type SavedScan } from "../src/pilot.ts";

// The example files are fake (EXAMPLE-0001 and so on). No pilot data exists yet (NEXT.md N-07).
const dir = fileURLToPath(new URL("../../../evals/pilot/", import.meta.url));
const labelsPath = join(dir, "example.labels.json");
const scanPath = join(dir, "example.scan.json");
const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const id = (n: string, name: string, version: string) => `EXAMPLE-${n}:npm:${name}@${version}:package-lock.json`;

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

test("example: each count, with safe_to_drop drops split by the stage that dropped them", () => {
  const report = runPilot(parseLabels(read(labelsPath)), read(scanPath) as SavedScan);
  assert.deepEqual(report.scan, { findings: 7, surfaced: 3, watch: 1, dropped: 3 });
  assert.deepEqual(report.safe_to_drop, { labelled: 3, dropped: 2, rate: 2 / 3, dropped_at: { match: 1, usage: 1, exposure: 0 } });
  assert.deepEqual(report.relevant, { labelled: 1, dropped: 0, dropped_ids: [] });
  assert.equal(report.unsure, 2);
  assert.deepEqual(report.unlabelled, [{ id: id("0007", "example-g", "5.0.0"), disposition: "surfaced" }]);
  assert.deepEqual(report.stale, [{ id: id("0008", "example-h", "1.0.0"), label: "safe_to_drop" }]);
  assert.equal(report.sc003_failed, false);
});

test("two labellers who disagree make the finding unsure, and it is listed", () => {
  const report = runPilot(parseLabels(read(labelsPath)), read(scanPath) as SavedScan);
  assert.deepEqual(report.disagreements, [
    {
      id: id("0005", "example-e", "0.9.0"),
      labels: [
        { by: "example-labeller-1", label: "safe_to_drop" },
        { by: "example-labeller-2", label: "relevant" },
      ],
    },
  ]);
  // Neither side of a disagreement is counted: not as safe_to_drop, not as relevant.
  assert.equal(report.safe_to_drop.labelled + report.relevant.labelled + report.unsure, 6);
});

test("SC-003: a dropped finding labelled relevant fails the run and is listed", () => {
  const scan = read(scanPath) as SavedScan;
  const target = scan.findings.find((f) => f.id === id("0004", "example-d", "1.1.0"))!;
  target.disposition = "dropped";
  const report = runPilot(parseLabels(read(labelsPath)), scan);
  assert.deepEqual(report.relevant, { labelled: 1, dropped: 1, dropped_ids: [target.id] });
  assert.equal(report.sc003_failed, true);
});

test("no safe_to_drop labels: the rate is null, not 0 or 1", () => {
  const labels = read(labelsPath) as PilotLabels;
  labels.findings = labels.findings.filter((f) => f.labels.some((l) => l.label !== "safe_to_drop"));
  const report = runPilot(parseLabels(labels), read(scanPath) as SavedScan);
  assert.equal(report.safe_to_drop.labelled, 0);
  assert.equal(report.safe_to_drop.rate, null);
});

test("parseLabels refuses a file the runner cannot count honestly", () => {
  const bad = (change: (l: any) => void) => {
    const l = read(labelsPath);
    change(l);
    return () => parseLabels(l);
  };
  assert.throws(bad((l) => (l.schema_version = 2)), /schema_version/);
  assert.throws(bad((l) => delete l.repo.commit), /repo\.commit/);
  assert.throws(bad((l) => (l.repo.lockfiles = [])), /repo\.lockfiles/);
  assert.throws(bad((l) => l.findings[0].labels.pop()), /two labellers/);
  assert.throws(bad((l) => (l.findings[0].labels[1].by = l.findings[0].labels[0].by)), /two different people/);
  assert.throws(bad((l) => (l.findings[0].labels[0].label = "maybe")), /label/);
  assert.throws(bad((l) => (l.findings[0].labels[0].reason = "")), /reason/);
  assert.throws(bad((l) => l.findings.push(structuredClone(l.findings[0]))), /more than once/);
  assert.throws(bad((l) => (l.baseline.trivy.alerts = -1)), /baseline\.trivy\.alerts/);
  assert.throws(bad((l) => (l.baseline.snyk = { alerts: 1 })), /baseline\.snyk/);
  assert.throws(bad((l) => (l.extra = true)), /unknown field "extra"/);
});

test("the code and labels.schema.json agree on the label values and required fields", () => {
  const schema = read(join(dir, "labels.schema.json"));
  assert.deepEqual(schema.$defs.label.properties.label.enum, [...LABELS]);
  assert.deepEqual(schema.required, ["schema_version", "repo", "findings"]);
  assert.deepEqual(schema.$defs.label.required, ["by", "label", "reason"]);
  assert.equal(schema.properties.findings.items.properties.labels.minItems, 2);
  assert.equal(schema.properties.findings.items.properties.labels.maxItems, 2);
  assert.deepEqual(Object.keys(schema.properties.baseline.properties).sort(), ["dependabot", "grype", "osv_scanner", "trivy"]);
});

const runCli = (args: string[]) => spawnSync(process.execPath, [cli, "pilot", ...args], { encoding: "utf8" });

test("cli: the example exits 0 and prints the counts", () => {
  const r = runCli([labelsPath, "--scan", scanPath]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /labelled safe_to_drop: 3, dropped by the filter: 2 \(2\/3, 66\.7%\)/);
  assert.match(r.stdout, /labelled relevant: 1, dropped by the filter: 0/);
  assert.match(r.stdout, /^SC-003: pass/m);
});

test("cli: a dropped relevant finding exits 1 and names it", () => {
  const tmp = mkdtempSync(join(tmpdir(), "zdh-pilot-"));
  made.push(tmp);
  const scan = read(scanPath) as SavedScan;
  scan.findings.find((f) => f.id === id("0004", "example-d", "1.1.0"))!.disposition = "dropped";
  const changed = join(tmp, "scan.json");
  writeFileSync(changed, JSON.stringify(scan));
  const r = runCli([labelsPath, "--scan", changed]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, new RegExp(`^DROPPED-RELEVANT ${id("0004", "example-d", "1.1.0")}`, "m"));
  assert.match(r.stdout, /^SC-003: FAIL/m);
});

test("cli: without --scan or --repo, or with an invalid labels file, exits 2", () => {
  assert.equal(runCli([labelsPath]).status, 2);
  const tmp = mkdtempSync(join(tmpdir(), "zdh-pilot-"));
  made.push(tmp);
  const bad = join(tmp, "labels.json");
  writeFileSync(bad, JSON.stringify({ schema_version: 1 }));
  const r = runCli([bad, "--scan", scanPath]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /repo/);
});
