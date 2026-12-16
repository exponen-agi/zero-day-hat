import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { feedVerifierFromEnv, loadFeed } from "@zero-day-hat/engine";
import { feedWithEditedOverlay, signedReleases, unreviewedDraft } from "../../engine/tests/helpers/signed-release.ts";
import { createServer, maxFeedAgeFromEnv, type ServerOptions } from "../src/create-server.ts";
import { validator } from "../../engine/tests/helpers/schema.ts";

// T033: contract tests for contracts/mcp-tools.md. Every call runs against a pre-seeded OSV cache
// and an injected fetch: these tests never touch the network.

const fixtures = fileURLToPath(new URL("../../engine/tests/fixtures/", import.meta.url));
const repo = join(fixtures, "repo-example");
const fixRepo = join(fixtures, "fix-npm-direct");
const serverEntry = fileURLToPath(new URL("../src/server.ts", import.meta.url));
const advisory = JSON.parse(readFileSync(join(fixtures, "osv.EXAMPLE-0001.json"), "utf8"));
const PACKAGES = ["npm/example-package", "npm/example-transitive", "npm/example-dev-tool", "PyPI/example-package", "PyPI/example-web", "PyPI/example-linter"];
const validFinding = validator("finding.schema.json");

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tempDir = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};

/** A cache dir with a fresh OSV entry for every fixture package. EXAMPLE-0001 matches the npm one only. */
function seededCache(fetchedAt = new Date().toISOString()) {
  const dir = tempDir("zdh-mcp-");
  for (const p of PACKAGES) {
    const [ecosystem, name] = p.split("/") as [string, string];
    const file = join(dir, "osv", "packages", ecosystem, `${name}.json`);
    mkdirSync(join(file, ".."), { recursive: true });
    const data = p === "npm/example-package" || p === "PyPI/example-package" ? [advisory] : [];
    writeFileSync(file, JSON.stringify({ fetched_at: fetchedAt, data }));
  }
  return dir;
}

/** A fetch that fails the test if anything calls it. */
const noNetwork = (() => Promise.reject(new Error("unexpected network call"))) as typeof fetch;

async function connect(options: Partial<ServerOptions> = {}) {
  const server = createServer({ cwd: repo, cacheRoot: seededCache(), fetch: noNetwork, ...options });
  const client = new Client({ name: "zdh-contract-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

type Result = Awaited<ReturnType<Client["callTool"]>>;
const call = (client: Client, name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) as Promise<Result>;

/** The JSON a tool returned: structuredContent, which must equal the JSON text content. */
function output(result: Result): any {
  const text = (result.content as { type: string; text: string }[]).find((c) => c.type === "text")?.text;
  assert.ok(text, "a text content block");
  assert.deepEqual(JSON.parse(text), result.structuredContent);
  return result.structuredContent;
}

function errorCode(result: Result): string {
  assert.equal(result.isError, true, JSON.stringify(result));
  const out = output(result);
  assert.equal(typeof out.message, "string");
  return out.code;
}

/** SHA-256 of every file under a directory, keyed by relative path. */
function treeHash(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    out[relative(dir, file)] = createHash("sha256").update(readFileSync(file)).digest("hex");
  }
  return out;
}

test("lists exactly the four v0.1 tools, with the contract's input schemas", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["explain_finding", "feed_status", "propose_fix", "scan"]);
  const schema = (name: string) => tools.find((t) => t.name === name)!.inputSchema as any;

  const scan = schema("scan");
  assert.equal(scan.type, "object");
  assert.deepEqual(Object.keys(scan.properties).sort(), ["fingerprint", "include_dropped", "path"]);
  assert.equal(scan.properties.path.type, "string");
  assert.equal(scan.properties.fingerprint.type, "object");
  assert.equal(scan.properties.include_dropped.type, "boolean");
  assert.equal(scan.properties.include_dropped.default, true);
  assert.deepEqual(scan.required ?? [], []);

  for (const name of ["explain_finding", "propose_fix"]) {
    const s = schema(name);
    assert.deepEqual(Object.keys(s.properties).sort(), ["id", "path"], name);
    assert.equal(s.properties.id.type, "string");
    assert.equal(s.properties.path.type, "string");
    assert.deepEqual(s.required, ["id"]);
  }
  assert.deepEqual(Object.keys(schema("feed_status").properties ?? {}), []);
  for (const t of tools) assert.ok(t.description && t.description.length > 20, `${t.name} has a description`);
});

