import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeFinding } from "../../src/findings.ts";
import { proposeFix } from "../../src/fix/propose.ts";
import { matchAdvisory } from "../../src/stages/match.ts";
import type { OsvRecord, Overlay, Subject } from "../../src/types.ts";

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const advisory = read("../fixtures/osv.EXAMPLE-0001.json") as OsvRecord;
const overlay = read("../../../../schemas/examples/overlay.example.json") as Overlay;
const repo = fileURLToPath(new URL("../fixtures/fix-npm-direct", import.meta.url));
const now = new Date("2026-11-19T00:00:00Z");

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A finding as scan would build it: the match stage decides the disposition. */
const findingFor = (subject: Subject, record: OsvRecord = advisory) => makeFinding(record, subject, matchAdvisory(subject, record), now);
const npm = (name: string, version: string, location = "package-lock.json") => ({ ecosystem: "npm", name, version, location });
const rangeAdvisory = (ecosystem: string, name: string, ...ranges: Record<string, string>[][]): OsvRecord => ({
  id: "EXAMPLE-0002",
  affected: [{ package: { ecosystem, name }, ranges: ranges.map((events) => ({ type: ecosystem === "npm" ? "SEMVER" : "ECOSYSTEM", events })) }],
});

test("direct npm dependency: a dependency_bump with a unified diff of the package.json line, a test plan, and requires_approval", () => {
  const finding = findingFor(npm("example-package", "1.2.3"));
  const p = proposeFix(finding, repo, advisory);
  assert.equal(p.finding_id, finding.id);
  assert.equal(p.kind, "dependency_bump");
  assert.equal(p.requires_approval, true);
  assert.equal(
    p.diff,
    [
      "--- a/package.json",
      "+++ b/package.json",
      "@@ -3,7 +3,7 @@",
      '   "version": "1.0.0",',
      '   "private": true,',
      '   "dependencies": {',
      '-    "example-package": "^1.2.0"',
      '+    "example-package": "^1.2.4"',
      "   },",
      '   "devDependencies": {',
      '     "example-dev-tool": "~0.1.0"',
      "",
    ].join("\n"),
  );
  assert.match(p.summary, /example-package from 1\.2\.3 to 1\.2\.4/);
  assert.ok(p.test_plan.some((s) => /npm install/.test(s) && /package-lock\.json/.test(s)), p.test_plan.join("\n"));
  assert.ok(p.test_plan.some((s) => s.includes("zdh scan") && s.includes(finding.id)), p.test_plan.join("\n"));
  assert.deepEqual(Object.keys(p).sort(), ["diff", "finding_id", "kind", "mitigations", "requires_approval", "summary", "test_plan"]);
});

test("the target is the lowest fixed version above the installed one that is not itself affected", () => {
  const record = rangeAdvisory("npm", "example-package",
    [{ introduced: "0" }, { fixed: "1.2.4" }],
    [{ introduced: "1.2.4" }, { fixed: "1.5.0" }],
    [{ introduced: "1.6.0" }, { fixed: "1.6.1" }],
  );
  const p = proposeFix(findingFor(npm("example-package", "1.2.3"), record), repo, record);
  assert.equal(p.kind, "dependency_bump");
  assert.match(p.diff, /\+ {4}"example-package": "\^1\.5\.0"/);
});

test("the version order is the ecosystem's: PyPI 1.10 is above 1.9", () => {
  // As strings, "1.10" sorts before "1.9" and would be picked.
  const record = rangeAdvisory("PyPI", "example-py", [{ introduced: "1.9.5" }, { fixed: "1.10" }], [{ introduced: "0" }, { fixed: "1.9" }]);
  const p = proposeFix(findingFor({ ecosystem: "PyPI", name: "example-py", version: "1.8" }, record), repo, record);
  assert.ok(p.mitigations.some((m) => /to >= 1\.9,/.test(m)), p.mitigations.join("\n"));
});

