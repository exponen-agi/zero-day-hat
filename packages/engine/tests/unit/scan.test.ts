import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FeedStatus } from "../../src/feed/load.ts";
import type { Fingerprint } from "../../src/fingerprint/index.ts";
import { scan } from "../../src/scan.ts";
import type { Dependency, OsvRecord, Overlay } from "../../src/types.ts";

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const advisory = read("../fixtures/osv.EXAMPLE-0001.json") as OsvRecord;
const example = read("../../../../schemas/examples/overlay.example.json") as Overlay;
const repo = fileURLToPath(new URL("../fixtures/repo-example", import.meta.url));
const now = new Date("2026-11-16T00:00:00Z");

/** A stub OSV client: EXAMPLE-0001 for the named packages, nothing for the rest. Records every query. */
function stubOsv(withAdvisory = ["example-package"], fetched_at = "2026-11-16T00:00:00Z", stale = false) {
  const asked: string[] = [];
  return {
    asked,
    queryPackage: async (ecosystem: string, name: string) => {
      asked.push(`${ecosystem}:${name}`);
      return { vulns: withAdvisory.includes(name) ? [advisory] : [], fetched_at, stale };
    },
  };
}

const verifiedFeed = (patch: Partial<FeedStatus> = {}): FeedStatus => ({
  version: "0.0.0",
  signature_verified: true,
  signer: "stub-signer",
  generated_at: "2026-11-15T00:00:00Z",
  age_hours: 24,
  tiers: { hot: 1, warm: 0, cold: 0 },
  min_engine_version: "0.0.0",
  engine_compatible: true,
  failure: null,
  warnings: [],
  ...patch,
});

const fingerprintOf = (dependencies: Dependency[]): Fingerprint => ({
  schema_version: 1,
  generated_at: now.toISOString(),
  repo: { name: "example" },
  ecosystems: [...new Set(dependencies.map((d) => d.ecosystem))].sort(),
  dependencies,
});
const dep = (ecosystem: string, name: string, version: string, source_file = "lock"): Dependency => ({
  ecosystem, name, version, direct: false, scope: "prod", source_file,
});

test("no verified feed: match only, feed is null, and a warning says so (not an error)", async () => {
  const osv = stubOsv();
  const r = await scan({ path: repo, osv, now, overlays: [example] });
  assert.equal(r.feed, null);
  assert.ok(r.warnings.some((w) => /no verified feed/.test(w)), r.warnings.join("\n"));
  const npm = r.findings.find((f) => f.subject.ecosystem === "npm" && f.subject.name === "example-package")!;
  assert.equal(npm.disposition, "surfaced");
  assert.equal(npm.overlay.used, false);
  assert.equal(npm.stages.usage.status, "skipped");
  assert.equal(npm.id, "EXAMPLE-0001:npm:example-package@1.2.3:package-lock.json");
});

test("fingerprint problems become warnings that name the file, and the scan goes on", async () => {
  const r = await scan({ path: repo, osv: stubOsv(), now });
  assert.ok(r.warnings.some((w) => w.startsWith("services/broken/Pipfile.lock: ") && /not valid JSON/.test(w)), r.warnings.join("\n"));
  assert.ok(r.warnings.some((w) => w.startsWith("services/nolock/Pipfile: ")));
  assert.ok(r.warnings.some((w) => w.startsWith("requirements.txt: ") && /example-range/.test(w)));
  assert.ok(r.findings.length > 0);
});

test("summary counts every disposition, and dropped findings are kept", async () => {
  const r = await scan({ path: repo, osv: stubOsv(), now });
  // npm example-package 1.2.3 is affected. The PyPI example-package is not the advisory's PyPI package.
  assert.deepEqual(r.summary, { surfaced: 1, watch: 0, dropped: 1 });
  const dropped = r.findings.find((f) => f.disposition === "dropped")!;
  assert.equal(dropped.subject.ecosystem, "PyPI");
  assert.match(dropped.reason, /^dropped at match: /);
});

test("PyPI spellings that PEP 503 treats as one package are one OSV query, and each keeps its own name", async () => {
  const osv = stubOsv(["example-py-package"]);
  const r = await scan({
    fingerprint: fingerprintOf([dep("PyPI", "Example_Py.Package", "1.5"), dep("PyPI", "example-py-package", "1.10", "b/lock")]),
    osv,
    now,
  });
  assert.deepEqual(osv.asked, ["PyPI:example-py-package"]);
  assert.deepEqual(
    r.findings.map((f) => [f.subject.name, f.disposition]).sort(),
    [["Example_Py.Package", "surfaced"], ["example-py-package", "dropped"]],
  );
});

