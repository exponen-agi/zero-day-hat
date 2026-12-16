import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { makeFinding } from "../../src/findings.ts";
import type { ScanResult } from "../../src/scan.ts";
import { FindingNotFoundError, findFinding, loadLastScan, saveLastScan, scanFile } from "../../src/store.ts";
import type { OsvRecord } from "../../src/types.ts";

const advisory = JSON.parse(readFileSync(new URL("../fixtures/osv.EXAMPLE-0001.json", import.meta.url), "utf8")) as OsvRecord;
const now = new Date("2026-11-19T00:00:00Z");

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "zdh-store-"));
  made.push(d);
  return d;
};

const surfaced = makeFinding(advisory, { ecosystem: "npm", name: "example-package", version: "1.2.3", location: "package-lock.json" }, { status: "pass", reason: "in range" }, now);
const dropped = makeFinding(advisory, { ecosystem: "npm", name: "example-package", version: "1.2.4", location: "sub/package-lock.json" }, { status: "drop", reason: "outside range" }, now);
const result: ScanResult = {
  feed: null,
  findings: [surfaced, dropped],
  summary: { surfaced: 1, watch: 0, dropped: 1 },
  warnings: ["no verified feed"],
};

test("saveLastScan writes <cacheRoot>/scans/<sha256 of the absolute repo path>.json, with the repo path and time inside", () => {
  const cache = tempDir();
  const repo = tempDir();
  const file = saveLastScan(cache, repo, result, now);
  const hash = createHash("sha256").update(resolve(repo)).digest("hex");
  assert.equal(file, join(cache, "scans", `${hash}.json`));
  assert.equal(scanFile(cache, repo), file);
  const stored = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(stored.repo, resolve(repo));
  assert.equal(stored.saved_at, now.toISOString());
  assert.deepEqual(stored.result, result);
});

test("loadLastScan reads back the full result, dropped findings included (constitution IV)", () => {
  const cache = tempDir();
  const repo = tempDir();
  saveLastScan(cache, repo, result, now);
  const loaded = loadLastScan(cache, repo);
  assert.ok(loaded);
  assert.equal(loaded.repo, resolve(repo));
  assert.deepEqual(loaded.result, result);
  assert.deepEqual(loaded.result.findings.map((f) => f.disposition), ["surfaced", "dropped"]);
});

test("a relative repo path and its absolute form are the same repository", () => {
  const cache = tempDir();
  saveLastScan(cache, ".", result, now);
  assert.ok(loadLastScan(cache, process.cwd()));
});

test("loadLastScan returns null when nothing was saved for that repository", () => {
  const cache = tempDir();
  assert.equal(loadLastScan(cache, tempDir()), null);
  assert.equal(existsSync(join(cache, "scans")), false, "loading must not create anything");
});

test("loadLastScan returns null when the stored file names a different repository", () => {
  const cache = tempDir();
  const repo = tempDir();
  const file = saveLastScan(cache, repo, result, now);
  const stored = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ ...stored, repo: "/somewhere/else" }));
  assert.equal(loadLastScan(cache, repo), null);
});

test("a corrupt store file is an error naming the file, not an empty scan", () => {
  const cache = tempDir();
  const repo = tempDir();
  const file = saveLastScan(cache, repo, result, now);
  writeFileSync(file, "{ not json");
  assert.throws(() => loadLastScan(cache, repo), (err: Error) => err.message.includes(file));
});

test("findFinding returns the finding by ID, dropped ones too", () => {
  assert.equal(findFinding(result, surfaced.id), surfaced);
  assert.equal(findFinding(result, dropped.id), dropped);
});

test("findFinding accepts the ID a merged duplicate had, using the kept finding's aliases", () => {
  const twin = makeFinding({ ...advisory, aliases: [...(advisory.aliases ?? []), "PYSEC-2099-1"] }, surfaced.subject, { status: "pass", reason: "in range" }, now);
  const merged: ScanResult = { ...result, findings: [twin] };
  assert.equal(findFinding(merged, twin.id.replace(/^EXAMPLE-0001:/, "PYSEC-2099-1:")), twin);
  // Only an alias of that finding, on that same copy, is accepted.
  assert.throws(() => findFinding(merged, twin.id.replace(/^EXAMPLE-0001:/, "PYSEC-2099-2:")), FindingNotFoundError);
  assert.throws(() => findFinding(merged, `PYSEC-2099-1:npm:example-package@9.9.9:package-lock.json`), FindingNotFoundError);
});

test("findFinding: an unknown ID, or no stored scan, is FINDING_NOT_FOUND and says to run zdh scan first", () => {
  for (const [stored, id] of [[result, "EXAMPLE-9999:npm:nope@0.0.0"], [null, surfaced.id]] as const) {
    assert.throws(
      () => findFinding(stored, id),
      (err: unknown) => err instanceof FindingNotFoundError && err.code === "FINDING_NOT_FOUND" && /run zdh scan first/.test(err.message) && err.message.includes(id),
    );
  }
});
