import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findOverlay, indexOverlays } from "../../src/overlay.ts";
import type { Overlay } from "../../src/types.ts";

const example = JSON.parse(
  readFileSync(new URL("../../../../schemas/examples/overlay.example.json", import.meta.url), "utf8"),
) as Overlay;
const overlay = (patch: Partial<Overlay>): Overlay => ({ ...example, ...patch });

test("joins by primary ID and by alias, in both directions, ignoring case", () => {
  const index = indexOverlays([example]);
  assert.deepEqual(index.refused, []);
  const hit = (id: string, aliases?: string[]) => findOverlay(index, { id, aliases }).overlay;
  assert.equal(hit("EXAMPLE-0001"), example); // overlay.id = advisory.id
  assert.equal(hit("example-0001"), example);
  assert.equal(hit("EXAMPLE-ALIAS-0001"), example); // overlay.aliases has advisory.id
  assert.equal(hit("EXAMPLE-0009", ["example-0001"]), example); // advisory.aliases has overlay.id
  assert.equal(hit("EXAMPLE-0009", ["EXAMPLE-ALIAS-0001"]), example); // alias to alias
  assert.match(findOverlay(index, { id: "EXAMPLE-0009", aliases: ["EXAMPLE-0001"] }).reason, /EXAMPLE-0001/);
});

test("no overlay is a result with a reason, not an error", () => {
  const r = findOverlay(indexOverlays([example]), { id: "EXAMPLE-0002" });
  assert.deepEqual(r, { overlay: null, reason: "no overlay for this advisory" });
});

test("an overlay without evidence is refused with a reason and never joined", () => {
  const bad = [
    overlay({ id: "EXAMPLE-0002", aliases: [], evidence: [] as never }),
    overlay({ id: "EXAMPLE-0003", aliases: [], evidence: undefined as never }),
    overlay({ id: "EXAMPLE-0004", aliases: [], evidence: [{ url: "", title: "t", retrieved: "2026-11-07" }] }),
  ];
  const index = indexOverlays([example, ...bad]);
  assert.deepEqual(index.refused.map((r) => r.id), ["EXAMPLE-0002", "EXAMPLE-0003", "EXAMPLE-0004"]);
  for (const r of index.refused) assert.match(r.reason, /evidence/);
  assert.equal(findOverlay(index, { id: "EXAMPLE-0002" }).overlay, null);
  assert.equal(findOverlay(index, { id: "EXAMPLE-0001" }).overlay, example);
});

test("an overlay without an ID is refused", () => {
  const index = indexOverlays([overlay({ id: "" })]);
  assert.equal(index.refused.length, 1);
  assert.match(index.refused[0]!.reason, /id/);
});

test("two overlays with the same primary ID are both refused, whatever the order", () => {
  const twin = overlay({ id: "example-0001", aliases: [], tier: "cold" });
  for (const list of [[example, twin], [twin, example]]) {
    const index = indexOverlays(list);
    assert.equal(index.refused.length, 2);
    for (const r of index.refused) assert.match(r.reason, /same primary ID/);
    assert.equal(findOverlay(index, { id: "EXAMPLE-0001" }).overlay, null);
  }
});

test("two overlays claiming one advisory through aliases: neither is used, and the reason names both", () => {
  const other = overlay({ id: "EXAMPLE-0005", aliases: ["EXAMPLE-ALIAS-0001"] });
  for (const list of [[example, other], [other, example]]) {
    const index = indexOverlays(list);
    assert.deepEqual(index.refused, []);
    const r = findOverlay(index, { id: "EXAMPLE-ALIAS-0001" });
    assert.equal(r.overlay, null);
    assert.match(r.reason, /EXAMPLE-0001 and EXAMPLE-0005/);
    // An advisory only one of them claims still joins.
    assert.equal(findOverlay(index, { id: "EXAMPLE-0005" }).overlay, other);
  }
});
