import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { parseOverlays } from "../../src/feed/overlays.ts";

const enc = (s: string) => new TextEncoder().encode(s);
// Fake overlay (EXAMPLE-0001), written as the feed writes its YAML.
const example = `schema_version: 1
id: EXAMPLE-0001
aliases:
  - EXAMPLE-ALIAS-0001
packages:
  - ecosystem: npm
    name: example-web-lib
exploit_status: none_known
fix:
  summary: Upgrade to the first fixed version.
  min_fixed_versions: []
evidence:
  - url: https://example.com/advisories/EXAMPLE-0001
    title: Example advisory page
    retrieved: 2026-11-14
tier: hot
provenance:
  drafted_by: llm
  reviewed_by: []
  reviewed_on: null
updated: 2026-11-14
`;

test("parses YAML 1.2 core schema: unquoted dates stay strings", () => {
  const { overlays, refused } = parseOverlays(new Map([["overlays/example-0001.yml", enc(example)]]));
  assert.deepEqual(refused, []);
  assert.equal(overlays.length, 1);
  assert.equal(overlays[0]!.evidence[0]!.retrieved, "2026-11-14");
  assert.equal(overlays[0]!.updated, "2026-11-14");
  assert.equal(overlays[0]!.provenance.reviewed_on, null);
});

test("an invalid overlay is refused with a reason naming the file, and the others still load", () => {
  const files = new Map([
    ["overlays/example-0001.yml", enc(example)],
    ["overlays/example-0002.yml", enc(example.replace("id: EXAMPLE-0001", "id: EXAMPLE-0002").replace(/evidence:[\s\S]*?tier:/, "evidence: []\ntier:"))],
    ["overlays/example-0003.yml", enc(example.replace("tier: hot", "tier: lukewarm"))],
    ["overlays/example-0004.yml", enc("id: [\n")],
    ["overlays/example-0005.yml", enc(example + "tier: cold\n")],
    ["overlays/example-0006.yml", enc(example.replace("retrieved: 2026-11-14", "retrieved: !!timestamp 2026-11-14"))],
    ["overlays/example-0007.yml", enc("a: *missing\n")],
  ]);
  const { overlays, refused } = parseOverlays(files);
  assert.deepEqual(overlays.map((o) => o.id), ["EXAMPLE-0001"]);
  assert.deepEqual(refused.map((r) => r.file), [
    "overlays/example-0002.yml",
    "overlays/example-0003.yml",
    "overlays/example-0004.yml",
    "overlays/example-0005.yml",
    "overlays/example-0006.yml",
    "overlays/example-0007.yml",
  ]);
  assert.match(refused[0]!.reason, /evidence/);
  assert.match(refused[1]!.reason, /tier/);
  assert.match(refused[3]!.reason, /DUPLICATE_KEY|unique/i);
  for (const r of refused) assert.ok(r.reason.length > 0);
});

test("only overlay files are read; rules and other paths are left alone", () => {
  const files = new Map([["rules/example.yml", enc("not: an overlay\n")], ["overlays/README.md", enc("# x")]]);
  assert.deepEqual(parseOverlays(files), { overlays: [], refused: [] });
});

test("the real feed overlays copied in fixtures/overlay-real parse and validate", () => {
  const dir = new URL("../fixtures/overlay-real/", import.meta.url);
  const names = readdirSync(dir).filter((n) => n.endsWith(".yml"));
  assert.equal(names.length, 2);
  const files = new Map(names.map((n) => [`overlays/${n}`, new Uint8Array(readFileSync(new URL(n, dir)))]));
  const { overlays, refused } = parseOverlays(files);
  assert.deepEqual(refused, []);
  assert.deepEqual(overlays.map((o) => o.id).sort(), ["GHSA-2m8v-572m-ff2v", "GHSA-h47j-hc6x-h3qq"]);
  for (const o of overlays) assert.equal(typeof o.evidence[0]!.retrieved, "string");
});
