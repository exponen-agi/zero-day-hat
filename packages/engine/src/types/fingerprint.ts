// GENERATED from schemas/fingerprint.schema.json by scripts/generate-types.js.
// Do not edit by hand. Run `npm run types:generate` after changing the schema.

/**
 * Local description of a repository and its workloads, produced by the engine. It holds package names, versions and runtime facts only. It never contains source code. It stays on the machine unless the user chooses the managed edition.
 */
export interface Fingerprint {
  schema_version: 1;
  generated_at: string;
  repo: {
    name: string;
    /**
     * Branch, tag or commit the fingerprint was built from.
     */
    ref?: string;
  };
  /**
   * OSV ecosystem strings present in the repo.
   */
  ecosystems: string[];
  dependencies: {
    ecosystem: string;
    name: string;
    version: string;
    /**
     * True if declared by the project, false if transitive.
     */
    direct: boolean;
    scope: "prod" | "dev";
    /**
     * Lockfile path relative to the repo root.
     */
    source_file: string;
  }[];
  /**
   * Deployed facts. Empty until the runtime collector (planned v0.2) exists.
   */
  runtime?: {
    kind: "container" | "process" | "package" | "host";
    name: string;
    version?: string;
    location?: string;
  }[];
  exposure?: {
    /**
     * Null when unknown.
     */
    internet_facing?: boolean | null;
    /**
     * Kinds of data handled, for example credentials or payments.
     */
    handles?: string[];
    notes?: string;
  };
  /**
   * Free-form facts the user supplied about the system.
   */
  user_context?: string[];
  /**
   * Free-text note. Used to label example files.
   */
  $comment?: string;
}
