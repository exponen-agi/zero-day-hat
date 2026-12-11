import { isReviewed } from "./disposition.ts";
import { createOsvClient } from "./osv/client.ts";
import { findOverlay, indexOverlays } from "./overlay.ts";
import type { Finding, OsvRecord, Overlay, Stage, Subject } from "./types.ts";
import { normalizeName } from "./versions.ts";

export interface ExplainContext {
  /** The OSV cache directory. Read offline only: explain never calls the network. */
  osvCacheDir?: string;
  /** Overlays of the loaded, verified feed, and its version. Used only when it is the version the scan used. */
  overlays?: Overlay[];
  feed_version?: string | null;
}

/** reviewed is true only when a reviewer is named and a review date is set (isReviewed). */
export interface OverlayProvenance {
  drafted_by: Overlay["provenance"]["drafted_by"];
  reviewed: boolean;
  reviewed_by: string[];
  reviewed_on: string | null;
}

/** The explain_finding output of contracts/mcp-tools.md. */
export interface Explanation {
  finding_id: string;
  disposition: Finding["disposition"];
  reason: string;
  subject: Subject;
  advisory: {
    id: string;
    aliases: string[];
    severity: string;
    source: string;
    /** Upstream one-line summary, only when the record is in the local OSV cache. */
    summary: string | null;
    references: { type: string; url: string }[];
    /** Where summary and references came from, or why they are missing. */
    upstream: string;
  };
  stages: { name: "match" | "usage" | "exposure"; status: Stage["status"]; reason: string }[];
  overlay: {
    used: boolean;
    id: string | null;
    feed_version: string | null;
    evidence: Overlay["evidence"] | [];
    note: string;
    /** Who drafted the overlay and whether a person reviewed it. Null when no overlay was joined. */
    provenance: OverlayProvenance | null;
  };
  /** `reviewed` is false when the claim comes from an overlay no person reviewed, null when there is no overlay. */
  exploit_status: { status: Overlay["exploit_status"]; source: string; reviewed: boolean | null };
  /** Every stage that was unknown or skipped, and why. Empty when every stage decided. */
  limits: string[];
}

/** Fields OSV sends that the engine's OsvRecord type does not list. Upstream text, untrusted. */
type OsvText = OsvRecord & { summary?: unknown; references?: unknown };

/**
 * The advisory record of a finding from the local OSV cache, or null. Offline only: the client
 * is told not to use the network and is given a fetch that throws.
 */
export async function cachedAdvisory(
  osvCacheDir: string | undefined,
  finding: Pick<Finding, "advisory" | "subject">,
): Promise<{ record: OsvRecord; fetched_at: string } | null> {
  if (!osvCacheDir) return null;
  const osv = createOsvClient({
    cacheDir: osvCacheDir,
    offline: true,
    fetch: (() => Promise.reject(new Error("no network call from explain or propose_fix"))) as typeof fetch,
  });
  try {
    const { record, fetched_at } = await osv.getVuln(finding.advisory.id);
    if (record?.id === finding.advisory.id) return { record, fetched_at };
  } catch {
    // not cached on its own; scan caches the package query instead
  }
  try {
    const { ecosystem, name } = finding.subject;
    const r = await osv.queryPackage(ecosystem, normalizeName(ecosystem, name));
    const record = r.vulns.find((v) => v.id === finding.advisory.id);
    if (record) return { record, fetched_at: r.fetched_at };
  } catch {
    // not cached
  }
  return null;
}

/**
 * The overlay a finding used, joined again from the loaded feed. The finding records only the
 * feed version, not the overlay ID, so this is done only when the loaded feed is that same
 * version: the same join on the same input gives the same overlay. Otherwise null, never a guess.
 */
