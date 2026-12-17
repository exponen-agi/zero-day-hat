import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { feedWithEditedOverlay, signedReleases, unreviewedDraft } from "../../engine/tests/helpers/signed-release.ts";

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

const run = (args: string[], cache: string, env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", env: { ...process.env, ZDH_CACHE_DIR: cache, ...env } });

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

test("scan: exit 2 when nothing was checked, because no dependency of a supported ecosystem was read", () => {
  const folder = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "zdh-cli-repo-"));
    made.push(dir);
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return dir;
  };
  const cases = {
    "no lockfile": folder({ "README.md": "hello\n" }),
    "only yarn.lock": folder({ "package.json": '{"name":"a"}\n', "yarn.lock": "" }),
    "only an unreadable lockfile": folder({ "package-lock.json": "not json" }),
  };
  for (const [label, dir] of Object.entries(cases)) {
    for (const json of [false, true]) {
      const r = run(["scan", dir, "--offline", ...(json ? ["--json"] : [])], seededCache());
      assert.equal(r.status, 2, `${label}: ${r.stderr}`);
      assert.match(r.stderr, /nothing was checked: no dependency of a supported ecosystem \(npm, PyPI\) was read/, label);
      // The normal output is still printed, so the warnings say why.
      if (json) assert.equal(JSON.parse(r.stdout).summary.surfaced, 0, label);
      else assert.match(r.stdout, /0 surfaced, 0 watch, 0 dropped/, label);
    }
  }
});

test("scan: a partial scan keeps exit 0 or 1, even when some lockfiles are not covered", () => {
  // repo-example has a broken Pipfile.lock and a Pipfile without a lockfile next to readable ones.
  assert.equal(run(["scan", repo, "--offline"], seededCache([])).status, 0);
  assert.equal(run(["scan", repo, "--offline"], seededCache()).status, 1);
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

// Feed signatures. Releases are signed by a fake Sigstore (see engine/tests/helpers), and the
// ZDH_FEED_* variables point the CLI at it. The default configuration trusts only the real pinned
// Sigstore root, which these releases are not signed under.

const fake = await signedReleases((dir) => made.push(dir));
const statusOf = (r: ReturnType<typeof run>) => JSON.parse(r.stdout);

test("--feed-dir: a release with a placeholder signature is refused, and nothing is stored", async () => {
  const cache = seededCache();
  const candidate = await fake.release("feed-good", { placeholder: true });
  const out = JSON.parse(run(["scan", repo, "--offline", "--json", "--feed-dir", candidate], cache, fake.env).stdout);
  assert.equal(out.feed, null);
  assert.ok(out.warnings.some((w: string) => /no verified feed/.test(w)), out.warnings.join("\n"));
  assert.equal(existsSync(join(cache, "feed", "verified")), false);
  const status = statusOf(run(["feed-status", "--json", "--feed-dir", candidate], cache, fake.env));
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /signature check failed/);
});

test("--feed-dir: a release with no signature file is refused as unsigned", async () => {
  const cache = seededCache();
  const candidate = await fake.release();
  rmSync(join(candidate, "manifest.json.sigstore.json"));
  const status = statusOf(run(["feed-status", "--json", "--feed-dir", candidate], cache, fake.env));
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /unsigned/);
});

test("--feed-dir: a release signed by the configured identity is verified, used and stored", async () => {
  const cache = seededCache();
  const candidate = await fake.release();
  const out = JSON.parse(run(["scan", repo, "--offline", "--json", "--feed-dir", candidate], cache, fake.env).stdout);
  assert.equal(out.feed.version, "0.0.0");
  assert.equal(out.feed.signature_verified, true);
  assert.equal(existsSync(join(cache, "feed", "verified")), true);
});

