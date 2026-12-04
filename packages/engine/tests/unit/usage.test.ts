import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readNpmLockfile } from "../../src/fingerprint/npm.ts";
import { checkUsage, readRepo } from "../../src/stages/usage.ts";
import type { Overlay } from "../../src/types.ts";

const example = JSON.parse(
  readFileSync(new URL("../../../../schemas/examples/overlay.example.json", import.meta.url), "utf8"),
) as Overlay;
type Sym = NonNullable<Overlay["affected_symbols"]>[number];
const fn = (symbol: string, kind: Sym["kind"] = "function", pkg = "example-web-lib"): Sym => ({ package: pkg, symbol, kind });
const withSymbols = (...affected_symbols: Sym[]): Overlay => ({ ...example, affected_symbols });

const made: string[] = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A throwaway fake repository. Nothing in it is real code. */
function repo(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "usage-example-"));
  made.push(root);
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
  return root;
}

const PKG_JSON = JSON.stringify({ name: "example-shop", dependencies: { "example-web-lib": "^1.2.0" }, scripts: { test: "node --test" } });
const SOLE = { direct: true, required_by_others: false };
const npm = { ecosystem: "npm", name: "example-web-lib" };
const run = (files: Record<string, string>, overlay: Overlay | null = example, dependency: typeof SOLE | { direct: boolean } = SOLE) =>
  checkUsage({ overlay, subject: npm, dependency, repo: readRepo(repo({ "package.json": PKG_JSON, ...files })) });

test("skipped: no overlay, no symbols, or no symbols for this package", () => {
  assert.deepEqual(run({}, null), { status: "skipped", reason: "no overlay for this advisory" });
  assert.equal(run({}, withSymbols()).status, "skipped");
  assert.equal(run({}, { ...example, affected_symbols: undefined }).status, "skipped");
  assert.equal(run({}, withSymbols(fn("parseRequest", "function", "example-other-lib"))).status, "skipped");
});

test("pass: package imported and symbol referenced, reason names file and line", () => {
  const variants = [
    'import { parseRequest } from "example-web-lib";\nparseRequest(x);\n',
    "const lib = require('example-web-lib');\n\nlib.parseRequest(x);\n",
    'import lib from "example-web-lib/parser";\nlib.parseRequest(x);\n',
    'const lib = await import("example-web-lib");\nlib.parseRequest(x);\n',
    'export { parseRequest } from "example-web-lib";\n',
  ];
  for (const text of variants) {
    const r = run({ "src/app.ts": text });
    assert.equal(r.status, "pass", text);
    assert.match(r.reason, /src\/app\.ts:\d+/);
  }
  assert.match(run({ "src/app.js": variants[1]! }).reason, /src\/app\.js:3/);
});

test("drop: sole direct dependency, whole repo scanned, no import, no symbol, no mention", () => {
  const r = run({ "src/app.js": 'import x from "example-other-lib";\nimport y from "./example-web-lib-local.js";\nx(y);\n', "docs/notes.md": "Nothing relevant.\n" });
  assert.equal(r.status, "drop");
  assert.match(r.reason, /example-web-lib/);
  assert.match(r.reason, /parseRequest/);
  assert.match(r.reason, /3 files/);
});

test("unknown: imported but the symbol is not referenced by name", () => {
  const r = run({ "src/app.js": 'import lib from "example-web-lib";\nlib.handle(x);\n' });
  assert.equal(r.status, "unknown");
  assert.match(r.reason, /src\/app\.js:1/);
});

test("unknown: symbol name appears although the package is not imported", () => {
  assert.equal(run({ "src/app.js": "function parseRequest() {}\n" }).status, "unknown");
});

test("unknown: transitive-only dependency, even when nothing in the repo imports it", () => {
  const r = run({ "src/app.js": "console.log(1);\n" }, example, { direct: false });
  assert.equal(r.status, "unknown");
  assert.match(r.reason, /transitive/);
});

test("unknown: a direct dependency that another installed package may also load", () => {
  assert.equal(run({ "src/app.js": "console.log(1);\n" }, example, { direct: true }).status, "unknown");
  assert.equal(run({ "src/app.js": "console.log(1);\n" }, example, { direct: true, required_by_others: true }).status, "unknown");
});

test("unknown: dynamic require or import of a computed name", () => {
  for (const text of ["const m = require(name);\n", "const m = await import(name);\n", "require(`${prefix}-lib`);\n", "require('example-' + suffix);\n"]) {
    const r = run({ "src/app.js": text });
    assert.equal(r.status, "unknown", text);
    assert.match(r.reason, /src\/app\.js:1/);
  }
  // A computed path under the repo cannot name a package.
  assert.equal(run({ "src/app.js": "require('./locales/' + lang);\nimport(`./pages/${p}.js`);\n" }).status, "drop");
});

