import { test } from "node:test";
import assert from "node:assert/strict";
import { decideDisposition } from "../../src/disposition.ts";
import type { Stage } from "../../src/types.ts";

const s = (status: Stage["status"]): Stage => ({ status, reason: `${status} reason` });
const decide = (m: Stage["status"], u: Stage["status"], e: Stage["status"], facts = { overlay_used: true }) =>
  decideDisposition({ match: s(m), usage: s(u), exposure: s(e) }, facts);

test("match drop is dropped", () => {
  assert.equal(decide("drop", "skipped", "skipped", { overlay_used: false }).disposition, "dropped");
});

test("usage or exposure drop with overlay evidence is dropped", () => {
  assert.equal(decide("pass", "drop", "unknown").disposition, "dropped");
  assert.equal(decide("pass", "pass", "drop").disposition, "dropped");
});

test("usage or exposure drop without an overlay is not honoured", () => {
  const r = decide("pass", "drop", "skipped", { overlay_used: false });
  assert.equal(r.disposition, "surfaced");
  assert.match(r.reason, /without overlay evidence/);
});

test("all run stages pass is surfaced, with or without an overlay", () => {
  assert.equal(decide("pass", "pass", "pass").disposition, "surfaced");
  assert.equal(decide("pass", "skipped", "skipped", { overlay_used: false }).disposition, "surfaced");
});

test("unknown never drops", () => {
  assert.equal(decide("unknown", "skipped", "skipped", { overlay_used: false }).disposition, "surfaced");
  assert.equal(decide("pass", "unknown", "unknown").disposition, "surfaced");
  assert.equal(decide("pass", "unknown", "pass").disposition, "surfaced");
  assert.match(decide("pass", "unknown", "pass").reason, /unknown never drops/);
});

test("watch: only exploit_status none_known with exposure unknown and no drop", () => {
  const watch = (m: Stage["status"], u: Stage["status"], e: Stage["status"], exploit_status: string, overlay_used = true) =>
    decideDisposition({ match: s(m), usage: s(u), exposure: s(e) }, { overlay_used, exploit_status: exploit_status as never }).disposition;
  assert.equal(watch("pass", "pass", "unknown", "none_known"), "watch");
  assert.equal(watch("pass", "unknown", "unknown", "none_known"), "watch");
  assert.equal(watch("pass", "pass", "pass", "none_known"), "surfaced");
  assert.equal(watch("pass", "pass", "skipped", "none_known"), "surfaced");
  assert.equal(watch("pass", "drop", "unknown", "none_known"), "dropped");
  assert.equal(watch("pass", "pass", "unknown", "none_known", false), "surfaced");
  for (const status of ["unknown", "poc_public", "exploited_in_wild"]) {
    assert.equal(watch("pass", "pass", "unknown", status), "surfaced");
  }
});

test("a stage without a reason is refused", () => {
  assert.throws(
    () => decideDisposition({ match: s("pass"), usage: { status: "drop", reason: "" }, exposure: s("pass") }, { overlay_used: true }),
    /usage.*reason/,
  );
});
