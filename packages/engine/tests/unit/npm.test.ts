import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseNpmLockfile, readNpmLockfile } from "../../src/fingerprint/npm.ts";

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

/** Which installed packages another installed package requires, as `name@version: boolean`. */
const requiredOf = (packages: Record<string, unknown>) => {
  const { dependencies, requiredByOthers } = readNpmLockfile(JSON.stringify({ lockfileVersion: 3, packages }), "package-lock.json");
  return Object.fromEntries(dependencies.map((d) => [`${d.name}@${d.version}`, requiredByOthers.get(d)]));
};
const ROOT = { "": { name: "example-app", dependencies: { "example-sole": "^1.0.0", "example-lib": "^1.0.0" } } };

test("dependents: a direct dependency nobody else lists is not required by others", () => {
  assert.deepEqual(requiredOf({ ...ROOT, "node_modules/example-sole": { version: "1.0.0" }, "node_modules/example-lib": { version: "1.0.0" } }), {
    "example-sole@1.0.0": false,
    "example-lib@1.0.0": false,
  });
});

test("dependents: the root's own dependencies do not count, another package's do", () => {
  const r = requiredOf({ ...ROOT, "node_modules/example-sole": { version: "1.0.0" }, "node_modules/example-lib": { version: "1.0.0", dependencies: { "example-sole": "^1.0.0" } } });
  assert.deepEqual(r, { "example-sole@1.0.0": true, "example-lib@1.0.0": false });
});

test("dependents: a name resolves from the requiring package's node_modules upward, per installed copy", () => {
  const r = requiredOf({
    ...ROOT,
    "node_modules/example-sole": { version: "1.0.0" },
    "node_modules/example-lib": { version: "1.0.0", dependencies: { "example-sole": "^2.0.0" } },
    "node_modules/example-lib/node_modules/example-sole": { version: "2.0.0" },
    // Resolves example-sole to the copy one level up (2.0.0) and example-top to the root copy.
    "node_modules/example-lib/node_modules/example-deep": { version: "1.0.0", dependencies: { "example-sole": "^2.0.0", "example-top": "^1.0.0" } },
    "node_modules/example-top": { version: "1.0.0" },
  });
  assert.deepEqual(r, {
    "example-sole@1.0.0": false,
    "example-lib@1.0.0": false,
    "example-sole@2.0.0": true,
    "example-deep@1.0.0": false,
    "example-top@1.0.0": true,
  });
});

test("dependents: optional dependencies resolve like the others", () => {
  const r = requiredOf({ ...ROOT, "node_modules/example-sole": { version: "1.0.0" }, "node_modules/example-lib": { version: "1.0.0", optionalDependencies: { "example-sole": "^1.0.0" } } });
  assert.equal(r["example-sole@1.0.0"], true);
});

test("dependents: a peer dependency counts against every installed copy of that name", () => {
  const r = requiredOf({
    ...ROOT,
    "node_modules/example-sole": { version: "1.0.0" },
    "node_modules/example-lib": { version: "1.0.0", peerDependencies: { "example-sole": "^2.0.0" } },
    "node_modules/example-other/node_modules/example-sole": { version: "2.0.0" },
    "node_modules/example-other": { version: "1.0.0" },
  });
  assert.equal(r["example-sole@1.0.0"], true);
  assert.equal(r["example-sole@2.0.0"], true);
});

test("dependents: a name that does not resolve counts against every copy of that name", () => {
  // example-lib cannot reach the only copy, which sits under example-other: the lockfile does not settle it.
  const r = requiredOf({
    ...ROOT,
    "node_modules/example-lib": { version: "1.0.0", dependencies: { "example-sole": "^1.0.0" } },
    "node_modules/example-other": { version: "1.0.0" },
    "node_modules/example-other/node_modules/example-sole": { version: "1.0.0" },
  });
  assert.equal(r["example-sole@1.0.0"], true);
});

test("dependents: a workspace is another package, and a dependency reached through a link counts", () => {
  const r = requiredOf({
    "": { name: "example-app", workspaces: ["packages/*"], dependencies: { "example-sole": "^1.0.0", "example-ws": "*" } },
    "node_modules/example-sole": { version: "1.0.0" },
    "node_modules/example-ws": { resolved: "packages/example-ws", link: true },
    "packages/example-ws": { name: "example-ws", version: "0.0.1", devDependencies: { "example-sole": "^1.0.0" } },
  });
  assert.deepEqual(r, { "example-sole@1.0.0": true });
});

test("dependents: parseNpmLockfile still returns plain dependencies, without the extra field", () => {
  for (const d of deps) assert.deepEqual(Object.keys(d).sort(), ["direct", "ecosystem", "name", "scope", "source_file", "version"]);
});
