import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parsePypiLockfile } from "../../src/fingerprint/pypi.ts";
import { checkUsage, readRepo } from "../../src/stages/usage.ts";
import type { Overlay } from "../../src/types.ts";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
const dep = (name: string, version: string, scope: "prod" | "dev", source_file: string) => ({
  ecosystem: "PyPI",
  name,
  version,
  direct: false,
  scope,
  source_file,
});

test("requirements.txt: reads exact pins with extras, markers, comments and hash continuations", () => {
  const { dependencies } = parsePypiLockfile(fixture("pypi-requirements.txt"), "requirements.txt");
  assert.deepEqual(dependencies, [
    dep("example-package", "1.2.3", "prod", "requirements.txt"),
    dep("Example_Mixed", "2.0.0", "prod", "requirements.txt"),
    dep("example-hashed", "4.5.6", "prod", "requirements.txt"),
  ]);
});

test("requirements.txt: lines that are not exact pins are reported with line and reason, never dropped", () => {
  const { skipped } = parsePypiLockfile(fixture("pypi-requirements.txt"), "requirements.txt");
  assert.deepEqual(
    skipped.map((s) => [s.line, s.entry]),
    [
      [3, "-r pypi-other.txt"],
      [4, "-e ./example-local"],
      [11, "example-range>=1.0"],
      [12, "example-wildcard==1.*"],
      [13, "example-url @ https://example.invalid/example-url-1.0.tar.gz"],
      [14, "git+https://example.invalid/example-vcs.git@v1.0#egg=example-vcs"],
    ],
  );
  assert.equal(skipped.every((s) => s.reason.length > 0), true);
  assert.match(skipped[0]!.reason, /not followed/);
  assert.match(skipped[2]!.reason, /not an exact/);
});

test("requirements.txt: index options are not dependencies, and === is not read as a pin", () => {
  const { dependencies, skipped } = parsePypiLockfile(
    "--extra-index-url https://example.invalid/simple\n--require-hashes\nexample-a===1.0\nexample-b==1.0,!=1.1\n",
    "sub/requirements-dev.txt",
  );
  assert.deepEqual(dependencies, []);
  assert.deepEqual(skipped.map((s) => s.line), [3, 4]);
});

test("poetry.lock: reads [[package]] tables and takes dev only from category or groups", () => {
  const { dependencies, skipped } = parsePypiLockfile(fixture("pypi-poetry.lock"), "poetry.lock");
  assert.deepEqual(dependencies, [
    dep("example-web", "3.0.2", "prod", "poetry.lock"),
    dep("example-util", "1.4.0", "prod", "poetry.lock"),
    dep("example-linter", "0.9.1", "dev", "poetry.lock"),
    dep("example-old-dev", "7.0.0", "dev", "poetry.lock"),
    dep("example-shared", "1.0.0", "prod", "poetry.lock"),
  ]);
  assert.deepEqual(skipped, []);
});

test("poetry.lock: keys in sub-tables are not mistaken for the package's own", () => {
  const text = '[[package]]\nname = "example-a"\nversion = "1.0.0"\n\n[package.dependencies]\nversion = ">=2.0"\nname = "*"\n\n[metadata]\n';
  assert.deepEqual(parsePypiLockfile(text, "poetry.lock").dependencies, [dep("example-a", "1.0.0", "prod", "poetry.lock")]);
});

test("uv.lock: reads registry packages and leaves out the project itself and its workspace members", () => {
  const { dependencies, skipped } = parsePypiLockfile(fixture("pypi-uv.lock"), "app/uv.lock");
  assert.deepEqual(dependencies, [
    dep("example-lib", "2.1.0", "prod", "app/uv.lock"),
    dep("example-dep", "0.3.0", "prod", "app/uv.lock"),
  ]);
  assert.deepEqual(skipped, []);
});

test("uv.lock and poetry.lock: a package without a version is reported, not dropped", () => {
  const text = 'version = 1\n\n[[package]]\nname = "example-a"\nsource = { git = "https://example.invalid/a.git" }\n';
  const { dependencies, skipped } = parsePypiLockfile(text, "uv.lock");
  assert.deepEqual(dependencies, []);
  assert.deepEqual(skipped.map((s) => [s.line, s.entry]), [[3, "example-a"]]);
  assert.match(skipped[0]!.reason, /no version/);
});

test("Pipfile.lock: default is prod, develop is dev, entries without a pin are reported", () => {
  const { dependencies, skipped } = parsePypiLockfile(fixture("pypi-Pipfile.lock"), "Pipfile.lock");
  assert.deepEqual(dependencies, [
    dep("example-package", "1.2.3", "prod", "Pipfile.lock"),
    dep("example-shared", "1.0.0", "prod", "Pipfile.lock"),
    dep("example-dev-tool", "3.1.0", "dev", "Pipfile.lock"),
  ]);
  assert.deepEqual(skipped.map((s) => s.entry), ["example-vcs"]);
  assert.match(skipped[0]!.reason, /no "==" version/);
});

test("rejects malformed files with an error that names the file", () => {
  assert.throws(() => parsePypiLockfile("{not json", "x/Pipfile.lock"), /x\/Pipfile\.lock.*not valid JSON/);
  assert.throws(() => parsePypiLockfile('{"packages":{}}', "Pipfile.lock"), /Pipfile\.lock.*default.*develop/);
  assert.throws(() => parsePypiLockfile("this is not a lockfile\n", "poetry.lock"), /poetry\.lock.*\[\[package\]\]/);
  assert.throws(() => parsePypiLockfile('version = 1\n\n[[package]]\nversion = "1.0.0"\n', "uv.lock"), /uv\.lock.*line 3.*name/);
});

test("refuses a file name it does not know instead of guessing the format", () => {
  assert.throws(() => parsePypiLockfile("example-a==1.0\n", "pdm.lock"), /pdm\.lock.*not a supported/);
});

test("a PyPI dependency from a lockfile can never get usage status drop", () => {
  // No supported Python format says what the project itself declared, so every PyPI
  // dependency is treated as possibly transitive, and the usage stage must not drop it.
  const example = JSON.parse(readFileSync(new URL("../../../../schemas/examples/overlay.example.json", import.meta.url), "utf8")) as Overlay;
  const overlay: Overlay = {
    ...example,
    packages: [{ ecosystem: "PyPI", name: "example-package" }],
    affected_symbols: [{ package: "example-package", symbol: "example_package.parser", kind: "module" }],
  };
  // The fixture repo imports nothing, so only `direct` stands between this and a drop.
  const repo = readRepo(fileURLToPath(new URL("../fixtures/repo-example", import.meta.url)));
  for (const name of ["pypi-requirements.txt", "pypi-poetry.lock", "pypi-uv.lock", "pypi-Pipfile.lock"]) {
    const source = name.replace(/^pypi-/, "");
    for (const dep of parsePypiLockfile(fixture(name), source).dependencies) {
      assert.equal(dep.direct, false, `${name} ${dep.name}`);
      const subject = { ecosystem: "PyPI", name: dep.name };
      const r = checkUsage({ overlay: { ...overlay, affected_symbols: [{ package: dep.name, symbol: "example_package.parser", kind: "module" }] }, subject, dependency: { ...dep, required_by_others: false }, repo });
      assert.notEqual(r.status, "drop", `${name} ${dep.name}: ${r.reason}`);
    }
  }
});
