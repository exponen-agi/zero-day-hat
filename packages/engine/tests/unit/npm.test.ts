import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNpmLockfile } from "../../src/fingerprint/npm.ts";

const text = readFileSync(new URL("../fixtures/package-lock.v3.json", import.meta.url), "utf8");
const deps = parseNpmLockfile(text, "package-lock.json");
const find = (name: string) => deps.filter((d) => d.name === name);

test("lists every installed version, including nested duplicates", () => {
  assert.deepEqual(find("example-transitive").map((d) => d.version).sort(), ["0.3.0", "0.4.1"]);
});

test("marks direct, transitive, prod and dev", () => {
  assert.deepEqual(find("example-package"), [
    { ecosystem: "npm", name: "example-package", version: "1.2.3", direct: true, scope: "prod", source_file: "package-lock.json" },
  ]);
  assert.equal(find("example-transitive").every((d) => !d.direct), true);
  assert.deepEqual(find("example-dev-tool").map((d) => [d.direct, d.scope]), [[true, "dev"]]);
  assert.deepEqual(find("@example/scoped").map((d) => [d.direct, d.scope]), [[false, "dev"]]);
});

test("uses the real package name for an alias", () => {
  assert.equal(find("example-alias").length, 0);
  assert.deepEqual(find("example-real").map((d) => [d.version, d.direct]), [["2.0.1", true]]);
});

test("skips the root project, workspace folders and workspace links", () => {
  assert.equal(find("example-app").length, 0);
  assert.equal(find("example-workspace").length, 0);
  assert.equal(deps.length, 6);
});

test("rejects malformed input and lockfile v1 with a clear error", () => {
  assert.throws(() => parseNpmLockfile("{not json", "package-lock.json"), /package-lock\.json.*not valid JSON/);
  assert.throws(() => parseNpmLockfile('{"lockfileVersion":1,"dependencies":{}}', "x/package-lock.json"), /lockfileVersion 1/);
});