test("scan: contract output; every finding validates against finding.schema.json; feed null without a verified feed", async () => {
  const client = await connect();
  const out = output(await call(client, "scan", {}));
  assert.deepEqual(Object.keys(out).sort(), ["feed", "findings", "summary", "warnings"]);
  assert.equal(out.feed, null);
  assert.deepEqual(out.summary, { surfaced: 1, watch: 0, dropped: 1 });
  assert.equal(out.findings.length, 2);
  for (const f of out.findings) assert.equal(validFinding(f), true, JSON.stringify(validFinding.errors));
  assert.ok(out.warnings.some((w: string) => /no verified feed/.test(w)));
  assert.ok(out.warnings.some((w: string) => w.startsWith("services/broken/Pipfile.lock")), "a malformed lockfile is a warning, not an error");
});

test("scan: path is resolved against the server's working directory", async () => {
  const client = await connect({ cwd: fixtures });
  const out = output(await call(client, "scan", { path: "repo-example" }));
  assert.deepEqual(out.summary, { surfaced: 1, watch: 0, dropped: 1 });
});

test("scan include_dropped false: surfaced and watch only, full summary, a note that drops are kept", async () => {
  const cacheRoot = seededCache();
  const client = await connect({ cacheRoot });
  const out = output(await call(client, "scan", { include_dropped: false }));
  assert.deepEqual(out.summary, { surfaced: 1, watch: 0, dropped: 1 });
  assert.deepEqual(out.findings.map((f: { disposition: string }) => f.disposition), ["surfaced"]);
  assert.ok(out.warnings.some((w: string) => /1 dropped finding.*not listed.*saved scan/.test(w)), out.warnings.join("\n"));
  // The saved scan still holds the dropped finding, so explain_finding works on it.
  const full = output(await call(client, "scan", {}));
  const dropped = full.findings.find((f: { disposition: string }) => f.disposition === "dropped");
  output(await call(client, "scan", { include_dropped: false }));
  const e = output(await call(client, "explain_finding", { id: dropped.id }));
  assert.equal(e.disposition, "dropped");
});

test("scan saves its full result where explain_finding and propose_fix (and zdh) look for it", async () => {
  const cacheRoot = seededCache();
  const client = await connect({ cacheRoot });
  const out = output(await call(client, "scan", { include_dropped: false }));
  const files = readdirSync(join(cacheRoot, "scans"));
  assert.equal(files.length, 1);
  const stored = JSON.parse(readFileSync(join(cacheRoot, "scans", files[0]!), "utf8"));
  assert.equal(stored.repo, repo);
  assert.equal(stored.result.findings.length, 2);
  assert.deepEqual(stored.result.summary, out.summary);
});

test("scan with a fingerprint: findings from it, nothing saved, a warning that says so; path and fingerprint together is an error", async () => {
  const cacheRoot = seededCache();
  const client = await connect({ cacheRoot });
  const fingerprint = {
    schema_version: 1,
    generated_at: "2026-11-19T00:00:00Z",
    repo: { name: "elsewhere" },
    ecosystems: ["npm"],
    dependencies: [{ ecosystem: "npm", name: "example-package", version: "1.2.3", direct: true, scope: "prod", source_file: "package-lock.json" }],
  };
  const out = output(await call(client, "scan", { fingerprint }));
  assert.deepEqual(out.summary, { surfaced: 1, watch: 0, dropped: 0 }, JSON.stringify(out));
  for (const f of out.findings) assert.equal(validFinding(f), true, JSON.stringify(validFinding.errors));
  assert.ok(out.warnings.some((w: string) => /not saved/.test(w)));
  assert.throws(() => readdirSync(join(cacheRoot, "scans")), /ENOENT/);

  assert.equal(errorCode(await call(client, "scan", { fingerprint, path: "." })), "ERROR");
  assert.equal(errorCode(await call(client, "scan", { fingerprint: { schema_version: 1 } })), "ERROR");
});

test("scan: LOCKFILE_INVALID when no lockfile could be read at all", async () => {
  const broken = tempDir("zdh-mcp-broken-");
  writeFileSync(join(broken, "package-lock.json"), "{ not json");
  const client = await connect({ cwd: broken });
  assert.equal(errorCode(await call(client, "scan", {})), "LOCKFILE_INVALID");
});

