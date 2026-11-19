import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildFingerprint } from "../../src/fingerprint/index.ts";
import { validator } from "../helpers/schema.ts";

const validate = validator("fingerprint.schema.json");
const repo = fileURLToPath(new URL("../fixtures/repo-example", import.meta.url));
const now = new Date("2026-11-16T00:00:00Z");
const { fingerprint, problems } = buildFingerprint(repo, { now });
const problemFor = (file: string) => problems.filter((p) => p.file === file).map((p) => p.message);

/** Builds a throwaway repo from a map of relative path to content, and removes it afterwards. */
function withRepo(files: Record<string, string>, run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "zdh-fingerprint-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(join(dir, rel, ".."), { recursive: true });
      writeFileSync(join(dir, rel), content);
    }
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the fingerprint validates against schemas/fingerprint.schema.json", () => {
  assert.equal(validate(fingerprint), true, JSON.stringify(validate.errors));
  assert.equal(fingerprint.schema_version, 1);
  assert.equal(fingerprint.generated_at, "2026-11-16T00:00:00.000Z");
  assert.deepEqual(fingerprint.repo, { name: "repo-example" });
  assert.deepEqual(fingerprint.ecosystems, ["PyPI", "npm"]);
});

test("the validator refuses a fingerprint that carries extra fields", () => {
  assert.equal(validate({ ...fingerprint, problems }), false);
});

test("reads lockfiles at the root and in subdirectories, with paths relative to the root", () => {
  assert.deepEqual(
    fingerprint.dependencies.map((d) => `${d.source_file} ${d.ecosystem} ${d.name}@${d.version} ${d.scope}`),
    [
      "package-lock.json npm example-package@1.2.3 prod",
      "package-lock.json npm example-transitive@0.4.1 prod",
      "requirements.txt PyPI example-package@1.2.3 prod",
      "services/api/poetry.lock PyPI example-web@3.0.2 prod",
      "services/api/poetry.lock PyPI example-linter@0.9.1 dev",
    ],
  );
});

test("a malformed lockfile is reported and the other lockfiles are still read", () => {
  assert.equal(problemFor("services/broken/Pipfile.lock").length, 1);
  assert.match(problemFor("services/broken/Pipfile.lock")[0]!, /not valid JSON/);
  assert.equal(fingerprint.dependencies.length, 5);
});

test("a requirement that is not an exact pin is reported with its line", () => {
  assert.deepEqual(problemFor("requirements.txt").length, 1);
  assert.match(problemFor("requirements.txt")[0]!, /line 3.*example-range>=1\.0.*not an exact/);
});

test("a manifest without a lockfile is reported", () => {
  assert.equal(problemFor("services/nolock/Pipfile").length, 1);
  assert.match(problemFor("services/nolock/Pipfile")[0]!, /no supported lockfile/);
  assert.equal(problems.length, 3);
});

test("a repo with no supported lockfile returns an empty fingerprint and says nothing was checked", () => {
  withRepo({ "src/app.py": "print('never read')\n" }, (dir) => {
    const result = buildFingerprint(dir, { name: "example-empty" });
    assert.equal(validate(result.fingerprint), true, JSON.stringify(validate.errors));
    assert.deepEqual(result.fingerprint.repo, { name: "example-empty" });
    assert.deepEqual([result.fingerprint.ecosystems, result.fingerprint.dependencies], [[], []]);
    assert.equal(result.problems.length, 1);
    assert.match(result.problems[0]!.message, /No supported lockfile.*not a clean result/);
  });
});

test("skips node_modules, .git, virtualenvs, dist and build", () => {
  const lock = '{"lockfileVersion":3,"packages":{"":{},"node_modules/example-package":{"version":"1.2.3"}}}';
  const files: Record<string, string> = { "package-lock.json": lock };
  for (const dir of ["node_modules/example-package", ".git", ".venv", "venv", "dist", "build", "sub/node_modules/x"]) {
    files[`${dir}/package-lock.json`] = "{not json";
    files[`${dir}/requirements.txt`] = "example-hidden==9.9.9\n";
  }
  withRepo(files, (dir) => {
    const result = buildFingerprint(dir);
    assert.deepEqual(result.problems, []);
    assert.deepEqual(result.fingerprint.dependencies.map((d) => d.name), ["example-package"]);
  });
});

test("a workspace manifest under a lockfile is covered, and other lockfile formats are named", () => {
  const lock = '{"lockfileVersion":3,"packages":{"":{}}}';
  const files = { "package-lock.json": lock, "package.json": "{}", "packages/a/package.json": "{}", "other/yarn.lock": "", "other/package.json": "{}" };
  withRepo(files, (dir) => {
    const result = buildFingerprint(dir, { ref: "main" });
    assert.equal(result.fingerprint.repo.ref, "main");
    assert.deepEqual(result.fingerprint.ecosystems, ["npm"]);
    assert.deepEqual(result.problems.map((p) => p.file), ["other/yarn.lock"]);
    assert.match(result.problems[0]!.message, /not a supported lockfile format/);
  });
});

test("a repo path that cannot be read is an error, not an empty result", () => {
  assert.throws(() => buildFingerprint(join(repo, "does-not-exist")), /does-not-exist/);
});

test("npm dependents are returned beside the fingerprint, never inside it", () => {
  const lock = JSON.stringify({
    lockfileVersion: 3,
    packages: {
      "": { dependencies: { "example-sole": "^1.0.0", "example-lib": "^1.0.0" } },
      "node_modules/example-sole": { version: "1.0.0" },
      "node_modules/example-lib": { version: "1.0.0", dependencies: { "example-shared": "^1.0.0" } },
      "node_modules/example-shared": { version: "1.0.0" },
    },
  });
  withRepo({ "package-lock.json": lock, "requirements.txt": "example-py==1.0\n" }, (dir) => {
    const result = buildFingerprint(dir);
    assert.equal(validate(result.fingerprint), true, JSON.stringify(validate.errors));
    assert.deepEqual(
      result.fingerprint.dependencies.map((d) => [d.name, result.requiredByOthers.get(d)]),
      [["example-sole", false], ["example-lib", false], ["example-shared", true], ["example-py", undefined]],
    );
  });
});
