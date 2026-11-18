import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
