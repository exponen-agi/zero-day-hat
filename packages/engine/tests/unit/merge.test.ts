import { test } from "node:test";
import assert from "node:assert/strict";
import { makeFinding, mergeAliasedFindings } from "../../src/findings.ts";
import type { OsvRecord, Stage, Subject } from "../../src/types.ts";

// IDs and aliases as OSV returned them for PyPI requests on 2026-12-16: each GHSA record has a
// PYSEC twin, and the two name each other (and the CVE) in their aliases.
const now = new Date("2026-12-16T00:00:00Z");
const record = (id: string, aliases: string[], severity?: string) =>
  ({ id, aliases, modified: "2026-01-01T00:00:00Z", ...(severity ? { database_specific: { severity } } : {}) }) as unknown as OsvRecord;
const ghsa = record("GHSA-x84v-xcm2-53pg", ["CVE-2018-18074", "PYSEC-2018-28"], "HIGH");
const pysec = record("PYSEC-2018-28", ["CVE-2018-18074", "GHSA-x84v-xcm2-53pg"]);
const subject: Subject = { ecosystem: "PyPI", name: "requests", version: "2.19.0", location: "requirements.txt" };
const pass: Stage = { status: "pass", reason: "2.19.0 is inside the affected range" };
const drop: Stage = { status: "drop", reason: "2.19.0 is outside every affected range" };

test("two records that alias each other, for one installed copy, are reported once, with the other ID kept as an alias and a warning", () => {
  const { findings, warnings } = mergeAliasedFindings([makeFinding(pysec, subject, pass, now), makeFinding(ghsa, subject, pass, now)]);
  assert.equal(findings.length, 1);
  const [kept] = findings;
  assert.equal(kept!.advisory.id, "GHSA-x84v-xcm2-53pg");
  assert.equal(kept!.advisory.severity, "HIGH");
  assert.deepEqual(kept!.advisory.aliases, ["CVE-2018-18074", "PYSEC-2018-28"]);
  assert.deepEqual(warnings, [
    "PYSEC-2018-28 and GHSA-x84v-xcm2-53pg describe the same vulnerability for PyPI requests@2.19.0 (requirements.txt): reported once as GHSA-x84v-xcm2-53pg",
  ]);
});

test("records linked only through a shared CVE ID are merged too, and the merged aliases list every other ID once", () => {
  const a = record("PYSEC-2099-1", ["CVE-2099-0001"]);
  const b = record("GHSA-aaaa-bbbb-cccc", ["CVE-2099-0001"]);
  const { findings } = mergeAliasedFindings([makeFinding(a, subject, pass, now), makeFinding(b, subject, pass, now)]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]!.advisory.id, "GHSA-aaaa-bbbb-cccc");
  assert.deepEqual(findings[0]!.advisory.aliases, ["CVE-2099-0001", "PYSEC-2099-1"]);
});

test("linked records with different dispositions are both kept: a disagreement is never hidden", () => {
  const { findings, warnings } = mergeAliasedFindings([makeFinding(pysec, subject, pass, now), makeFinding(ghsa, subject, drop, now)]);
  assert.equal(findings.length, 2);
  assert.deepEqual(warnings, []);
});

test("the same advisory pair on two installed copies is merged per copy, not across copies", () => {
  const other: Subject = { ...subject, location: "services/api/requirements.txt" };
  const { findings, warnings } = mergeAliasedFindings([
    makeFinding(pysec, subject, pass, now),
    makeFinding(ghsa, subject, pass, now),
    makeFinding(pysec, other, pass, now),
    makeFinding(ghsa, other, pass, now),
  ]);
  assert.deepEqual(findings.map((f) => f.id), [
    "GHSA-x84v-xcm2-53pg:PyPI:requests@2.19.0:requirements.txt",
    "GHSA-x84v-xcm2-53pg:PyPI:requests@2.19.0:services/api/requirements.txt",
  ]);
  assert.equal(warnings.length, 2);
});

test("unrelated advisories on one copy are left alone, in their order", () => {
  const a = record("GHSA-aaaa-aaaa-aaaa", ["CVE-2099-0001"]);
  const b = record("GHSA-bbbb-bbbb-bbbb", ["CVE-2099-0002"]);
  const input = [makeFinding(b, subject, pass, now), makeFinding(a, subject, pass, now)];
  const { findings, warnings } = mergeAliasedFindings(input);
  assert.deepEqual(findings, input);
  assert.deepEqual(warnings, []);
});

test("the kept finding is the one whose overlay was used, then a GHSA ID, then the smallest ID", () => {
  const withOverlay = makeFinding(pysec, subject, pass, now, {
    used: true,
    reviewed: false,
    overlay_id: "PYSEC-2018-28",
    usage: { status: "unknown", reason: "no source files" },
    exposure: { status: "unknown", reason: "internet_facing is not set" },
    feed_version: "0.0.1",
  });
  const merged = mergeAliasedFindings([makeFinding(ghsa, subject, pass, now), withOverlay]).findings;
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.advisory.id, "PYSEC-2018-28");
  assert.deepEqual(merged[0]!.advisory.aliases, ["CVE-2018-18074", "GHSA-x84v-xcm2-53pg"]);

  const c = record("PYSEC-2099-2", ["CVE-2099-0003"]);
  const d = record("BIT-x-2099-3", ["CVE-2099-0003"]);
  assert.equal(mergeAliasedFindings([makeFinding(c, subject, pass, now), makeFinding(d, subject, pass, now)]).findings[0]!.advisory.id, "BIT-x-2099-3");
});