test("transitive npm package: kind none, no invented lockfile diff, and the target version in mitigations", () => {
  const record = rangeAdvisory("npm", "example-transitive", [{ introduced: "0" }, { fixed: "0.4.2" }]);
  const p = proposeFix(findingFor(npm("example-transitive", "0.4.1"), record), repo, record);
  assert.equal(p.kind, "none");
  assert.equal(p.diff, "");
  assert.equal(p.requires_approval, true);
  assert.match(p.summary, /not a direct dependency/);
  assert.deepEqual(p.mitigations, ["upgrade example-transitive to >= 0.4.2, then regenerate the lockfile (package-lock.json)"]);
  assert.ok(p.test_plan.length > 0);
});

test("PyPI package: kind none, and the target version in mitigations, because lockfile regeneration needs the package manager", () => {
  const subject = { ecosystem: "PyPI", name: "example-py-package", version: "1.5", location: "requirements.txt" };
  const p = proposeFix(findingFor(subject), repo, advisory);
  assert.equal(p.kind, "none");
  assert.equal(p.diff, "");
  assert.deepEqual(p.mitigations, ["upgrade example-py-package to >= 1.10, then regenerate the lockfile (requirements.txt)"]);
});

test("no fixed version above the installed one: kind none, with a statement that no fix is known", () => {
  const finding = findingFor(npm("example-package", "2.0.5"));
  assert.equal(finding.disposition, "surfaced");
  const p = proposeFix(finding, repo, advisory);
  assert.equal(p.kind, "none");
  assert.equal(p.diff, "");
  assert.deepEqual(p.test_plan, []);
  assert.match(p.mitigations.join("\n"), /no fixed version is known/i);
});

test("no fixed version, with an overlay joined: the overlay's mitigations", () => {
  const p = proposeFix(findingFor(npm("example-package", "2.0.5")), repo, advisory, { overlay });
  assert.equal(p.kind, "none");
  assert.deepEqual(p.mitigations, ["Validate input before calling parseRequest. (overlay EXAMPLE-0001)"]);
});

test("advisory record not available: kind none, and it says the fixed version is unknown", () => {
  const p = proposeFix(findingFor(npm("example-package", "1.2.3")), repo, null);
  assert.equal(p.kind, "none");
  assert.match(p.summary, /not in the local OSV cache/);
  assert.match(p.mitigations.join("\n"), /no fixed version is known/i);
});

test("dropped and withdrawn findings: kind none with the reason", () => {
  const dropped = findingFor(npm("example-package", "1.2.4"));
  assert.equal(dropped.disposition, "dropped");
  const p = proposeFix(dropped, repo, advisory);
  assert.equal(p.kind, "none");
  assert.ok(p.summary.includes(dropped.reason), p.summary);

  const withdrawn = { ...advisory, withdrawn: "2026-11-10T00:00:00Z" };
  const w = proposeFix(findingFor(npm("example-package", "1.2.3"), withdrawn), repo, withdrawn);
  assert.equal(w.kind, "none");
  assert.match(w.summary, /withdrawn upstream on 2026-11-10/);
});

/** A temp repo with a package.json in `dir`. */
function tempRepo(dir: string, packageJson: string) {
  const root = mkdtempSync(join(tmpdir(), "zdh-propose-"));
  made.push(root);
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, dir, "package.json"), packageJson);
  return root;
}

test("a lockfile in a subfolder: the diff is against that folder's package.json, and an exact pin stays exact", () => {
  const root = tempRepo("services/web", '{\n  "dependencies": {\n    "example-package": "1.2.3"\n  }\n}\n');
  const p = proposeFix(findingFor(npm("example-package", "1.2.3", "services/web/package-lock.json")), root, advisory);
  assert.equal(p.kind, "dependency_bump");
  assert.equal(
    p.diff,
    [
      "--- a/services/web/package.json",
      "+++ b/services/web/package.json",
      "@@ -1,5 +1,5 @@",
      " {",
      '   "dependencies": {',
      '-    "example-package": "1.2.3"',
      '+    "example-package": "1.2.4"',
      "   }",
      " }",
      "",
    ].join("\n"),
  );
});

