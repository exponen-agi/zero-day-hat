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
