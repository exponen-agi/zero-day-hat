import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadFeed } from "@zero-day-hat/engine";

// Every run is --offline against a pre-seeded OSV cache: these tests never touch the network.

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const fixtures = fileURLToPath(new URL("../../engine/tests/fixtures/", import.meta.url));
const repo = join(fixtures, "repo-example");
const advisory = JSON.parse(readFileSync(join(fixtures, "osv.EXAMPLE-0001.json"), "utf8"));
const PACKAGES = ["npm/example-package", "npm/example-transitive", "PyPI/example-package", "PyPI/example-web", "PyPI/example-linter"];

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A cache dir with an OSV entry for every package in the fixture repo. EXAMPLE-0001 matches the npm one only. */
function seededCache(withAdvisory = ["npm/example-package", "PyPI/example-package"]) {
  const dir = mkdtempSync(join(tmpdir(), "zdh-cli-"));
  made.push(dir);
  for (const p of PACKAGES) {
    const [ecosystem, name] = p.split("/") as [string, string];
    const file = join(dir, "osv", "packages", ecosystem, `${name}.json`);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify({ fetched_at: new Date().toISOString(), data: withAdvisory.includes(p) ? [advisory] : [] }));
  }
  return dir;
}

const run = (args: string[], cache: string) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env: { ...process.env, ZDH_CACHE_DIR: cache } });

test("scan: exit 1 with surfaced findings; counts, then one line per surfaced finding, then warnings", () => {
  const r = run(["scan", repo, "--offline"], seededCache());
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.match(lines[0]!, /1 surfaced, 0 watch, 1 dropped/);
  const surfaced = lines.filter((l) => l.startsWith("SURFACED "));
  assert.equal(surfaced.length, 1);
  assert.match(surfaced[0]!, /EXAMPLE-0001 npm example-package@1\.2\.3 \(package-lock\.json\): surfaced/);
  assert.ok(lines.some((l) => l.startsWith("warning: ") && /no verified feed/.test(l)));
  assert.ok(lines.some((l) => l.startsWith("warning: services/broken/Pipfile.lock")));
  assert.ok(lines.findIndex((l) => l.startsWith("warning: ")) > lines.findIndex((l) => l.startsWith("SURFACED ")));
});

test("scan --json prints the scan result object", () => {
  const r = run(["scan", repo, "--offline", "--json"], seededCache());
  assert.equal(r.status, 1, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(Object.keys(out).sort(), ["feed", "findings", "summary", "warnings"]);
  assert.equal(out.feed, null);
  assert.deepEqual(out.summary, { surfaced: 1, watch: 0, dropped: 1 });
});

test("scan: exit 0 when nothing is surfaced", () => {
  const r = run(["scan", repo, "--offline"], seededCache([]));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /0 surfaced, 0 watch, 0 dropped/);
});

test("scan: exit 2 with a message when OSV data is missing offline, or the path does not exist", () => {
  const empty = mkdtempSync(join(tmpdir(), "zdh-cli-"));
  made.push(empty);
  const r = run(["scan", repo, "--offline"], empty);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /offline and no cached copy/);
  const missing = run(["scan", join(repo, "does-not-exist"), "--offline"], seededCache());
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /does-not-exist/);
});

test("unknown commands and bad options exit 2 with usage", () => {
  for (const args of [[], ["frobnicate"], ["scan", "--max-feed-age-hours", "soon"], ["scan", "--nope"]]) {
    const r = run(args, seededCache());
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /Usage|zdh/);
  }
});

test("--feed-dir: a signed-looking release is still refused, because this build cannot verify signatures", () => {
  const cache = seededCache();
  const candidate = mkdtempSync(join(tmpdir(), "zdh-cli-feed-"));
  made.push(candidate);
  cpSync(join(fixtures, "feed-good"), candidate, { recursive: true });
  writeFileSync(join(candidate, "manifest.json.sigstore.json"), "{}");
  const r = run(["scan", repo, "--offline", "--json", "--feed-dir", candidate], cache);
  const out = JSON.parse(r.stdout);
  assert.equal(out.feed, null);
  assert.ok(out.warnings.some((w: string) => /signature verification is not available in this build/.test(w)), out.warnings.join("\n"));
  assert.equal(existsSync(join(cache, "feed", "verified")), false);
  const status = JSON.parse(run(["feed-status", "--json", "--feed-dir", candidate], cache).stdout);
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /signature verification is not available in this build/);
});

