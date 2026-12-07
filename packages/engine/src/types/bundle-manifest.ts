// GENERATED from schemas/bundle-manifest.schema.json by scripts/generate-types.js.
// Do not edit by hand. Run `npm run types:generate` after changing the schema.

/**
 * Manifest of a feed release bundle. Built by CI and attached to a signed release. Never committed. The release signs this manifest. The engine verifies its signature, then the bundle hash, then each file hash, before use.
 */
export interface BundleManifest {
  schema_version: 1;
  /**
   * Version identifier of this feed release.
   */
  feed_version: string;
  generated_at: string;
  /**
   * Oldest engine version able to read this bundle.
   */
  min_engine_version: string;
  /**
   * Number of overlays per tier.
   */
  tiers: {
    hot: number;
    warm: number;
    cold: number;
  };
  files: {
    /**
     * Path relative to the bundle root.
     */
    path: string;
    sha256: string;
    bytes: number;
    /**
     * Tier of an overlay file. Null for files that are not overlays (rules/, watchlist/).
     */
    tier: "hot" | "warm" | "cold" | null;
  }[];
  /**
   * Upstream sources the pipeline read to build this release.
   */
  sources: {
    name: string;
    url: string;
    retrieved_at: string;
  }[];
  /**
   * SHA-256 of the released tar.gz bytes, as the feed's scripts/build_bundle.py writes it. The engine checks it after verifying the manifest signature.
   */
  bundle_sha256: string;
  /**
   * Free-text note. Used to label example files.
   */
  $comment?: string;
}
