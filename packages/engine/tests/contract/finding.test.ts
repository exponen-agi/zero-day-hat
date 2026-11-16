import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { makeFinding } from "../../src/findings.ts";
import { parseNpmLockfile } from "../../src/fingerprint/npm.ts";
import { scanDependencies } from "../../src/scan.ts";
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

test("a stage without a reason is refused", () => {
  assert.throws(() => makeFinding(advisory, subject, { status: "drop", reason: "" }), /reason/);
});

test("stage-1 scan: one finding per advisory and installed version, drops kept with reasons", async () => {
  const deps = parseNpmLockfile(
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { dependencies: { "example-package": "*" } },
        "node_modules/example-package": { version: "1.2.3" },
        "node_modules/a/node_modules/example-package": { version: "1.2.4" },
        "node_modules/a": { version: "1.0.0" },
      },
    }),
    "package-lock.json",
  );
  const asked: string[] = [];
  const findings = await scanDependencies(deps, {
    queryPackage: async (_eco, name) => {
      asked.push(name);
      return { vulns: name === "example-package" ? [advisory] : [], fetched_at: "2026-11-07T00:00:00Z", stale: false };
    },
  });
  assert.deepEqual(asked.sort(), ["a", "example-package"]);
  assert.deepEqual(
    findings.map((f) => [f.subject.version, f.disposition]).sort(),
    [["1.2.3", "surfaced"], ["1.2.4", "dropped"]],
  );
  for (const f of findings) {
    assert.equal(validate(f), true, JSON.stringify(validate.errors));
    assert.equal(f.subject.location, "package-lock.json");
    assert.ok(f.reason.length > 0 && f.stages.match.reason.length > 0);
  }
});