test("feed-status: a stored feed is verified again on every call, and is not used when the configuration no longer trusts it", async () => {
  const cache = seededCache();
  assert.equal(run(["feed-update", "--from-dir", await fake.release()], cache, fake.env).status, 0);
  const trusted = statusOf(run(["feed-status", "--json"], cache, fake.env));
  assert.equal(trusted.signature_verified, true);
  assert.equal(trusted.version, "0.0.0");
  assert.match(trusted.signer, /example\/feed/);
  // Default policy, real pinned Sigstore root: the fake release is not trusted, so it is not used.
  const r = run(["feed-status", "--json"], cache);
  assert.equal(r.status, 0, r.stderr);
  const untrusted = statusOf(r);
  assert.equal(untrusted.signature_verified, false);
  assert.match(untrusted.failure, /stored feed bundle refused/);
  assert.doesNotMatch(run(["feed-status"], cache).stdout, /signature verified: yes/i);
  assert.equal(JSON.parse(run(["scan", repo, "--offline", "--json"], cache).stdout).feed, null);
});

test("a wrong identity or issuer in the configuration refuses the release", async () => {
  const cache = seededCache();
  const candidate = await fake.release("feed-good", { signedBy: "https://github.com/attacker/feed/.github/workflows/release.yml@refs/tags/v0.0.0" });
  const wrongIdentity = statusOf(run(["feed-status", "--json", "--feed-dir", candidate], cache, fake.env));
  assert.equal(wrongIdentity.signature_verified, false);
  assert.match(wrongIdentity.failure, /certificate identity/);
  const wrongIssuer = statusOf(run(["feed-status", "--json", "--feed-dir", await fake.release()], cache, { ...fake.env, ZDH_FEED_ISSUER: "https://accounts.google.com" }));
  assert.equal(wrongIssuer.signature_verified, false);
  assert.match(wrongIssuer.failure, /issuer/);
});

test("a bad ZDH_FEED_* setting means no feed is verified, never a fallback to accepting one", async () => {
  const cache = seededCache();
  const candidate = await fake.release();
  for (const env of [{ ZDH_FEED_IDENTITY: "example" }, { ZDH_FEED_TRUSTED_ROOT: join(cache, "missing.json") }]) {
    const r = run(["feed-status", "--json", "--feed-dir", candidate], cache, { ...fake.env, ...env });
    assert.equal(r.status, 0, r.stderr);
    const status = statusOf(r);
    assert.equal(status.signature_verified, false);
    assert.match(status.failure, /not configured/);
  }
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

test("propose-fix: with a second surfaced advisory on the same package, one bump that clears both", () => {
  const cache = seededFixCache();
  // A second fake advisory on example-package 1.2.3, fixed only in 1.2.6.
  const second = { id: "EXAMPLE-0003", modified: "2026-11-07T00:00:00Z", affected: [{ package: { ecosystem: "npm", name: "example-package" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "1.2.6" }] }] }] };
  writeFileSync(join(cache, "osv", "packages", "npm", "example-package.json"), JSON.stringify({ fetched_at: new Date().toISOString(), data: [advisory, second] }));
  run(["scan", fixRepo, "--offline"], cache);
  const r = run(["propose-fix", "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json", fixRepo], cache);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\+    "example-package": "\^1\.2\.6"$/m);
  assert.match(r.stdout, /this also fixes EXAMPLE-0003/);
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

const releaseDir = (options?: Parameters<typeof fake.release>[1]) => fake.release("feed-good", options);
const storedFiles = (cache: string) => {
  const dir = join(cache, "feed", "verified");
  return existsSync(dir) ? readdirSync(dir).sort().map((f) => [f, readFileSync(join(dir, f), "utf8")]) : null;
};
const leftovers = (cache: string) => (existsSync(join(cache, "feed")) ? readdirSync(join(cache, "feed")).filter((f) => f.startsWith("download-")) : []);

