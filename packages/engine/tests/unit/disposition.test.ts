import { test } from "node:test";
import assert from "node:assert/strict";
import { decideDisposition, isReviewed } from "../../src/disposition.ts";
import { makeFinding } from "../../src/findings.ts";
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

test("watch is not emitted in v0.1, even where the rule in data-model.md would allow it", () => {
  const watch = (m: Stage["status"], u: Stage["status"], e: Stage["status"], exploit_status: string, overlay_used = true) =>
    decideDisposition({ match: s(m), usage: s(u), exposure: s(e) }, { overlay_used, exploit_status: exploit_status as never }).disposition;
  assert.equal(watch("pass", "pass", "unknown", "none_known"), "surfaced");
  assert.equal(watch("pass", "unknown", "unknown", "none_known"), "surfaced");
  assert.equal(watch("pass", "drop", "unknown", "none_known"), "dropped");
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

test("an unreviewed overlay cannot drop: its usage or exposure drop is recorded as unknown", () => {
  const advisory = { id: "EXAMPLE-0001", affected: [] };
  const subject = { ecosystem: "npm", name: "example-package", version: "1.2.3" };
  for (const which of ["usage", "exposure"] as const) {
    const stages = { usage: s("pass"), exposure: s("pass"), [which]: { status: "drop", reason: `${which} found no use` } as Stage };
    const f = makeFinding(advisory, subject, s("pass"), new Date(), { used: true, reviewed: false, overlay_id: "EXAMPLE-0001", ...stages });
    assert.equal(f.stages[which].status, "unknown");
    assert.match(f.stages[which].reason, /overlay EXAMPLE-0001 is unreviewed/);
    assert.match(f.stages[which].reason, new RegExp(`${which} found no use`));
    assert.equal(f.disposition, "surfaced");
    // A reviewed overlay keeps its drop.
    const reviewed = makeFinding(advisory, subject, s("pass"), new Date(), { used: true, reviewed: true, overlay_id: "EXAMPLE-0001", ...stages });
    assert.equal(reviewed.disposition, "dropped");
  }
  // Passes and unknowns from an unreviewed overlay stand as they are.
  const kept = makeFinding(advisory, subject, s("pass"), new Date(), { used: true, reviewed: false, usage: s("pass"), exposure: s("unknown") });
  assert.deepEqual([kept.stages.usage, kept.stages.exposure], [s("pass"), s("unknown")]);
});

test("isReviewed needs both a reviewer and a review date", () => {
  const p = (reviewed_by: string[], reviewed_on: string | null) => ({ provenance: { drafted_by: "llm" as const, reviewed_by, reviewed_on } });
  assert.equal(isReviewed(p(["example-reviewer"], "2026-11-07")), true);
  assert.equal(isReviewed(p([], "2026-11-07")), false);
  assert.equal(isReviewed(p(["example-reviewer"], null)), false);
  assert.equal(isReviewed(p([], null)), false);
});
