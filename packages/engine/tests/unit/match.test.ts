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

const listed = (ecosystem: string, name: string, versions: string[], extra: Partial<OsvRecord> = {}): OsvRecord => ({
  id: "EXAMPLE-0002",
  affected: [{ package: { ecosystem, name }, versions }],
  ...extra,
});

test("a listed affected version is compared with the ecosystem's rules, not as a string", () => {
  // PEP 440: 1.0 and 1.0.0 are the same version.
  const r = matchAdvisory({ ecosystem: "PyPI", name: "example-py-package", version: "1.0.0" }, listed("PyPI", "Example_Py.Package", ["1.0"]));
  assert.equal(r.status, "pass", r.reason);
  assert.equal(matchAdvisory({ ecosystem: "npm", name: "example-package", version: "1.2.3" }, listed("npm", "example-package", ["1.2.3"])).status, "pass");
});

test("a listed version list that cannot be compared is unknown, never a drop", () => {
  const r = matchAdvisory({ ecosystem: "npm", name: "example-package", version: "not-a-version" }, listed("npm", "example-package", ["1.2.3"]));
  assert.equal(r.status, "unknown", r.reason);
});

test("no ranges and not in the list: dropped, and the reason says so", () => {
  const r = matchAdvisory({ ecosystem: "npm", name: "example-package", version: "1.2.4" }, listed("npm", "example-package", ["1.2.3"]));
  assert.equal(r.status, "drop");
  assert.match(r.reason, /not in the listed affected versions/);
  assert.doesNotMatch(r.reason, /outside every affected range/);
});

test("a withdrawn advisory is dropped at match with the date", () => {
  const advisory = listed("npm", "example-package", ["1.2.3"], { withdrawn: "2026-11-01T00:00:00Z" });
  const r = matchAdvisory({ ecosystem: "npm", name: "example-package", version: "1.2.3" }, advisory);
  assert.equal(r.status, "drop");
  assert.match(r.reason, /withdrawn upstream on 2026-11-01T00:00:00Z/);
});

// Shape of PYSEC-2023-23 (markdown-it-py): an ECOSYSTEM range plus a listed-versions list that
// also holds git tags, one of which ("v0.1.1d") is not a valid PEP 440 version.
const rangedWithJunk = (versions: string[]): OsvRecord => ({
  id: "EXAMPLE-0003",
  affected: [{
    package: { ecosystem: "PyPI", name: "example-py-package" },
    ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "0" }, { fixed: "2.2.0" }] }],
    versions,
  }],
});

test("an unparsable listed version does not block a drop when a range decides", () => {
  const r = matchAdvisory({ ecosystem: "PyPI", name: "example-py-package", version: "3.0.0" }, rangedWithJunk(["2.1.0", "v0.1.1d"]));
  assert.equal(r.status, "drop", r.reason);
  assert.match(r.reason, /outside every affected range/);
  assert.match(r.reason, /v0\.1\.1d/, "the ignored listed version is named in the reason");
});

test("an unparsable listed version does not hide a version inside the range", () => {
  const r = matchAdvisory({ ecosystem: "PyPI", name: "example-py-package", version: "2.0.0" }, rangedWithJunk(["2.1.0", "v0.1.1d"]));
  assert.equal(r.status, "pass", r.reason);
});

test("an unparsable listed version with no range to decide stays unknown", () => {
  const r = matchAdvisory({ ecosystem: "PyPI", name: "example-py-package", version: "3.0.0" }, listed("PyPI", "example-py-package", ["2.1.0", "v0.1.1d"]));
  assert.equal(r.status, "unknown", r.reason);
});
