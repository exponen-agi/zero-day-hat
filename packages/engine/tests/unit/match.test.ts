import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { matchAdvisory } from "../../src/stages/match.ts";
import type { OsvRecord } from "../../src/types.ts";

const advisory = JSON.parse(
  readFileSync(new URL("../fixtures/osv.EXAMPLE-0001.json", import.meta.url), "utf8"),
) as OsvRecord;
const run = (ecosystem: string, name: string, version: string) =>
  matchAdvisory({ ecosystem, name, version }, advisory);

test("npm: inside the first range passes, at the fix drops", () => {
  assert.equal(run("npm", "example-package", "1.2.3").status, "pass");
  assert.equal(run("npm", "example-package", "1.2.4").status, "drop");
  assert.equal(run("npm", "example-package", "1.9.0").status, "drop");
});

test("npm: second range with last_affected", () => {
  assert.equal(run("npm", "example-package", "2.0.0").status, "pass");
  assert.equal(run("npm", "example-package", "2.1.0").status, "pass");
  assert.equal(run("npm", "example-package", "2.1.1").status, "drop");
});

test("npm: a prerelease of the fixed version is still affected (semver order)", () => {
  assert.equal(run("npm", "example-package", "1.2.4-beta.1").status, "pass");
});

test("PyPI: PEP 440 order, not string order, and normalised names", () => {
  assert.equal(run("PyPI", "example-py-package", "1.9").status, "pass");
  assert.equal(run("PyPI", "example-py-package", "1.10").status, "drop");
  assert.equal(run("PyPI", "example-py-package", "1.10.0").status, "drop");
  assert.equal(run("PyPI", "example-py-package", "0.9").status, "drop");
  assert.equal(run("PyPI", "example-py-package", "1.10rc1").status, "pass");
});

test("every result carries a reason, and drops name the advisory", () => {
  for (const v of ["1.2.3", "1.2.4", "not-a-version"]) {
    assert.ok(run("npm", "example-package", v).reason.length > 0);
  }
  assert.match(run("npm", "example-package", "1.2.4").reason, /EXAMPLE-0001/);
});

test("a version that cannot be compared is unknown, never a drop", () => {
  assert.equal(run("npm", "example-package", "not-a-version").status, "unknown");
});

test("an ecosystem without version rules: listed version passes, otherwise unknown", () => {
  assert.equal(run("Maven", "org.example:example-artifact", "1.0.0").status, "pass");
  assert.equal(run("Maven", "org.example:example-artifact", "1.0.1").status, "unknown");
});

test("a package the advisory does not list is dropped with a reason", () => {
  const r = run("npm", "example-other", "1.0.0");
  assert.equal(r.status, "drop");
  assert.match(r.reason, /example-other/);
});