test("feed-status never claims a feed is verified, even when the cache holds a stored bundle", async () => {
  const cache = seededCache();
  const candidate = mkdtempSync(join(tmpdir(), "zdh-cli-feed-"));
  made.push(candidate);
  cpSync(join(fixtures, "feed-good"), candidate, { recursive: true });
  writeFileSync(join(candidate, "manifest.json.sigstore.json"), "{}");
  // Store a bundle the way a build with a real verifier would (a stub stands in for it here).
  const stub = { verify: async () => ({ ok: true, signer: "stub-signer", reason: "" }) };
  await loadFeed({ candidateDir: candidate, cacheDir: cache, verifier: stub, maxAgeHours: 48, engineVersion: "0.0.0" });
  assert.equal(existsSync(join(cache, "feed", "verified")), true);

  const r = run(["feed-status", "--json"], cache);
  assert.equal(r.status, 0, r.stderr);
  const status = JSON.parse(r.stdout);
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /cannot verify signatures/);
  const human = run(["feed-status"], cache);
  assert.doesNotMatch(human.stdout, /signature verified: yes/i);
  const scanned = JSON.parse(run(["scan", repo, "--offline", "--json"], cache).stdout);
  assert.equal(scanned.feed, null);
});

// T039: explain and propose-fix read the last scan saved by `zdh scan` for the same repository.

const fixRepo = join(fixtures, "fix-npm-direct");
/** seededCache, plus the dev tool that only the fix-npm-direct fixture has. */
function seededFixCache() {
  const dir = seededCache();
  const file = join(dir, "osv", "packages", "npm", "example-dev-tool.json");
  writeFileSync(file, JSON.stringify({ fetched_at: new Date().toISOString(), data: [] }));
  return dir;
}
const surfacedId = (stdout: string) => JSON.parse(stdout).findings.find((f: { disposition: string }) => f.disposition === "surfaced").id as string;

test("scan saves its full result, dropped findings included, in the cache's scans folder", () => {
  const cache = seededCache();
  const r = run(["scan", repo, "--offline", "--json"], cache);
  const files = readdirSync(join(cache, "scans"));
  assert.equal(files.length, 1);
  const stored = JSON.parse(readFileSync(join(cache, "scans", files[0]!), "utf8"));
  assert.equal(stored.repo, repo);
  assert.deepEqual(stored.result, JSON.parse(r.stdout));
  assert.ok(stored.result.findings.some((f: { disposition: string }) => f.disposition === "dropped"));
});

test("explain: stages, limits and advisory fields of a finding from the last scan, exit 0", () => {
  const cache = seededCache();
  const id = surfacedId(run(["scan", repo, "--offline", "--json"], cache).stdout);
  const r = run(["explain", id, repo], cache);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^EXAMPLE-0001 npm example-package@1\.2\.3 \(package-lock\.json\): surfaced/);
  assert.match(r.stdout, /severity: HIGH/);
  assert.match(r.stdout, /match: pass, /);
  assert.match(r.stdout, /limits:\n {2}- usage was skipped: /);

  const json = run(["explain", id, repo, "--json"], cache);
  assert.equal(json.status, 0, json.stderr);
  const e = JSON.parse(json.stdout);
  assert.equal(e.finding_id, id);
  assert.equal(e.advisory.id, "EXAMPLE-0001");
  assert.deepEqual(e.stages.map((s: { name: string }) => s.name), ["match", "usage", "exposure"]);
  assert.equal(e.limits.length, 2);
});

test("propose-fix: prints the diff and test plan, says nothing was changed, exit 0", () => {
  const cache = seededFixCache();
  const id = surfacedId(run(["scan", fixRepo, "--offline", "--json"], cache).stdout);
  const r = run(["propose-fix", id, fixRepo], cache);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^kind: dependency_bump/m);
  assert.match(r.stdout, /^-    "example-package": "\^1\.2\.0"$/m);
  assert.match(r.stdout, /^\+    "example-package": "\^1\.2\.4"$/m);
  assert.match(r.stdout, /test plan:\n {2}- /);
  assert.match(r.stdout, /Nothing was changed\. Applying a fix needs your approval \(v0\.3\)\.\n$/);

  const json = run(["propose-fix", id, fixRepo, "--json"], cache);
  assert.equal(json.status, 0, json.stderr);
  const p = JSON.parse(json.stdout);
  assert.equal(p.finding_id, id);
  assert.equal(p.kind, "dependency_bump");
  assert.equal(p.requires_approval, true);
  assert.match(json.stderr, /Nothing was changed\./);
});

