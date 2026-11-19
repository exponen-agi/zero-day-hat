import { test, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { explainFinding } from "../../src/explain.ts";
import { makeFinding } from "../../src/findings.ts";
import type { OsvRecord, Overlay, Stage } from "../../src/types.ts";

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const advisory = read("../fixtures/osv.EXAMPLE-0001.json") as OsvRecord;
const overlay = read("../../../../schemas/examples/overlay.example.json") as Overlay;
const now = new Date("2026-11-19T00:00:00Z");
const subject = { ecosystem: "npm", name: "example-package", version: "1.2.3", location: "package-lock.json" };
const pass: Stage = { status: "pass", reason: "1.2.3 is inside the affected range" };

// The upstream text fields explain may show, as OSV would send them. Fake.
const withText = { ...advisory, summary: "Example summary of a fake advisory", references: [{ type: "WEB", url: "https://example.com/advisories/EXAMPLE-0001" }] };

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** An OSV cache dir as the client writes it, with the package query for example-package. */
function osvCache(vulns: unknown[] = [withText]) {
  const dir = mkdtempSync(join(tmpdir(), "zdh-explain-"));
  made.push(dir);
  const file = join(dir, "packages", "npm", "example-package.json");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify({ fetched_at: "2026-11-18T00:00:00.000Z", data: vulns }));
  return dir;
}

// explain never touches the network: any fetch fails the test.
const realFetch = globalThis.fetch;
let fetched: string[] = [];
beforeEach(() => {
  fetched = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    fetched.push(String(input));
    throw new Error("explain must not call the network");
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  assert.deepEqual(fetched, []);
});

test("match-only finding: advisory fields, upstream summary and references from the OSV cache, stages, and limits for the skipped stages", async () => {
  const finding = makeFinding(advisory, subject, pass, now);
  const e = await explainFinding(finding, { osvCacheDir: osvCache() });
  assert.equal(e.finding_id, finding.id);
  assert.equal(e.disposition, "surfaced");
  assert.equal(e.reason, finding.reason);
  assert.deepEqual(e.subject, subject);
  assert.equal(e.advisory.id, "EXAMPLE-0001");
  assert.deepEqual(e.advisory.aliases, ["EXAMPLE-ALIAS-0001"]);
  assert.equal(e.advisory.severity, "HIGH");
  assert.equal(e.advisory.source, "OSV");
  assert.equal(e.advisory.summary, "Example summary of a fake advisory");
  assert.deepEqual(e.advisory.references, [{ type: "WEB", url: "https://example.com/advisories/EXAMPLE-0001" }]);
  assert.match(e.advisory.upstream, /local OSV cache.*2026-11-18/);
  assert.deepEqual(e.stages.map((s) => [s.name, s.status]), [["match", "pass"], ["usage", "skipped"], ["exposure", "skipped"]]);
  assert.equal(e.stages[0]!.reason, pass.reason);
  assert.equal(e.overlay.used, false);
  assert.deepEqual(e.overlay.evidence, []);
  assert.equal(e.exploit_status.status, "unknown");
  assert.match(e.exploit_status.source, /no overlay/);
  assert.equal(e.limits.length, 2);
  assert.match(e.limits[0]!, /^usage was skipped: no overlay for this advisory/);
  assert.match(e.limits[1]!, /^exposure was skipped: no overlay for this advisory/);
});

test("the advisory record is also read from the cached single-advisory lookup", async () => {
  const dir = osvCache([]);
  const file = join(dir, "vulns", "EXAMPLE-0001.json");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify({ fetched_at: "2026-11-17T00:00:00.000Z", data: withText }));
  const e = await explainFinding(makeFinding(advisory, subject, pass, now), { osvCacheDir: dir });
  assert.equal(e.advisory.summary, "Example summary of a fake advisory");
  assert.match(e.advisory.upstream, /2026-11-17/);
});

test("nothing in the OSV cache: no summary, no references, and it says so instead of fetching", async () => {
  const empty = mkdtempSync(join(tmpdir(), "zdh-explain-"));
  made.push(empty);
  for (const context of [{ osvCacheDir: empty }, {}]) {
    const e = await explainFinding(makeFinding(advisory, subject, pass, now), context);
    assert.equal(e.advisory.summary, null);
    assert.deepEqual(e.advisory.references, []);
    assert.match(e.advisory.upstream, /not in the local OSV cache/);
    assert.equal(e.advisory.id, "EXAMPLE-0001");
  }
});

test("unknown stages are limits too, with their reason", async () => {
  const unknown: Stage = { status: "unknown", reason: "could not compare npm version 1.2.3" };
  const e = await explainFinding(makeFinding(advisory, subject, unknown, now), {});
  assert.match(e.limits[0]!, /^match was unknown: could not compare npm version 1\.2\.3/);
});

const joined = (exposure: Stage) => ({
  used: true,
  reviewed: true,
  overlay_id: "EXAMPLE-0001",
  usage: pass,
  exposure,
  exploit_status: "none_known" as const,
  feed_version: "0.0.0",
});

test("overlay used, and the same feed version is loaded: evidence links, overlay ID and exploit status", async () => {
  const finding = makeFinding(advisory, subject, pass, now, joined({ status: "unknown", reason: "no exposure context" }));
  const e = await explainFinding(finding, { overlays: [overlay], feed_version: "0.0.0" });
  assert.equal(e.overlay.used, true);
  assert.equal(e.overlay.id, "EXAMPLE-0001");
  assert.equal(e.overlay.feed_version, "0.0.0");
  assert.deepEqual(e.overlay.evidence, overlay.evidence);
  assert.deepEqual(e.exploit_status, { status: "none_known", source: "overlay EXAMPLE-0001, feed 0.0.0" });
  assert.deepEqual(e.limits, ["exposure was unknown: no exposure context"]);
});

test("overlay used, but that feed version is not loaded: no guessed evidence, and it says the finding does not record the overlay", async () => {
  const finding = makeFinding(advisory, subject, pass, now, joined(pass));
  for (const context of [{}, { overlays: [overlay], feed_version: "9.9.9" }]) {
    const e = await explainFinding(finding, context);
    assert.equal(e.overlay.used, true);
    assert.equal(e.overlay.id, null);
    assert.deepEqual(e.overlay.evidence, []);
    assert.match(e.overlay.note, /does not record which overlay/);
    assert.match(e.overlay.note, /0\.0\.0/);
    assert.equal(e.exploit_status.status, "unknown");
    assert.deepEqual(e.limits, []);
  }
});