test("unknown: symbol kinds the checker cannot look for", () => {
  for (const kind of ["config", "endpoint", "binary"] as const) {
    const r = run({ "src/app.js": "console.log(1);\n" }, withSymbols(fn("parseRequest"), fn("example.setting", kind)));
    assert.equal(r.status, "unknown", kind);
    assert.match(r.reason, new RegExp(kind));
  }
});

test("unknown: the package is named outside an import (npm script, config, shell)", () => {
  const scripts = JSON.stringify({ dependencies: { "example-web-lib": "1" }, scripts: { start: "example-web-lib --port 8080" } });
  assert.equal(run({ "package.json": scripts }).status, "unknown");
  assert.equal(run({ "Dockerfile": 'CMD ["npx", "example-web-lib"]\n' }).status, "unknown");
  assert.equal(run({ ".example-rc.yml": "plugins:\n  - example-web-lib\n" }).status, "unknown");
  // Being declared in a manifest or lockfile is not a use.
  assert.equal(run({ "package-lock.json": '{"packages":{"node_modules/example-web-lib":{}}}', "src/app.js": "console.log(1);\n" }).status, "drop");
});

test("unknown: no source file of the ecosystem's language at all, so a missing import proves nothing", () => {
  // npm used only for build tooling, in a repository whose code is Go (or in files the stage does not read).
  const cases: Record<string, string>[] = [{ "main.go": "package main\n" }, {}, { "src/App.java": "class App {}\n", "README.md": "Run make.\n" }];
  for (const files of cases) {
    const r = run(files);
    assert.equal(r.status, "unknown", JSON.stringify(files));
    assert.match(r.reason, /no npm source files were found/);
  }
  const py = runPy({ "main.go": "package main\n", "src/app.js": "console.log(1);\n" }, pyFn("example_yaml.loader", "module"));
  assert.equal(py.status, "unknown");
  assert.match(py.reason, /no PyPI source files were found/);
  // package.json scripts are still searched first, and name the file that mentions the package.
  const scripts = JSON.stringify({ devDependencies: { "example-web-lib": "1" }, scripts: { build: "example-web-lib build" } });
  assert.match(run({ "package.json": scripts, "main.go": "package main\n" }).reason, /package\.json names it/);
});

test("unknown: a source file that could not be read in full, or a symlink", () => {
  const big = run({ "src/big.js": "x".repeat(1024 * 1024 + 1) });
  assert.equal(big.status, "unknown");
  assert.match(big.reason, /src\/big\.js/);
  const root = repo({ "package.json": PKG_JSON, "src/app.js": "console.log(1);\n" });
  symlinkSync(tmpdir(), join(root, "linked"));
  assert.equal(checkUsage({ overlay: example, subject: npm, dependency: SOLE, repo: readRepo(root) }).status, "unknown");
});

test("unknown: no repository to scan, or an ecosystem without a checker", () => {
  assert.equal(checkUsage({ overlay: example, subject: npm, dependency: SOLE }).status, "unknown");
  const maven = withSymbols(fn("parseRequest", "function", "org.example:example-artifact"));
  const r = checkUsage({ overlay: maven, subject: { ecosystem: "Maven", name: "org.example:example-artifact" }, dependency: SOLE, repo: readRepo(repo({})) });
  assert.equal(r.status, "unknown");
});

test("node_modules, .git and virtualenvs are not the repo's own code", () => {
  const hit = 'require("example-web-lib").parseRequest();\n';
  const r = run({ "node_modules/example-web-lib/index.js": hit, ".git/hooks/pre-commit.js": hit, "env/pyvenv.cfg": "home = /usr\n", "env/lib/x.js": hit, "src/app.js": "console.log(1);\n" });
  assert.equal(r.status, "drop");
  // A directory merely named build may hold hand-written scripts, so it is scanned.
  assert.equal(run({ "build/webpack.config.js": hit }).status, "pass");
});

const pypi = { ecosystem: "PyPI", name: "Example_Py.Lib" };
const runPy = (files: Record<string, string>, ...symbols: Sym[]) =>
  checkUsage({ overlay: withSymbols(...symbols), subject: pypi, dependency: SOLE, repo: readRepo(repo({ "requirements.txt": "example-py-lib==1.0\n", ...files })) });
const pyFn = (symbol: string, kind: Sym["kind"] = "function") => fn(symbol, kind, "example-py-lib");

test("PyPI pass: module symbol imported, or guessed import name with the symbol referenced", () => {
  const mod = pyFn("example_yaml.loader", "module");
  for (const text of ["import example_yaml.loader\n", "import os, example_yaml.loader as l\n", "from example_yaml.loader import load\n", "from example_yaml import loader\n", "from example_yaml import (\n    loader,\n)\n"]) {
    const r = runPy({ "app/main.py": text }, mod);
    assert.equal(r.status, "pass", text);
    assert.match(r.reason, /app\/main\.py:1/);
  }
  const guessed = runPy({ "app/main.py": "import example_py_lib\n\nexample_py_lib.load(data)\n" }, pyFn("load"));
  assert.equal(guessed.status, "pass");
  assert.match(guessed.reason, /app\/main\.py:3/);
});