test("the same package version in two lockfiles gives two findings", async () => {
  const r = await scan({ fingerprint: fingerprintOf([dep("npm", "example-package", "1.2.3", "a/package-lock.json"), dep("npm", "example-package", "1.2.3", "b/package-lock.json")]), osv: stubOsv(), now });
  assert.equal(r.findings.length, 2);
  assert.notEqual(r.findings[0]!.id, r.findings[1]!.id);
});

test("verified feed: overlays are joined, the feed is reported, and its warnings are passed on", async () => {
  const overlay: Overlay = { ...example, id: "EXAMPLE-0001", packages: [{ ecosystem: "npm", name: "example-package" }], affected_symbols: [{ package: "example-package", symbol: "parseRequest", kind: "function" }] };
  const feed = verifiedFeed({ warnings: ["feed 0.0.0 is 72 hours old, older than the configured maximum of 48 hours"] });
  const r = await scan({ path: repo, osv: stubOsv(), now, feed, overlays: [overlay] });
  assert.deepEqual(r.feed, { version: "0.0.0", signature_verified: true, age_hours: 24 });
  assert.ok(r.warnings.includes(feed.warnings[0]!));
  const f = r.findings.find((x) => x.subject.ecosystem === "npm" && x.subject.name === "example-package")!;
  assert.deepEqual(f.overlay, { used: true, feed_version: "0.0.0" });
  assert.notEqual(f.stages.usage.status, "skipped");
  assert.equal(f.stages.exposure.status, "unknown");
  // repo-example has lockfiles and no code: with nothing to import from, usage cannot drop.
  assert.equal(f.stages.usage.status, "unknown");
  assert.match(f.stages.usage.reason, /no npm source files were found/);
  assert.equal(f.disposition, "surfaced");
});

test("refused overlays become warnings and are not joined", async () => {
  const bad: Overlay = { ...example, evidence: [] as never };
  const r = await scan({ fingerprint: fingerprintOf([dep("npm", "example-package", "1.2.3")]), osv: stubOsv(), now, feed: verifiedFeed(), overlays: [bad] });
  assert.ok(r.warnings.some((w) => /EXAMPLE-0001/.test(w) && /evidence/.test(w)), r.warnings.join("\n"));
  assert.equal(r.findings[0]!.overlay.used, false);
});

test("a feed that is not verified is not used, and its failure is in the warning", async () => {
  const feed = verifiedFeed({ signature_verified: false, version: null, failure: "feed bundle refused: stub says no" });
  const r = await scan({ fingerprint: fingerprintOf([dep("npm", "example-package", "1.2.3")]), osv: stubOsv(), now, feed, overlays: [example] });
  assert.equal(r.feed, null);
  assert.ok(r.warnings.some((w) => /no verified feed/.test(w) && /stub says no/.test(w)), r.warnings.join("\n"));
  assert.equal(r.findings[0]!.overlay.used, false);
});

test("a stale OSV cache entry adds a warning naming the package and its fetched_at", async () => {
  const r = await scan({ fingerprint: fingerprintOf([dep("npm", "example-package", "1.2.3")]), osv: stubOsv(undefined, "2026-11-01T00:00:00Z", true), now });
  assert.ok(r.warnings.some((w) => /npm package example-package/.test(w) && /2026-11-01T00:00:00Z/.test(w)), r.warnings.join("\n"));
});

test("no supported ecosystem: empty findings and a warning, not a clean result", async () => {
  const r = await scan({ fingerprint: fingerprintOf([]), osv: stubOsv(), now });
  assert.deepEqual([r.findings, r.summary], [[], { surfaced: 0, watch: 0, dropped: 0 }]);
  assert.ok(r.warnings.some((w) => /no supported/i.test(w)), r.warnings.join("\n"));
});

test("dependencies in an ecosystem without version rules are reported, not silently skipped", async () => {
  const osv = stubOsv();
  const r = await scan({ fingerprint: fingerprintOf([dep("Maven", "org.example:example-artifact", "1.0.0")]), osv, now });
  assert.deepEqual(osv.asked, []);
  assert.ok(r.warnings.some((w) => /Maven/.test(w) && /not checked/.test(w)), r.warnings.join("\n"));
});

test("path and fingerprint together are refused", async () => {
  await assert.rejects(scan({ path: repo, fingerprint: fingerprintOf([]), osv: stubOsv() }), /path or fingerprint/);
});

