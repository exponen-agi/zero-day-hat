import { decideDisposition } from "./disposition.ts";
import type { Finding, OsvRecord, Overlay, Stage, Subject } from "./types.ts";

const NO_OVERLAY: Stage = { status: "skipped", reason: "no overlay for this advisory" };

/** What the overlay-driven stages found for one finding. Omit it when no overlay was looked up. */
export interface OverlayStages {
  /** False when no overlay was joined, for example none exists or two claimed the advisory. */
  used: boolean;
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
  const stages = { match, usage: joined?.usage ?? { ...NO_OVERLAY }, exposure: joined?.exposure ?? { ...NO_OVERLAY } };
  const used = joined?.used ?? false;
  return {
    schema_version: 1,
    id: `${advisory.id}:${subject.ecosystem}:${subject.name}@${subject.version}`,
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
