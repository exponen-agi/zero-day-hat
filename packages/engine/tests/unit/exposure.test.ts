import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkExposure } from "../../src/stages/exposure.ts";
import type { Overlay } from "../../src/types.ts";

const overlay = JSON.parse(
  readFileSync(new URL("../../../../schemas/examples/overlay.example.json", import.meta.url), "utf8"),
) as Overlay;

test("no overlay: skipped", () => {
  assert.deepEqual(checkExposure(null, { exposure: { internet_facing: true } }), {
    status: "skipped",
    reason: "no overlay for this advisory",
  });
});

test("an overlay with no exploit conditions or runtime indicators: skipped", () => {
  const bare = { ...overlay, exploit_conditions: [], runtime_indicators: undefined };
  assert.equal(checkExposure(bare, { exposure: { internet_facing: true } }).status, "skipped");
});

test("missing exposure data is unknown (spec US1 scenario 5)", () => {
  for (const ctx of [undefined, {}, { exposure: {} }, { exposure: { internet_facing: null } }]) {
    assert.equal(checkExposure(overlay, ctx).status, "unknown");
  }
});

test("internet facing passes; not internet facing is unknown, because nothing here can prove a drop", () => {
  assert.equal(checkExposure(overlay, { exposure: { internet_facing: true } }).status, "pass");
  const r = checkExposure(overlay, { exposure: { internet_facing: false } });
  assert.equal(r.status, "unknown");
  assert.match(r.reason, /not dropped/);
});

test("free-text user context is counted in the reason, not interpreted", () => {
  const r = checkExposure(overlay, { user_context: ["EXAMPLE: internal tool, not reachable from outside"] });
  assert.equal(r.status, "unknown");
  assert.match(r.reason, /1 user context note/);
});

test("the exposure stage never drops", () => {
  const facing = [true, false, null, undefined];
  const notes = [undefined, [], ["EXAMPLE: air-gapped"]];
  for (const o of [null, overlay]) {
    for (const internet_facing of facing) {
      for (const user_context of notes) {
        const r = checkExposure(o, { exposure: { internet_facing }, user_context });
        assert.notEqual(r.status, "drop");
        assert.ok(r.reason.length > 0);
      }
    }
  }
});