test("propose-fix with no known fix: kind none and the mitigations, still exit 0", () => {
  const cache = seededCache();
  run(["scan", repo, "--offline"], cache);
  // repo-example has no package.json, so example-package cannot be bumped by a manifest edit.
  const id = "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json";
  const r = run(["propose-fix", id, repo], cache);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^kind: none/m);
  assert.match(r.stdout, /upgrade example-package to >= 1\.2\.4, then regenerate the lockfile/);
  assert.match(r.stdout, /Nothing was changed\./);
});

test("explain and propose-fix: exit 2 and 'run zdh scan first' with no saved scan or an unknown ID", () => {
  const cache = seededCache();
  for (const command of ["explain", "propose-fix"]) {
    const none = run([command, "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json", repo], cache);
    assert.equal(none.status, 2, command);
    assert.match(none.stderr, /run zdh scan first/);
  }
  run(["scan", repo, "--offline"], cache);
  for (const command of ["explain", "propose-fix"]) {
    const unknown = run([command, "EXAMPLE-9999:npm:nope@0.0.0", repo], cache);
    assert.equal(unknown.status, 2, command);
    assert.match(unknown.stderr, /EXAMPLE-9999.*run zdh scan first|run zdh scan first.*EXAMPLE-9999/);
    const missing = run([command], cache);
    assert.equal(missing.status, 2, command);
    assert.match(missing.stderr, /Usage/);
  }
});

// feed-update. --from-dir only: the download path is covered by downloadFeed's stub-fetch unit
// tests, and these tests never touch the network.

/** The files of a fixture release, with a placeholder signature, in a fresh directory. */
function releaseDir() {
  const dir = mkdtempSync(join(tmpdir(), "zdh-cli-release-"));
  made.push(dir);
  cpSync(join(fixtures, "feed-good"), dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json.sigstore.json"), "{}");
  return dir;
}
const storedFiles = (cache: string) => {
  const dir = join(cache, "feed", "verified");
  return existsSync(dir) ? readdirSync(dir).sort().map((f) => [f, readFileSync(join(dir, f), "utf8")]) : null;
};
const leftovers = (cache: string) => (existsSync(join(cache, "feed")) ? readdirSync(join(cache, "feed")).filter((f) => f.startsWith("download-")) : []);

test("feed-update --from-dir: the release is refused (no verifier in this build), exit 2, nothing stored or left behind", () => {
  const cache = seededCache();
  const r = run(["feed-update", "--from-dir", releaseDir()], cache);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stdout, /^feed: none in use$/m);
  assert.match(r.stdout, /^signature verified: no$/m);
  assert.match(r.stdout, /^failure: .*signature verification is not available in this build/m);
  assert.equal(storedFiles(cache), null);
  assert.deepEqual(leftovers(cache), []);
});

test("feed-update --from-dir --json: a stored bundle stays exactly as it was, and is not called verified", async () => {
  const cache = seededCache();
  const stub = { verify: async () => ({ ok: true, signer: "stub-signer", reason: "" }) };
  await loadFeed({ candidateDir: releaseDir(), cacheDir: cache, verifier: stub, maxAgeHours: 48, engineVersion: "0.0.0" });
  const before = storedFiles(cache);
  assert.notEqual(before, null);
  const r = run(["feed-update", "--json", "--from-dir", releaseDir()], cache);
  assert.equal(r.status, 2, r.stderr);
  const status = JSON.parse(r.stdout);
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /signature verification is not available in this build/);
  assert.deepEqual(storedFiles(cache), before);
  assert.deepEqual(leftovers(cache), []);
});

test("feed-update: --tag with --from-dir, or a directory without a release, exits 2 with a message", () => {
  const cache = seededCache();
  const both = run(["feed-update", "--tag", "v0.1.0", "--from-dir", releaseDir()], cache);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--tag and --from-dir/);
  const empty = mkdtempSync(join(tmpdir(), "zdh-cli-release-"));
  made.push(empty);
  const missing = run(["feed-update", "--from-dir", empty], cache);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /manifest\.json is missing/);
  assert.deepEqual(leftovers(cache), []);
  for (const args of [["scan", repo, "--tag", "latest"], ["feed-update", "extra"]]) assert.equal(run(args, cache).status, 2, args.join(" "));
});
