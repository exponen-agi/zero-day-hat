// GENERATED from schemas/rule.schema.json by scripts/generate-types.js.
// Do not edit by hand. Run `npm run types:generate` after changing the schema.

/**
 * Draft v0. A pack of reviewed detection rules. One file per pack in the feed repo. A rule says how to recognise the condition an advisory describes. It never copies advisory text. Evidence is required.
 */
export interface RulePack {
  /**
   * Schema version of this file. 0 while the format is a draft.
   */
  schema_version: 0;
  /**
   * Pack name, lowercase with hyphens.
   */
  pack: string;
  /**
   * The rules in this pack.
   *
   * @minItems 1
   */
  rules: [
    {
      /**
       * Rule ID, unique within the pack.
       */
      id: string;
      /**
       * One-line title.
       */
      title: string;
      /**
       * Upstream advisory IDs the rule relates to.
       *
       * @minItems 1
       */
      advisories: [string, ...string[]];
      /**
       * Scope of the rule.
       */
      applies_to: {
        /**
         * OSV ecosystem string, for example npm or PyPI.
         */
        ecosystem: string;
        /**
         * Package name in that ecosystem.
         */
        package: string;
        /**
         * Affected version range, copied from the upstream advisory.
         */
        versions: string;
      };
      /**
       * How to recognise the condition.
       */
      detection: {
        kind: "import" | "call" | "config" | "file" | "runtime";
        /**
         * Match expression for that kind.
         */
        pattern: string;
        note?: string;
      };
      /**
       * Sources supporting the rule. A rule without evidence is rejected.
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
    },
    ...{
      /**
       * Rule ID, unique within the pack.
       */
      id: string;
      /**
       * One-line title.
       */
      title: string;
      /**
       * Upstream advisory IDs the rule relates to.
       *
       * @minItems 1
       */
      advisories: [string, ...string[]];
      /**
       * Scope of the rule.
       */
      applies_to: {
        /**
         * OSV ecosystem string, for example npm or PyPI.
         */
        ecosystem: string;
        /**
         * Package name in that ecosystem.
         */
        package: string;
        /**
         * Affected version range, copied from the upstream advisory.
         */
        versions: string;
      };
      /**
       * How to recognise the condition.
       */
      detection: {
        kind: "import" | "call" | "config" | "file" | "runtime";
        /**
         * Match expression for that kind.
         */
        pattern: string;
        note?: string;
      };
      /**
       * Sources supporting the rule. A rule without evidence is rejected.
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
    }[]
  ];
  updated: string;
  /**
   * Free-text note. Used to label example files.
   */
  $comment?: string;
}
