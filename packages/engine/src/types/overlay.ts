// GENERATED from schemas/overlay.schema.json by scripts/generate-types.js.
// Do not edit by hand. Run `npm run types:generate` after changing the schema.

/**
 * Relevance knowledge for one upstream advisory. One file per advisory in the feed repo. It adds affected symbols, exploit conditions and runtime indicators. It never copies advisory text. Evidence is required.
 */
export interface Overlay {
  /**
   * Schema version of this file.
   */
  schema_version: 1;
  /**
   * Upstream primary advisory ID as published (GHSA, CVE, or other).
   */
  id: string;
  /**
   * Other IDs for the same advisory.
   */
  aliases?: string[];
  /**
   * Packages the overlay applies to. Ecosystem names follow OSV ecosystem strings.
   *
   * @minItems 1
   */
  packages: [
    {
      /**
       * OSV ecosystem string, for example npm or PyPI.
       */
      ecosystem: string;
      /**
       * Package name in that ecosystem.
       */
      name: string;
    },
    ...{
      /**
       * OSV ecosystem string, for example npm or PyPI.
       */
      ecosystem: string;
      /**
       * Package name in that ecosystem.
       */
      name: string;
    }[]
  ];
  /**
   * Code units that carry the vulnerability. Used by the usage stage.
   */
  affected_symbols?: {
    package: string;
    symbol: string;
    kind: "function" | "class" | "module" | "config" | "endpoint" | "binary";
    note?: string;
  }[];
  /**
   * Plain-language conditions under which the issue is exploitable.
   */
  exploit_conditions?: string[];
  /**
   * Observable facts that show the vulnerable component is live. Used by the exposure stage.
   */
  runtime_indicators?: {
    kind: "process" | "library" | "port" | "header" | "file" | "env";
    value: string;
    note?: string;
  }[];
  /**
   * Known exploitation state at the time of the last update.
   */
  exploit_status: "unknown" | "none_known" | "poc_public" | "exploited_in_wild";
  /**
   * Remediation guidance.
   */
  fix: {
    summary: string;
    min_fixed_versions: {
      ecosystem: string;
      name: string;
      version: string;
    }[];
    mitigations?: string[];
  };
  /**
   * Sources supporting the overlay. An overlay without evidence is rejected.
   *
   * @minItems 1
   */
  evidence: [
    {
      url: string;
      title: string;
      retrieved: string;
    },
    ...{
      url: string;
      title: string;
      retrieved: string;
    }[]
  ];
  /**
   * Knowledge tier by activity.
   */
  tier: "hot" | "warm" | "cold";
  provenance: {
    drafted_by: "llm" | "human";
    /**
     * Reviewer handles.
     */
    reviewed_by: string[];
    /**
     * Null until a person reviews.
     */
    reviewed_on: string | null;
  };
  updated: string;
  /**
   * Free-text note. Used to label example files.
   */
  $comment?: string;
}