test("scan: only the OSV host is contacted, and only with ecosystem and package name", async () => {
  const calls: { url: string; body: string | undefined }[] = [];
  const stub = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body as string | undefined });
    return new Response(JSON.stringify({ vulns: [] }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  // An empty cache, so every package is looked up.
  const client = await connect({ cacheRoot: tempDir("zdh-mcp-empty-"), fetch: stub });
  output(await call(client, "scan", {}));
  assert.ok(calls.length > 0);
  for (const c of calls) {
    assert.equal(new URL(c.url).host, "api.osv.dev", c.url);
    assert.deepEqual(Object.keys(JSON.parse(c.body ?? "{}").package ?? {}).sort(), ["ecosystem", "name"]);
  }
});

test("explain_finding: the contract's output fields for a finding from the last scan", async () => {
  const client = await connect();
  const id = output(await call(client, "scan", {})).findings.find((f: { disposition: string }) => f.disposition === "surfaced").id;
  const e = output(await call(client, "explain_finding", { id }));
  assert.deepEqual(Object.keys(e).sort(), ["advisory", "disposition", "exploit_status", "finding_id", "limits", "overlay", "reason", "stages", "subject"]);
  assert.equal(e.finding_id, id);
  assert.deepEqual(Object.keys(e.advisory).sort(), ["aliases", "id", "references", "severity", "source", "summary", "upstream"]);
  assert.equal(e.advisory.id, "EXAMPLE-0001");
  assert.equal(e.advisory.severity, "HIGH");
  assert.deepEqual(e.stages.map((s: { name: string }) => s.name), ["match", "usage", "exposure"]);
  assert.deepEqual(Object.keys(e.overlay).sort(), ["evidence", "feed_version", "id", "note", "provenance", "used"]);
  assert.deepEqual(Object.keys(e.exploit_status).sort(), ["reviewed", "source", "status"]);
  assert.equal(e.overlay.provenance, null);
  assert.equal(e.exploit_status.reviewed, null);
  assert.equal(e.limits.length, 2);
});

test("explain_finding and propose_fix: FINDING_NOT_FOUND with no saved scan and for an unknown ID", async () => {
  const client = await connect();
  for (const name of ["explain_finding", "propose_fix"]) {
    assert.equal(errorCode(await call(client, name, { id: "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json" })), "FINDING_NOT_FOUND", name);
  }
  output(await call(client, "scan", {}));
  for (const name of ["explain_finding", "propose_fix"]) {
    assert.equal(errorCode(await call(client, name, { id: "EXAMPLE-9999:npm:nope@0.0.0" })), "FINDING_NOT_FOUND", name);
    // Another repository's path has no saved scan.
    assert.equal(errorCode(await call(client, name, { id: "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json", path: fixRepo })), "FINDING_NOT_FOUND", name);
  }
});

test("propose_fix: a dependency bump as a dry run; the fixture tree stays byte-identical and no host is contacted", async () => {
  const before = treeHash(fixRepo);
  const client = await connect({ cwd: fixRepo });
  const id = output(await call(client, "scan", {})).findings.find((f: { disposition: string }) => f.disposition === "surfaced").id;
  const p = output(await call(client, "propose_fix", { id }));
  assert.deepEqual(Object.keys(p).sort(), ["diff", "finding_id", "kind", "mitigations", "requires_approval", "summary", "test_plan"]);
  assert.equal(p.finding_id, id);
  assert.equal(p.kind, "dependency_bump");
  assert.equal(p.requires_approval, true);
  assert.match(p.diff, /^\+ {4}"example-package": "\^1\.2\.4"$/m);
  assert.ok(p.test_plan.length > 0);
  assert.deepEqual(treeHash(fixRepo), before);
});

test("propose_fix: with a second surfaced advisory on the same package, one bump that clears both", async () => {
  const cacheRoot = seededCache();
  const second = { id: "EXAMPLE-0003", modified: "2026-11-07T00:00:00Z", affected: [{ package: { ecosystem: "npm", name: "example-package" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }, { fixed: "1.2.6" }] }] }] };
  writeFileSync(join(cacheRoot, "osv", "packages", "npm", "example-package.json"), JSON.stringify({ fetched_at: new Date().toISOString(), data: [advisory, second] }));
  const client = await connect({ cwd: fixRepo, cacheRoot });
  await call(client, "scan", {});
  const p = output(await call(client, "propose_fix", { id: "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json" }));
  assert.match(p.diff, /^\+ {4}"example-package": "\^1\.2\.6"$/m);
  assert.match(p.summary, /this also fixes EXAMPLE-0003/);
});

