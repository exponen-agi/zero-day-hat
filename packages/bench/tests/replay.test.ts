import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runReplay, verifyAgainstOsv, type ReplayCase } from "../src/replay.ts";

const advisory = JSON.parse(
  readFileSync(new URL("../../engine/tests/fixtures/osv.EXAMPLE-0001.json", import.meta.url), "utf8"),
);
const osv = {
  getVuln: async (id: string) => {
    if (id !== "EXAMPLE-0001") throw new Error(`OSV advisory ${id}: HTTP 404, and no cached copy`);
    return { record: advisory, fetched_at: "2026-11-07T00:00:00Z", stale: false };
  },
};
const make = (id: string, ecosystem: string, pkg: string, version: string, expected: string, advisory_id = "EXAMPLE-0001"): ReplayCase => ({
  id,
  input: { advisory_id, ecosystem, package: pkg, version },
  expected_equals: expected as ReplayCase["expected_equals"],
});

test("counts hits per expected disposition and keeps the finding's reason", async () => {
  const report = await runReplay(
    [make("a", "npm", "example-package", "1.2.3", "surfaced"), make("b", "npm", "example-package", "1.2.4", "dropped")],
    osv,
  );
  assert.deepEqual(report.surfaced, { expected: 1, correct: 1 });
  assert.deepEqual(report.dropped, { expected: 1, correct: 1 });
  assert.equal(report.pass_rate, 1);
  assert.equal(report.missed_surfaced.length, 0);
  assert.ok(report.results.every((r) => r.reason.length > 0));
});

test("a vulnerable case that is dropped is a miss, listed by name", async () => {
  const report = await runReplay([make("hidden", "npm", "example-package", "1.2.4", "surfaced")], osv);
  assert.deepEqual(report.missed_surfaced, ["hidden"]);
  assert.equal(report.pass_rate, 0);
});

test("unsupported ecosystems and lookup errors are reported apart, never counted as passes", async () => {
  const report = await runReplay(
    [
      make("maven", "Maven", "org.example:example-artifact", "1.0.0", "surfaced"),
      make("gone", "npm", "example-package", "1.2.3", "surfaced", "EXAMPLE-0404"),
      make("ok", "npm", "example-package", "1.2.3", "surfaced"),
    ],
    osv,
  );
  assert.deepEqual(report.unsupported, ["maven"]);
  assert.deepEqual(report.errors.map((e) => e.id), ["gone"]);
  assert.equal(report.evaluated, 1);
  assert.equal(report.pass_rate, 1);
});

test("verifyAgainstOsv compares each case with what the OSV query API lists for that version", async () => {
  const listed = async (_eco: string, _name: string, version: string) => (version === "1.2.3" ? ["EXAMPLE-0001"] : []);
  const problems = await verifyAgainstOsv(
    [
      make("a", "npm", "example-package", "1.2.3", "surfaced"),
      make("b", "npm", "example-package", "1.2.4", "dropped"),
      make("wrong-control", "npm", "example-package", "1.2.3", "dropped"),
      make("wrong-vulnerable", "npm", "example-package", "1.2.4", "surfaced"),
    ],
    listed,
  );
  assert.deepEqual(problems.map((p) => p.id), ["wrong-control", "wrong-vulnerable"]);
});
