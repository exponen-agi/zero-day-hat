import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { decideDisposition } from "../../src/disposition.ts";
import { makeFinding } from "../../src/findings.ts";
import type { OsvRecord, Stage } from "../../src/types.ts";

// T009 / SC-004: every dropped finding has a stage and a reason.

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => void;
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(read("../../../../schemas/finding.schema.json"));
const advisory = read("../fixtures/osv.EXAMPLE-0001.json") as OsvRecord;
const subject = { ecosystem: "npm", name: "example-package", version: "1.2.3" };

const STATUSES = ["pass", "drop", "unknown", "skipped"] as const;
const EXPLOIT = [undefined, "unknown", "none_known", "poc_public", "exploited_in_wild"] as const;
const stage = (name: string, status: Stage["status"]): Stage => ({ status, reason: `${name} says ${status}` });

function* combinations() {
  for (const m of STATUSES) for (const u of STATUSES) for (const e of STATUSES) {
    for (const used of [true, false]) for (const exploit_status of EXPLOIT) {
      yield { stages: { match: stage("match", m), usage: stage("usage", u), exposure: stage("exposure", e) }, used, exploit_status };
    }
  }
}

test("every combination of stage statuses gets a disposition with a reason", () => {
  let n = 0;
  for (const c of combinations()) {
    const r = decideDisposition(c.stages, { overlay_used: c.used, exploit_status: c.exploit_status });
    assert.ok(r.reason.length > 0, JSON.stringify(c));
    n += 1;
  }
  assert.equal(n, 4 * 4 * 4 * 2 * 5);
});

test("a drop always names the stage that dropped it and repeats that stage's reason", () => {
  for (const c of combinations()) {
    const r = decideDisposition(c.stages, { overlay_used: c.used, exploit_status: c.exploit_status });
    if (r.disposition !== "dropped") continue;
    const named = (["match", "usage", "exposure"] as const).filter((name) => r.reason.startsWith(`dropped at ${name}: `));
    assert.equal(named.length, 1, r.reason);
    const dropper = c.stages[named[0]!];
    assert.equal(dropper.status, "drop", JSON.stringify(c));
    assert.ok(r.reason.includes(dropper.reason));
  }
});

test("nothing is dropped unless a stage said drop, and unknown alone never drops", () => {
  for (const c of combinations()) {
    const r = decideDisposition(c.stages, { overlay_used: c.used, exploit_status: c.exploit_status });
    const { match, usage, exposure } = c.stages;
    const expected = match.status === "drop" || (c.used && (usage.status === "drop" || exposure.status === "drop"));
    assert.equal(r.disposition === "dropped", expected, JSON.stringify(c));
  }
});

test("findings built from any combination validate against the schema and keep every stage reason", () => {
  for (const c of combinations()) {
    const f = makeFinding(advisory, subject, c.stages.match, new Date("2026-11-07T00:00:00Z"), {
      used: c.used,
      reviewed: true,
      usage: c.stages.usage,
      exposure: c.stages.exposure,
      exploit_status: c.exploit_status,
      feed_version: c.used ? "example-2026-11-07.1" : undefined,
    });
    assert.equal(validate(f), true, JSON.stringify(validate.errors));
    assert.deepEqual(f.stages, c.stages);
    assert.deepEqual(f.overlay, c.used ? { used: true, feed_version: "example-2026-11-07.1" } : { used: false });
    if (f.disposition === "dropped") assert.match(f.reason, /^dropped at (match|usage|exposure): ./);
  }
});

test("with an unreviewed overlay, only match can drop, and every stage still has a reason", () => {
  for (const c of combinations()) {
    const f = makeFinding(advisory, subject, c.stages.match, new Date("2026-11-07T00:00:00Z"), {
      used: c.used,
      reviewed: false,
      usage: c.stages.usage,
      exposure: c.stages.exposure,
      exploit_status: c.exploit_status,
    });
    assert.equal(validate(f), true, JSON.stringify(validate.errors));
    assert.equal(f.disposition === "dropped", c.stages.match.status === "drop", JSON.stringify(c));
    assert.notEqual(f.stages.usage.status, "drop");
    assert.notEqual(f.stages.exposure.status, "drop");
  }
});

test("a finding cannot be built from an overlay stage without a reason", () => {
  assert.throws(
    () =>
      makeFinding(advisory, subject, stage("match", "pass"), new Date(), {
        used: true,
        reviewed: true,
        usage: { status: "drop", reason: "" },
        exposure: stage("exposure", "unknown"),
      }),
    /reason/,
  );
});