test("propose_fix with no known fix: kind none with mitigations, not an error; tree unchanged", async () => {
  const before = treeHash(repo);
  const client = await connect();
  output(await call(client, "scan", {}));
  const p = output(await call(client, "propose_fix", { id: "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json", path: repo }));
  assert.equal(p.kind, "none");
  assert.equal(p.diff, "");
  assert.ok(p.mitigations.length > 0);
  assert.deepEqual(treeHash(repo), before);
});

test("feed_status: contract fields; a stored feed is reported verified only when its signature checks out again", async () => {
  const fake = await signedReleases((dir) => made.push(dir));
  const verifier = () => feedVerifierFromEnv(fake.env);
  const cacheRoot = seededCache();
  const client = await connect({ cacheRoot, verifier });
  const empty = output(await call(client, "feed_status"));
  for (const key of ["version", "signature_verified", "generated_at", "age_hours", "tiers", "min_engine_version", "engine_compatible", "failure"]) {
    assert.ok(key in empty, key);
  }
  assert.equal(empty.signature_verified, false);
  assert.match(empty.failure, /no feed/);

  // Store a release signed by the fake Sigstore, as zdh feed-update does.
  await loadFeed({ candidateDir: await fake.release(), cacheDir: cacheRoot, verifier: verifier(), maxAgeHours: 48, engineVersion: "0.0.0" });
  const stored = output(await call(client, "feed_status"));
  assert.equal(stored.signature_verified, true);
  assert.equal(stored.version, "0.0.0");
  assert.match(stored.signer, /example\/feed/);
  assert.equal(output(await call(client, "scan", {})).feed.signature_verified, true);

  // The same cache under the default policy and the real pinned Sigstore root: not trusted, so not used.
  const strict = await connect({ cacheRoot });
  const refused = output(await call(strict, "feed_status"));
  assert.equal(refused.signature_verified, false);
  assert.equal(refused.version, null);
  assert.match(refused.failure, /stored feed bundle refused/);
  assert.equal(output(await call(strict, "scan", {})).feed, null);
});

test("feed_status: a stored bundle edited in the cache is not used", async () => {
  const fake = await signedReleases((dir) => made.push(dir));
  const verifier = () => feedVerifierFromEnv(fake.env);
  const cacheRoot = seededCache();
  await loadFeed({ candidateDir: await fake.release(), cacheDir: cacheRoot, verifier: verifier(), maxAgeHours: 48, engineVersion: "0.0.0" });
  const manifest = join(cacheRoot, "feed", "verified", "manifest.json");
  writeFileSync(manifest, readFileSync(manifest, "utf8").replace("0.0.0", "9.9.9"));
  const status = output(await call(await connect({ cacheRoot, verifier }), "feed_status"));
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /signature check failed/);
});

test("feed_status: a bad ZDH_FEED_* setting means no feed is verified", async () => {
  const cacheRoot = seededCache();
  mkdirSync(join(cacheRoot, "feed", "verified"), { recursive: true });
  const status = output(await call(await connect({ cacheRoot, verifier: () => feedVerifierFromEnv({ ZDH_FEED_IDENTITY: "unanchored" }) }), "feed_status"));
  assert.equal(status.signature_verified, false);
  assert.match(status.failure, /not configured/);
});

test("stdio: the zdh-mcp entry point serves the tools over stdin and stdout", async () => {
  const cacheRoot = seededCache();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    cwd: repo,
    env: { PATH: process.env.PATH ?? "", ZDH_CACHE_DIR: cacheRoot },
    stderr: "pipe",
  });
  const client = new Client({ name: "zdh-stdio-test", version: "0.0.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 4);
    const out = output(await call(client, "scan", {}));
    assert.deepEqual(out.summary, { surfaced: 1, watch: 0, dropped: 1 });
  } finally {
    await client.close();
  }
});

