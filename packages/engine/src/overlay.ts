import type { OsvRecord, Overlay } from "./types.ts";

export interface RefusedOverlay {
  id: string;
  reason: string;
}

export interface OverlayIndex {
  /** Lower-cased primary ID or alias to the overlays that claim it. */
  byId: Map<string, Overlay[]>;
  /** Overlays that were not loaded, each with the reason. Never dropped silently. */
  refused: RefusedOverlay[];
}

export interface OverlayLookup {
  overlay: Overlay | null;
  reason: string;
}

const key = (id: string) => id.toLowerCase();

function refusal(overlay: Overlay, samePrimary: number): string | null {
  if (typeof overlay.id !== "string" || !overlay.id) return "overlay has no id";
  const evidence = Array.isArray(overlay.evidence) ? overlay.evidence : [];
  if (evidence.length === 0) return "overlay has no evidence link";
  if (evidence.some((e) => typeof e?.url !== "string" || !e.url)) return "overlay has an evidence entry without a url";
  // At most one overlay per primary ID (data-model.md). Picking one would be a guess, so none loads.
  if (samePrimary > 1) return `${samePrimary} overlays have the same primary ID ${overlay.id}; none of them is loaded`;
  return null;
}

/** Builds the join index. Overlays without evidence, or sharing a primary ID, are refused with a reason. */
export function indexOverlays(overlays: Overlay[]): OverlayIndex {
  const primary = new Map<string, number>();
  for (const o of overlays) {
    if (typeof o.id === "string") primary.set(key(o.id), (primary.get(key(o.id)) ?? 0) + 1);
  }
  const index: OverlayIndex = { byId: new Map(), refused: [] };
  for (const o of overlays) {
    const reason = refusal(o, primary.get(key(String(o.id))) ?? 0);
    if (reason) {
      index.refused.push({ id: String(o.id ?? ""), reason });
      continue;
    }
    for (const id of new Set([o.id, ...(o.aliases ?? [])].map(key))) {
      index.byId.set(id, [...(index.byId.get(id) ?? []), o]);
    }
  }
  return index;
}

/**
 * Joins an advisory to its overlay by ID or alias, in both directions. When overlays with
 * different primary IDs claim the same advisory, neither is used: the finding then runs match
 * only, which cannot drop it for the wrong reason.
 */
export function findOverlay(index: OverlayIndex, advisory: Pick<OsvRecord, "id" | "aliases">): OverlayLookup {
  const hits = new Map<string, { overlay: Overlay; on: string }>();
  for (const id of [advisory.id, ...(advisory.aliases ?? [])]) {
    for (const overlay of index.byId.get(key(id)) ?? []) {
      if (!hits.has(overlay.id)) hits.set(overlay.id, { overlay, on: id });
    }
  }
  const found = [...hits.values()];
  if (found.length === 0) return { overlay: null, reason: "no overlay for this advisory" };
  if (found.length > 1) {
    const ids = [...hits.keys()].sort().join(" and ");
    return { overlay: null, reason: `overlays ${ids} both claim ${advisory.id}; neither is used` };
  }
  return { overlay: found[0]!.overlay, reason: `overlay ${found[0]!.overlay.id} joined on ${found[0]!.on}` };
}