test("a declared spec that is not a plain version (git, tag, range): kind none, never a guessed edit", () => {
  for (const spec of ["github:example/example-package", "latest", ">=1.0.0 <2.0.0", "1.x"]) {
    const root = tempRepo(".", `{\n  "dependencies": {\n    "example-package": ${JSON.stringify(spec)}\n  }\n}\n`);
    const p = proposeFix(findingFor(npm("example-package", "1.2.3")), root, advisory);
    assert.equal(p.kind, "none", spec);
    assert.deepEqual(p.mitigations, ["upgrade example-package to >= 1.2.4, then regenerate the lockfile (package-lock.json)"], spec);
  }
});

test("a location outside the repository is refused, not read", () => {
  const p = proposeFix(findingFor(npm("example-package", "1.2.3", "../elsewhere/package-lock.json")), repo, advisory);
  assert.equal(p.kind, "none");
  assert.match(p.summary, /outside the repository/);
});

// Several advisories on one installed copy, as for lodash 4.17.20: each has its own first fixed version.
const withId = (id: string, ...ranges: Record<string, string>[][]): OsvRecord => ({ ...rangeAdvisory("npm", "example-package", ...ranges), id });
const own = withId("EXAMPLE-0101", [{ introduced: "0" }, { fixed: "1.2.4" }]);
const later = withId("EXAMPLE-0102", [{ introduced: "0" }, { fixed: "1.3.0" }]);
const between = withId("EXAMPLE-0103", [{ introduced: "0" }, { fixed: "1.2.6" }]);
const related = (...records: (OsvRecord | [string, null])[]) =>
  records.map((r) => (Array.isArray(r) ? { finding: findingFor(npm("example-package", "1.2.3"), withId(r[0], [{ introduced: "0" }, { fixed: "9.9.9" }])), record: null } : { finding: findingFor(npm("example-package", "1.2.3"), r), record: r }));

test("with other surfaced advisories on the same copy, the target is the lowest version that clears all of them", () => {
  const finding = findingFor(npm("example-package", "1.2.3"), own);
  const p = proposeFix(finding, repo, own, { related: related(later, between) });
  assert.equal(p.kind, "dependency_bump");
  assert.match(p.diff, /^\+ {4}"example-package": "\^1\.3\.0"$/m);
  assert.equal(p.summary, 'Bump example-package from 1.2.3 to 1.3.0 in package.json ("^1.2.0" to "^1.3.0"); this also fixes EXAMPLE-0102, EXAMPLE-0103.');
  assert.ok(p.test_plan.some((s) => s.includes(finding.id) && s.includes("EXAMPLE-0101, EXAMPLE-0102, EXAMPLE-0103")), p.test_plan.join("\n"));
});

test("when no single version clears every advisory, the target is this advisory's own, and the summary names what stays", () => {
  // EXAMPLE-0104 also affects every version from 1.2.4 on, so nothing above 1.2.3 clears it.
  const never = withId("EXAMPLE-0104", [{ introduced: "0" }, { fixed: "1.2.4" }], [{ introduced: "1.2.4" }]);
  const finding = findingFor(npm("example-package", "1.2.3"), own);
  const p = proposeFix(finding, repo, own, { related: related(never, between) });
  assert.match(p.diff, /^\+ {4}"example-package": "\^1\.2\.4"$/m);
  assert.equal(p.summary, 'Bump example-package from 1.2.3 to 1.2.4 in package.json ("^1.2.0" to "^1.2.4"); it does not fix EXAMPLE-0103, EXAMPLE-0104, because no single fixed version clears every advisory on example-package 1.2.3.');
});

test("a related advisory whose record is not cached is left out of the choice and named in the test plan", () => {
  const finding = findingFor(npm("example-package", "1.2.3"), own);
  const p = proposeFix(finding, repo, own, { related: related(between, ["EXAMPLE-0105", null]) });
  assert.match(p.diff, /"\^1\.2\.6"$/m);
  assert.ok(p.test_plan.includes("Not checked, because its advisory record is not in the local OSV cache: EXAMPLE-0105. Run zdh scan with network access, then propose-fix again."), p.test_plan.join("\n"));
});

test("related findings are ignored when they are this finding itself, so the output is unchanged", () => {
  const finding = findingFor(npm("example-package", "1.2.3"), own);
  assert.deepEqual(proposeFix(finding, repo, own, { related: [{ finding, record: own }] }), proposeFix(finding, repo, own));
});
