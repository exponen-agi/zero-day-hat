import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { makeFinding } from "../../src/findings.ts";
import { proposeFix } from "../../src/fix/propose.ts";
import { matchAdvisory } from "../../src/stages/match.ts";
import type { OsvRecord } from "../../src/types.ts";

// T029 / FR-007 / constitution III: propose_fix is a dry run. The working tree is byte-identical
// afterwards, and nothing reaches the network (no Git host, no OSV).

const fixture = fileURLToPath(new URL("../fixtures/fix-npm-direct", import.meta.url));
const cli = fileURLToPath(new URL("../../../cli/src/cli.ts", import.meta.url));
const advisory = JSON.parse(readFileSync(new URL("../fixtures/osv.EXAMPLE-0001.json", import.meta.url), "utf8")) as OsvRecord;

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tempDir = (prefix: string) => {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
};

/** Every file under root (dotfiles included), as relative path and sha256 of its content. */
function treeHash(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out[relative(root, p)] = createHash("sha256").update(readFileSync(p)).digest("hex");
    }
  };
  walk(root);
  return out;
}

function copyOfFixture() {
  const repo = tempDir("zdh-propose-repo-");
  cpSync(fixture, repo, { recursive: true });
  // A .git folder in the copy: anything that touched git would change it.
  mkdirSync(join(repo, ".git"));
  writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
  return repo;
}

test("proposeFix leaves the working tree byte-identical and calls no fetch", () => {
  const repo = copyOfFixture();
  const before = treeHash(repo);
  assert.ok(Object.keys(before).length >= 3);

  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    calls.push(String(input));
    throw new Error("propose_fix must not contact any host");
  }) as typeof fetch;
  try {
    const subject = { ecosystem: "npm", name: "example-package", version: "1.2.3", location: "package-lock.json" };
    const finding = makeFinding(advisory, subject, matchAdvisory(subject, advisory), new Date());
    const proposal = proposeFix(finding, repo, advisory);
    assert.equal(proposal.kind, "dependency_bump");
    assert.match(proposal.diff, /"example-package": "\^1\.2\.4"/);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(treeHash(repo), before);
});

test("zdh scan, explain and propose-fix (offline) leave the working tree byte-identical", () => {
  const repo = copyOfFixture();
  const before = treeHash(repo);
  const cache = tempDir("zdh-propose-cache-");
  for (const name of ["example-package", "example-transitive", "example-dev-tool"]) {
    const file = join(cache, "osv", "packages", "npm", `${name}.json`);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ fetched_at: new Date().toISOString(), data: name === "example-package" ? [advisory] : [] }));
  }
  // A fetch that throws, loaded before the CLI: any network call makes the command fail.
  const noFetch = `data:text/javascript,globalThis.fetch=()=>{throw new Error("network call in a dry run")}`;
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ["--import", noFetch, cli, ...args], { encoding: "utf8", env: { ...process.env, ZDH_CACHE_DIR: cache } });

  const scanned = run("scan", repo, "--offline", "--json");
  assert.equal(scanned.status, 1, scanned.stderr);
  const id = JSON.parse(scanned.stdout).findings.find((f: { disposition: string }) => f.disposition === "surfaced").id;
  const explained = run("explain", id, repo, "--json");
  assert.equal(explained.status, 0, explained.stderr);
  const proposed = run("propose-fix", id, repo);
  assert.equal(proposed.status, 0, proposed.stderr);
  assert.match(proposed.stdout, /Nothing was changed\./);

  assert.deepEqual(treeHash(repo), before);
});