test("PyPI drop: only when every symbol is a module path, and none of it is imported", () => {
  const r = runPy({ "app/main.py": "import os\nfrom . import example_local\nfrom example_other import thing\n" }, pyFn("example_yaml.loader", "module"));
  assert.equal(r.status, "drop");
  assert.match(r.reason, /example_yaml/);
});

test("PyPI unknown: import name cannot be derived from the overlay for a function or class", () => {
  const r = runPy({ "app/main.py": "import os\n" }, pyFn("load"));
  assert.equal(r.status, "unknown");
  assert.match(r.reason, /import name/);
});

test("PyPI unknown: parent package imported but not the affected module; dynamic import", () => {
  const mod = pyFn("example_yaml.loader", "module");
  assert.equal(runPy({ "app/main.py": "import example_yaml\n" }, mod).status, "unknown");
  assert.equal(runPy({ "app/main.py": "import importlib\nm = importlib.import_module(name)\n" }, mod).status, "unknown");
  assert.equal(runPy({ "app/main.py": "m = __import__(name)\n" }, mod).status, "unknown");
  assert.equal(runPy({ "Dockerfile": 'CMD ["python", "-m", "example_yaml"]\n' }, mod).status, "unknown");
});

test("the scan reads files and nothing else: every result has a reason", () => {
  for (const r of [run({}), run({ "a.js": "x" }, null), runPy({}, pyFn("load"))]) assert.ok(r.reason.length > 0);
});

// The lockfile's dependents decide `required_by_others` (fingerprint/npm.ts). Fake packages only.
const reviewed: Overlay = {
  ...example,
  provenance: { drafted_by: "human", reviewed_by: ["example-reviewer"], reviewed_on: "2026-11-07" },
  affected_symbols: [fn("parseRequest"), fn("example-web-lib/parser", "module")],
};
const fromLock = (packages: Record<string, unknown>, files: Record<string, string> = { "src/app.js": "console.log(1);\n" }) => {
  const lock = readNpmLockfile(JSON.stringify({ lockfileVersion: 3, packages }), "package-lock.json");
  const dep = lock.dependencies.find((d) => d.name === "example-web-lib" && d.direct)!;
  const dependency = { direct: dep.direct, required_by_others: lock.requiredByOthers.get(dep) };
  return checkUsage({ overlay: reviewed, subject: npm, dependency, repo: readRepo(repo({ "package.json": PKG_JSON, ...files })) });
};
const LOCK_ROOT = { "": { name: "example-shop", dependencies: { "example-web-lib": "^1.2.0", "example-other-lib": "^1.0.0" } } };

test("lockfile: a direct dependency no other installed package lists, never imported, drops", () => {
  const r = fromLock({ ...LOCK_ROOT, "node_modules/example-web-lib": { version: "1.2.3" }, "node_modules/example-other-lib": { version: "1.0.0" } });
  assert.equal(r.status, "drop");
  assert.match(r.reason, /no other installed package requires/);
});

test("lockfile: the same package also required by another installed package is unknown", () => {
  const r = fromLock({ ...LOCK_ROOT, "node_modules/example-web-lib": { version: "1.2.3" }, "node_modules/example-other-lib": { version: "1.0.0", dependencies: { "example-web-lib": "^1.0.0" } } });
  assert.equal(r.status, "unknown");
  assert.match(r.reason, /other installed package/);
});

test("lockfile: another package that resolves its own nested copy leaves the direct copy droppable", () => {
  const r = fromLock({
    ...LOCK_ROOT,
    "node_modules/example-web-lib": { version: "1.2.3" },
    "node_modules/example-other-lib": { version: "1.0.0", dependencies: { "example-web-lib": "^0.9.0" } },
    "node_modules/example-other-lib/node_modules/example-web-lib": { version: "0.9.0" },
  });
  assert.equal(r.status, "drop");
});

test("lockfile: a peer, an optional or an ambiguous dependent gives unknown", () => {
  for (const other of [{ peerDependencies: { "example-web-lib": "^1.0.0" } }, { optionalDependencies: { "example-web-lib": "^1.0.0" } }]) {
    const packages = { ...LOCK_ROOT, "node_modules/example-web-lib": { version: "1.2.3" }, "node_modules/example-other-lib": { version: "1.0.0", ...other } };
    assert.equal(fromLock(packages).status, "unknown", JSON.stringify(other));
  }
  // Installed under an alias: example-other-lib asks for example-web-lib by its real name, which
  // no node_modules folder holds, so the lockfile cannot say which copy it loads.
  const aliased = fromLock({
    "": { name: "example-shop", dependencies: { "example-alias": "npm:example-web-lib@^1.2.0", "example-other-lib": "^1.0.0" } },
    "node_modules/example-alias": { name: "example-web-lib", version: "1.2.3" },
    "node_modules/example-other-lib": { version: "1.0.0", dependencies: { "example-web-lib": "^1.0.0" } },
  });
  assert.equal(aliased.status, "unknown");
});
