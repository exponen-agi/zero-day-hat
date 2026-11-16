import type { Finding, OsvRecord, Stage, Subject } from "./types.ts";

const NO_OVERLAY: Stage = { status: "skipped", reason: "no overlay for this advisory" };

/**
 * Builds the finding record for one advisory and one subject after stage 1. Overlay-driven
 * stages (usage, exposure) arrive with T016 to T019; until then they are recorded as skipped.
 * Every stage must say why: a drop without a reason is refused (constitution IV).
 */
export function makeFinding(advisory: OsvRecord, subject: Subject, match: Stage, now = new Date()): Finding {
  if (!match.reason) throw new Error(`match stage for ${advisory.id} has no reason`);
  const dropped = match.status === "drop";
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
    stages: { match, usage: { ...NO_OVERLAY }, exposure: { ...NO_OVERLAY } },
    disposition: dropped ? "dropped" : "surfaced",
    reason: dropped
      ? `dropped at match: ${match.reason}`
      : match.status === "unknown"
        ? `surfaced because unknown never drops: ${match.reason}`
        : `surfaced: ${match.reason}; no overlay, so usage and exposure were not checked`,
    overlay: { used: false },
    proposed_fix: null,
    created: now.toISOString(),
  };
}