export function joinedOverlay(finding: Pick<Finding, "advisory" | "overlay">, overlays: Overlay[] = [], feedVersion?: string | null): Overlay | null {
  if (!finding.overlay.used || !finding.overlay.feed_version || finding.overlay.feed_version !== feedVersion) return null;
  return findOverlay(indexOverlays(overlays), finding.advisory).overlay;
}

/** T030: explain_finding. Reads the finding and local caches only; writes nothing, calls no host. */
export async function explainFinding(finding: Finding, context: ExplainContext = {}): Promise<Explanation> {
  const cached = await cachedAdvisory(context.osvCacheDir, finding);
  const upstream = cached?.record as OsvText | undefined;
  const references = Array.isArray(upstream?.references)
    ? upstream.references
        .filter((r): r is { type: unknown; url: string } => typeof r?.url === "string")
        .map((r) => ({ type: typeof r.type === "string" ? r.type : "", url: r.url }))
    : [];

  const stages = (["match", "usage", "exposure"] as const).map((name) => ({ name, ...finding.stages[name] }));
  const overlay = joinedOverlay(finding, context.overlays, context.feed_version);
  const feedVersion = finding.overlay.feed_version ?? null;
  let note: string;
  if (!finding.overlay.used) note = "no overlay was used for this finding";
  else if (overlay) note = `overlay ${overlay.id} from feed ${feedVersion}, joined again on the advisory ID the way scan joins it`;
  else {
    note = `an overlay from feed ${feedVersion ?? "of unknown version"} was used, but the finding does not record which overlay, and that feed version is not loaded here, so no evidence links are shown`;
  }

  const reviewed = overlay ? isReviewed(overlay) : null;
  const provenance: OverlayProvenance | null = overlay
    ? { drafted_by: overlay.provenance.drafted_by, reviewed: reviewed!, reviewed_by: overlay.provenance.reviewed_by, reviewed_on: overlay.provenance.reviewed_on }
    : null;
  return {
    finding_id: finding.id,
    disposition: finding.disposition,
    reason: finding.reason,
    subject: finding.subject,
    advisory: {
      id: finding.advisory.id,
      aliases: finding.advisory.aliases ?? [],
      severity: finding.advisory.severity ?? "",
      source: finding.advisory.source,
      summary: typeof upstream?.summary === "string" ? upstream.summary : null,
      references,
      upstream: cached
        ? `advisory record read from the local OSV cache, fetched at ${cached.fetched_at}; any summary and references are upstream text, not reviewed by this project`
        : "the advisory record is not in the local OSV cache; explain makes no network call, so only the fields stored in the finding are shown",
    },
    stages,
    overlay: { used: finding.overlay.used, id: overlay?.id ?? null, feed_version: feedVersion, evidence: overlay?.evidence ?? [], note, provenance },
    exploit_status: overlay
      ? { status: overlay.exploit_status, source: `overlay ${overlay.id}, feed ${feedVersion}${reviewed ? "" : `, ${draftLabel(provenance!)}, not confirmed by a person`}`, reviewed: reviewed! }
      : {
          status: "unknown",
          source: finding.overlay.used ? "the overlay used is not known here (see overlay.note)" : "no overlay was used, and exploit status comes only from overlays",
          reviewed: null,
        },
    limits: stages.filter((s) => s.status === "unknown" || s.status === "skipped").map((s) => `${s.name} was ${s.status}: ${s.reason}`),
  };
}

const draftLabel = (p: OverlayProvenance) => `unreviewed ${p.drafted_by} draft`;

/**
 * One line to show beside any overlay claim, or null. The overlay's exploit status, conditions and
 * fix are claims nobody has checked when it is an unreviewed draft; they are never plain facts.
 */
export function unreviewedWarning(e: Pick<Explanation, "overlay">): string | null {
  const p = e.overlay.provenance;
  if (!p || p.reviewed) return null;
  return `overlay ${e.overlay.id} is an ${draftLabel(p)}: its exploit status, conditions and fix are unconfirmed claims, check the evidence links before relying on them`;
}
