import { decideDisposition, withoutUnreviewedDrops } from "./disposition.ts";
import type { Finding, OsvRecord, Overlay, Stage, Subject } from "./types.ts";

const NO_OVERLAY: Stage = { status: "skipped", reason: "no overlay for this advisory" };

/** What the overlay-driven stages found for one finding. Omit it when no overlay was looked up. */
export interface OverlayStages {
  /** False when no overlay was joined, for example none exists or two claimed the advisory. */
  used: boolean;
  /** True only when the overlay names a reviewer and a review date (isReviewed). Unreviewed overlays cannot drop. */
  reviewed: boolean;
  /** For reasons. */
  overlay_id?: string;
  usage: Stage;
  exposure: Stage;
  exploit_status?: Overlay["exploit_status"];
  feed_version?: string;
}

/**
 * Builds the finding record for one advisory and one subject. Without `joined`, usage and
 * exposure are recorded as skipped. The disposition comes from disposition.ts.
 * Every stage must say why: a stage without a reason is refused (constitution IV).
 */
export function makeFinding(
  advisory: OsvRecord,
  subject: Subject,
  match: Stage,
  now = new Date(),
  joined?: OverlayStages,
): Finding {
  if (!match.reason) throw new Error(`match stage for ${advisory.id} has no reason`);
  const reviewed = (stage: Stage) => (joined ? withoutUnreviewedDrops(stage, joined.reviewed, joined.overlay_id) : stage);
  const stages = {
    match,
    usage: reviewed(joined?.usage ?? { ...NO_OVERLAY }),
    exposure: reviewed(joined?.exposure ?? { ...NO_OVERLAY }),
  };
  const used = joined?.used ?? false;
  return {
    schema_version: 1,
    // The location keeps two lockfiles that pin the same package version apart.
    id: `${advisory.id}:${subject.ecosystem}:${subject.name}@${subject.version}${subject.location ? `:${subject.location}` : ""}`,
    advisory: {
      id: advisory.id,
      aliases: advisory.aliases ?? [],
      severity: advisory.database_specific?.severity ?? "",
      source: "OSV",
    },
    subject,
    stages,
    ...decideDisposition(stages, { overlay_used: used, exploit_status: joined?.exploit_status }),
    overlay: used && joined?.feed_version ? { used, feed_version: joined.feed_version } : { used },
    proposed_fix: null,
    created: now.toISOString(),
  };
}

/** Preferred finding to keep: one whose overlay was used, then a GHSA ID, then the smallest ID. */
const preference = (f: Finding) => [f.overlay.used ? 0 : 1, f.advisory.id.startsWith("GHSA-") ? 0 : 1, f.advisory.id] as const;
const better = (a: Finding, b: Finding) => {
  const [x, y] = [preference(a), preference(b)];
  return x[0] !== y[0] ? x[0] < y[0] : x[1] !== y[1] ? x[1] < y[1] : x[2] < y[2];
};

/**
 * OSV can list one vulnerability under two IDs that alias each other, for example a GHSA record and
 * its PYSEC twin for a PyPI package. This reports each such vulnerability once per installed copy.
 * Findings are merged only when they share the subject and the disposition, and their advisory IDs
 * and aliases overlap, directly or through others. A disagreement is never merged away. The kept
 * finding lists the other IDs in its aliases, and every merge is named in a warning (constitution IV).
 */
export function mergeAliasedFindings(findings: Finding[]): { findings: Finding[]; warnings: string[] } {
  const parent = findings.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  const owner = new Map<string, number>();
  findings.forEach((f, i) => {
    const { ecosystem, name, version, location } = f.subject;
    const copy = [ecosystem, name, version, location ?? "", f.disposition].join("\0");
    for (const id of [f.advisory.id, ...(f.advisory.aliases ?? [])]) {
      const key = `${copy}\0${id}`;
      const j = owner.get(key);
      if (j === undefined) owner.set(key, i);
      else parent[root(i)] = root(j);
    }
  });
  const groups = new Map<number, number[]>();
  findings.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), i]));

  const out: Finding[] = [];
  const warnings: string[] = [];
  findings.forEach((f, i) => {
    const group = groups.get(root(i))!;
    if (group.length === 1) return void out.push(f);
    const members = group.map((j) => findings[j]!);
    const kept = members.reduce((a, b) => (better(b, a) ? b : a));
    if (f !== kept) return;
    const others = members.filter((m) => m !== kept).map((m) => m.advisory.id);
    const aliases = kept.advisory.aliases ?? [];
    const added = [...new Set([...others, ...members.flatMap((m) => m.advisory.aliases ?? [])])]
      .filter((id) => id !== kept.advisory.id && !aliases.includes(id))
      .sort();
    out.push({ ...kept, advisory: { ...kept.advisory, aliases: [...aliases, ...added] } });
    const { ecosystem, name, version, location } = kept.subject;
    warnings.push(
      `${others.join(", ")} and ${kept.advisory.id} describe the same vulnerability for ${ecosystem} ${name}@${version}${location ? ` (${location})` : ""}: reported once as ${kept.advisory.id}`,
    );
  });
  return { findings: out, warnings };
}