test("feed-update --from-dir: a release with a placeholder signature is refused, exit 2, nothing stored or left behind", async () => {
  const cache = seededCache();
  const r = run(["feed-update", "--from-dir", await releaseDir({ placeholder: true })], cache, fake.env);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stdout, /^feed: none in use$/m);
  assert.match(r.stdout, /^signature verified: no$/m);
  assert.match(r.stdout, /^failure: .*signature check failed/m);
  assert.equal(storedFiles(cache), null);
  assert.deepEqual(leftovers(cache), []);
});

test("feed-update --from-dir: a properly signed release is verified and stored with its signature, exit 0", async () => {
  const cache = seededCache();
  const r = run(["feed-update", "--from-dir", await releaseDir()], cache, fake.env);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^signature verified: yes$/m);
  assert.deepEqual(storedFiles(cache)?.map(([name]) => name), ["bundle.tar.gz", "manifest.json", "manifest.json.sigstore.json", "verified.json"]);
  assert.deepEqual(leftovers(cache), []);
});

test("feed-update --from-dir --json: a release signed by another identity is refused and the stored bundle stays exactly as it was", async () => {
  const cache = seededCache();
  assert.equal(run(["feed-update", "--from-dir", await releaseDir()], cache, fake.env).status, 0);
  const before = storedFiles(cache);
  const attacker = await releaseDir({ signedBy: "https://github.com/attacker/feed/.github/workflows/release.yml@refs/tags/v0.0.0" });
  const r = run(["feed-update", "--json", "--from-dir", attacker], cache, fake.env);
  assert.equal(r.status, 2, r.stderr);
  const status = statusOf(r);
  // The last good feed stays in use, and the refusal is reported beside it.
  assert.equal(status.signature_verified, true);
  assert.equal(status.version, "0.0.0");
  assert.match(status.failure, /feed bundle refused: .*certificate identity/);
  assert.deepEqual(storedFiles(cache), before);
  assert.deepEqual(leftovers(cache), []);
});

test("feed-update: --tag with --from-dir, or a directory without a release, exits 2 with a message", async () => {
  const cache = seededCache();
  const both = run(["feed-update", "--tag", "v0.1.0", "--from-dir", await releaseDir()], cache);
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

// T035 defect 3: zdh explain says when the overlay behind a claim is an unreviewed draft.

async function explainText(edit: (yaml: string) => string) {
  const cache = seededCache();
  const release = await fake.release(feedWithEditedOverlay((d) => made.push(d), edit));
  assert.equal(run(["feed-update", "--from-dir", release, "--max-feed-age-hours", "1000000"], cache, fake.env).status, 0);
  const scanned = run(["scan", repo, "--offline", "--json", "--max-feed-age-hours", "1000000"], cache, fake.env);
  const id = surfacedId(scanned.stdout);
  return {
    text: run(["explain", id, repo, "--max-feed-age-hours", "1000000"], cache, fake.env),
    json: JSON.parse(run(["explain", id, repo, "--json", "--max-feed-age-hours", "1000000"], cache, fake.env).stdout),
  };
}

test("explain: an unreviewed LLM draft gets a one-line warning and the provenance in the JSON", async () => {
  const { text, json } = await explainText(unreviewedDraft);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^warning: overlay EXAMPLE-0001 is an unreviewed llm draft/m);
  assert.match(text.stdout, /^exploit status: .*unreviewed llm draft/mi);
  assert.deepEqual(json.overlay.provenance, { drafted_by: "llm", reviewed: false, reviewed_by: [], reviewed_on: null });
  assert.equal(json.exploit_status.reviewed, false);
});

test("explain: a reviewed overlay has no warning and says so", async () => {
  const { text, json } = await explainText((y) => y);
  assert.equal(text.status, 0, text.stderr);
  assert.doesNotMatch(text.stdout, /unreviewed/i);
  assert.match(text.stdout, /^overlay review: reviewed by example-reviewer on 2026-11-07, drafted by human$/m);
  assert.equal(json.overlay.provenance.reviewed, true);
});
