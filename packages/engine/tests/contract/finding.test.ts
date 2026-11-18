import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { makeFinding } from "../../src/findings.ts";
import { fileURLToPath } from "node:url";
import { scan } from "../../src/scan.ts";
import type { OsvRecord } from "../../src/types.ts";

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => void;
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(read("../../../../schemas/finding.schema.json"));
const advisory = read("../fixtures/osv.EXAMPLE-0001.json") as OsvRecord;
const subject = { ecosystem: "npm", name: "example-package", version: "1.2.3" };
const noOverlay = "no overlay for this advisory";

test("findings validate against schemas/finding.schema.json", () => {
  for (const status of ["pass", "drop", "unknown"] as const) {
    const f = makeFinding(advisory, subject, { status, reason: "test reason" });
    assert.equal(validate(f), true, JSON.stringify(validate.errors));
  }
});

test("disposition: match drop is dropped, pass and unknown are surfaced", () => {
  const d = (status: "pass" | "drop" | "unknown") =>
    makeFinding(advisory, subject, { status, reason: "r" }).disposition;
  assert.deepEqual([d("pass"), d("drop"), d("unknown")], ["surfaced", "dropped", "surfaced"]);
});

test("stages without an overlay are skipped with a reason, and fields come from upstream", () => {
  const f = makeFinding(advisory, subject, { status: "pass", reason: "r" });
  assert.deepEqual(f.stages.usage, { status: "skipped", reason: noOverlay });
  assert.deepEqual(f.stages.exposure, { status: "skipped", reason: noOverlay });
  assert.deepEqual(f.advisory, { id: "EXAMPLE-0001", aliases: ["EXAMPLE-ALIAS-0001"], severity: "HIGH", source: "OSV" });
  assert.deepEqual(f.overlay, { used: false });
  assert.equal(f.proposed_fix, null);
});

test("the finding ID includes the location when there is one, so two lockfiles give two IDs", () => {
  const match = { status: "pass" as const, reason: "r" };
  const a = makeFinding(advisory, { ...subject, location: "package-lock.json" }, match);
  const b = makeFinding(advisory, { ...subject, location: "web/package-lock.json" }, match);
  assert.equal(a.id, "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json");
  assert.equal(b.id, "EXAMPLE-0001:npm:example-package@1.2.3:web/package-lock.json");
  // Replay subjects have no location, and their ID has no suffix.
  assert.equal(makeFinding(advisory, subject, match).id, "EXAMPLE-0001:npm:example-package@1.2.3");
});

test("a stage without a reason is refused", () => {
  assert.throws(() => makeFinding(advisory, subject, { status: "drop", reason: "" }), /reason/);
});

test("T008: every finding from scan on the fixture repo validates, and every drop names its stage and reason", async () => {
  const repo = fileURLToPath(new URL("../fixtures/repo-example", import.meta.url));
  // Every package gets EXAMPLE-0001, so the fixture yields surfaced and dropped findings in both ecosystems.
  const osv = { queryPackage: async () => ({ vulns: [advisory], fetched_at: "2026-11-16T00:00:00Z", stale: false }) };
  const overlay = read("../../../../schemas/examples/overlay.example.json");
  const feed = {
    version: "0.0.0", signature_verified: true, signer: "stub", generated_at: "2026-11-16T00:00:00Z", age_hours: 0,
    tiers: { hot: 1, warm: 0, cold: 0 }, min_engine_version: "0.0.0", engine_compatible: true, failure: null, warnings: [],
  };
  for (const options of [{}, { feed, overlays: [overlay] }]) {
    const r = await scan({ path: repo, osv, ...options });
    assert.ok(r.findings.length >= 5);
    assert.ok(r.findings.some((f) => f.disposition === "dropped") && r.findings.some((f) => f.disposition === "surfaced"));
    for (const f of r.findings) {
      assert.equal(validate(f), true, JSON.stringify(validate.errors));
      if (f.disposition !== "dropped") continue;
      const stage = /^dropped at (match|usage|exposure): (.+)$/.exec(f.reason);
      assert.ok(stage, f.reason);
      const named = f.stages[stage[1] as "match" | "usage" | "exposure"];
      assert.equal(named.status, "drop");
      assert.ok(named.reason.length > 0 && stage[2]!.includes(named.reason));
    }
  }
});