test("usage drops a direct dependency that nothing requires or imports, with a reviewed overlay", async () => {
  const sole = fileURLToPath(new URL("../fixtures/deps-sole-direct", import.meta.url));
  const overlay: Overlay = { ...example, id: "EXAMPLE-0001", packages: [{ ecosystem: "npm", name: "example-package" }], affected_symbols: [{ package: "example-package", symbol: "parseRequest", kind: "function" }] };
  const r = await scan({ path: sole, osv: stubOsv(), now, feed: verifiedFeed(), overlays: [overlay] });
  const f = r.findings.find((x) => x.subject.name === "example-package")!;
  assert.equal(f.stages.match.status, "pass");
  assert.equal(f.stages.usage.status, "drop", f.stages.usage.reason);
  assert.equal(f.disposition, "dropped");
  assert.match(f.reason, /^dropped at usage: .*no other installed package requires/);
  assert.equal(r.summary.dropped, 1);

  // The same scan with an overlay no person has reviewed cannot hide the finding.
  const unreviewed: Overlay = { ...overlay, provenance: { drafted_by: "llm", reviewed_by: [], reviewed_on: null } };
  const u = (await scan({ path: sole, osv: stubOsv(), now, feed: verifiedFeed(), overlays: [unreviewed] })).findings.find((x) => x.subject.name === "example-package")!;
  assert.equal(u.stages.usage.status, "unknown");
  assert.match(u.stages.usage.reason, /unreviewed/);
  assert.equal(u.disposition, "surfaced");
});

test("usage does not drop a direct dependency that another installed package requires", async () => {
  const lock = readFileSync(new URL("../fixtures/deps-sole-direct/package-lock.json", import.meta.url), "utf8");
  const shared = lock.replace('"example-leaf": "^1.0.0"', '"example-leaf": "^1.0.0", "example-package": "^1.2.0"');
  const dir = mkdtempSync(join(tmpdir(), "zdh-deps-"));
  try {
    cpSync(fileURLToPath(new URL("../fixtures/deps-sole-direct", import.meta.url)), dir, { recursive: true });
    writeFileSync(join(dir, "package-lock.json"), shared);
    const overlay: Overlay = { ...example, id: "EXAMPLE-0001", packages: [{ ecosystem: "npm", name: "example-package" }], affected_symbols: [{ package: "example-package", symbol: "parseRequest", kind: "function" }] };
    const f = (await scan({ path: dir, osv: stubOsv(), now, feed: verifiedFeed(), overlays: [overlay] })).findings.find((x) => x.subject.name === "example-package")!;
    assert.equal(f.stages.usage.status, "unknown");
    assert.equal(f.disposition, "surfaced");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("usage does not drop a sole direct npm dependency in a repository with no JavaScript or TypeScript files", async () => {
  // nosrc-npm-tooling: a Go program that uses npm for build tooling only. Not importing the
  // package proves nothing when there is no npm code to import it from.
  const nosrc = fileURLToPath(new URL("../fixtures/nosrc-npm-tooling", import.meta.url));
  const overlay: Overlay = { ...example, id: "EXAMPLE-0001", packages: [{ ecosystem: "npm", name: "example-package" }], affected_symbols: [{ package: "example-package", symbol: "parseRequest", kind: "function" }] };
  const r = await scan({ path: nosrc, osv: stubOsv(), now, feed: verifiedFeed(), overlays: [overlay] });
  const f = r.findings.find((x) => x.subject.name === "example-package")!;
  assert.equal(f.overlay.used, true);
  assert.equal(f.stages.match.status, "pass");
  assert.equal(f.stages.usage.status, "unknown", f.stages.usage.reason);
  assert.match(f.stages.usage.reason, /no npm source files were found/);
  assert.equal(f.disposition, "surfaced");
  assert.equal(r.summary.dropped, 0);
});

test("OSV records that describe one vulnerability under two IDs give one finding per installed copy, and a warning", async () => {
  // Shapes as OSV returns them for PyPI: a GHSA record and its PYSEC twin, with the version range on both.
  const range = [{ type: "ECOSYSTEM", events: [{ introduced: "0" }, { fixed: "2.20.0" }] }];
  const affected = [{ package: { ecosystem: "PyPI", name: "requests" }, ranges: range }];
  const ghsa = { id: "GHSA-x84v-xcm2-53pg", aliases: ["CVE-2018-18074", "PYSEC-2018-28"], modified: "2026-01-01T00:00:00Z", affected } as unknown as OsvRecord;
  const pysec = { id: "PYSEC-2018-28", aliases: ["CVE-2018-18074", "GHSA-x84v-xcm2-53pg"], modified: "2026-01-01T00:00:00Z", affected } as unknown as OsvRecord;
  const osv = { queryPackage: async () => ({ vulns: [pysec, ghsa], fetched_at: now.toISOString(), stale: false }) };
  const r = await scan({ fingerprint: fingerprintOf([dep("PyPI", "requests", "2.19.0")]), osv, now });
  assert.deepEqual(r.findings.map((f) => f.advisory.id), ["GHSA-x84v-xcm2-53pg"]);
  assert.deepEqual(r.summary, { surfaced: 1, watch: 0, dropped: 0 });
  assert.ok(r.warnings.some((w) => /PYSEC-2018-28 and GHSA-x84v-xcm2-53pg describe the same vulnerability/.test(w)), r.warnings.join("\n"));
});