// T035 defect 3: explain_finding marks an overlay no person reviewed.
for (const [name, edit, reviewed, drafted_by] of [
  ["a reviewed overlay", (y: string) => y, true, "human"],
  ["an unreviewed LLM draft", unreviewedDraft, false, "llm"],
] as const) {
  test(`explain_finding: ${name} carries its provenance and a reviewed flag on the exploit status`, async () => {
    const fake = await signedReleases((dir) => made.push(dir));
    const verifier = () => feedVerifierFromEnv(fake.env);
    const cacheRoot = seededCache();
    const release = await fake.release(feedWithEditedOverlay((d) => made.push(d), edit));
    await loadFeed({ candidateDir: release, cacheDir: cacheRoot, verifier: verifier(), maxAgeHours: 48, engineVersion: "0.0.0" });
    const client = await connect({ cacheRoot, verifier });
    const scanned = output(await call(client, "scan", {}));
    const found = scanned.findings.find((f: { disposition: string }) => f.disposition === "surfaced");
    const e = output(await call(client, "explain_finding", { id: found.id }));
    assert.equal(e.overlay.used, true);
    assert.equal(e.overlay.provenance.reviewed, reviewed);
    assert.equal(e.overlay.provenance.drafted_by, drafted_by);
    assert.equal(e.exploit_status.reviewed, reviewed);
    assert.equal(/unreviewed/i.test(e.exploit_status.source), !reviewed);
    // Marking the overlay changes nothing about which findings are surfaced or dropped.
    assert.deepEqual(scanned.summary, { surfaced: 1, watch: 0, dropped: 1 });
  });
}

// T035 defect 4: the maximum feed age is set when the server starts, like the ZDH_FEED_* variables.

test("maxFeedAgeFromEnv: default 48, ZDH_FEED_MAX_AGE_HOURS sets it, anything else is refused", () => {
  assert.equal(maxFeedAgeFromEnv({}), 48);
  assert.equal(maxFeedAgeFromEnv({ ZDH_FEED_MAX_AGE_HOURS: "" }), 48);
  assert.equal(maxFeedAgeFromEnv({ ZDH_FEED_MAX_AGE_HOURS: "0.5" }), 0.5);
  assert.equal(maxFeedAgeFromEnv({ ZDH_FEED_MAX_AGE_HOURS: "0" }), 0);
  for (const bad of ["abc", "-1", "NaN", "Infinity", "12h"]) assert.throws(() => maxFeedAgeFromEnv({ ZDH_FEED_MAX_AGE_HOURS: bad }), /ZDH_FEED_MAX_AGE_HOURS/, bad);
});

test("feed_status reports the effective maximum age, with and without a feed, and a stale feed warns against it", async () => {
  const fake = await signedReleases((dir) => made.push(dir));
  const verifier = () => feedVerifierFromEnv(fake.env);
  const cacheRoot = seededCache();
  assert.equal(output(await call(await connect({ cacheRoot, verifier }), "feed_status")).max_age_hours, 48);
  assert.equal(output(await call(await connect({ cacheRoot, verifier, maxFeedAgeHours: 6 }), "feed_status")).max_age_hours, 6);
  await loadFeed({ candidateDir: await fake.release(), cacheDir: cacheRoot, verifier: verifier(), maxAgeHours: 48, engineVersion: "0.0.0" });
  // The fixture feed was generated on 2026-11-07, so it is far older than 48 hours.
  const strict = output(await call(await connect({ cacheRoot, verifier, maxFeedAgeHours: 1e9 }), "feed_status"));
  assert.equal(strict.max_age_hours, 1e9);
  assert.deepEqual(strict.warnings, []);
  const stale = output(await call(await connect({ cacheRoot, verifier, maxFeedAgeHours: 48 }), "feed_status"));
  assert.equal(stale.max_age_hours, 48);
  assert.ok(stale.warnings.some((w: string) => /older than the configured maximum of 48 hours/.test(w)), stale.warnings.join("\n"));
});

test("zdh-mcp: ZDH_FEED_MAX_AGE_HOURS reaches feed_status over stdio; a bad value stops the server with a message", async () => {
  const cacheRoot = seededCache();
  const env = { ...(process.env as Record<string, string>), ZDH_CACHE_DIR: cacheRoot };
  const client = new Client({ name: "zdh-env-test", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverEntry], cwd: repo, env: { ...env, ZDH_FEED_MAX_AGE_HOURS: "7" } }));
  try {
    assert.equal(output(await call(client, "feed_status")).max_age_hours, 7);
  } finally {
    await client.close();
  }
  const bad = spawnSync(process.execPath, [serverEntry], { cwd: repo, env: { ...env, ZDH_FEED_MAX_AGE_HOURS: "soon" }, encoding: "utf8", input: "" });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /ZDH_FEED_MAX_AGE_HOURS/);
});
