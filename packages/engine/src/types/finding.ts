// GENERATED from schemas/finding.schema.json by scripts/generate-types.js.
// Do not edit by hand. Run `npm run types:generate` after changing the schema.

/**
 * Engine output for one advisory matched against one subject. Every finding is recorded, including dropped ones, with the reason per stage.
 */
export interface Finding {
  schema_version: 1;
  /**
   * Stable finding ID, derived from advisory and subject.
   */
  id: string;
  advisory: {
    id: string;
    aliases?: string[];
    /**
     * As published upstream. Empty if upstream gives none.
     */
    severity?: string;
    /**
     * Upstream database, for example OSV.
     */
    source: string;
  };
  subject: {
    ecosystem: string;
    name: string;
    version: string;
    /**
     * Lockfile or runtime location.
     */
    location?: string;
  };
  stages: {
    match: Stage;
    usage: Stage;
    exposure: Stage;
  };
  disposition: "surfaced" | "dropped" | "watch";
  /**
   * Why the disposition was chosen.
   */
  reason: string;
  overlay: {
    used: boolean;
    feed_version?: string;
  };
  proposed_fix: null | {
    kind: "dependency_bump" | "config_change" | "patch";
    summary: string;
    requires_approval: true;
  };
  created: string;
  /**
   * Free-text note. Used to label example files.
   */
  $comment?: string;
}
export interface Stage {
  /**
   * skipped means the stage did not run, for example no overlay or no runtime data.
   */
  status: "pass" | "drop" | "unknown" | "skipped";
  reason: string;
}
