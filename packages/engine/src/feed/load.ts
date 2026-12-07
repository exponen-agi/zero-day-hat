import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";
import { checkBundle } from "./verify.ts";
import type { Manifest, Verifier } from "./verify.ts";

export interface LoadFeedOptions {
  /**
   * A downloaded release to try: `manifest.json`, its signature `manifest.json.sigstore.json`,
   * and one `*.tar.gz` bundle. Omit to use the last verified bundle only.
   */
  candidateDir?: string;
  /** Where the last verified bundle is kept. A cache on the user's machine, never part of a repo. */
  cacheDir: string;
  verifier: Verifier;
  /** A feed older than this gets a staleness warning. It is still used. */
  maxAgeHours: number;
  /** Version of the running engine, compared with the manifest's `min_engine_version`. */
  engineVersion: string;
  now?: Date;
}

/** The `feed_status` data of contracts/mcp-tools.md. Every field is null or false when no verified bundle exists. */
export interface FeedStatus {
  version: string | null;
  signature_verified: boolean;
  signer: string | null;
  generated_at: string | null;
  age_hours: number | null;
  tiers: Manifest["tiers"] | null;
  min_engine_version: string | null;
  engine_compatible: boolean;
  /** Why the candidate, or the stored bundle, was refused. Null when nothing was refused. */
  failure: string | null;
  warnings: string[];
}

export interface LoadedFeed {
  /** Manifest of the bundle in use, or null when there is none. */
  manifest: Manifest | null;
  /** Raw files of the bundle in use, keyed by the path in the manifest (`overlays/...`, `rules/...`). */
  files: Map<string, Uint8Array>;
  status: FeedStatus;
}

const SIGNATURE = "manifest.json.sigstore.json";

interface Verified {
  manifest: Manifest;
  files: Map<string, Uint8Array>;
  signer: string;
}

/** Throws with the reason when the candidate must be refused. */
async function verifyCandidate(dir: string, options: LoadFeedOptions) {
  const read = (name: string, what: string) => {
    try {
      return readFileSync(join(dir, name));
    } catch {
      throw new Error(what);
    }
  };
  const manifestBytes = read("manifest.json", "it has no manifest.json");
  const signature = read(SIGNATURE, `it is unsigned (no ${SIGNATURE})`);
  // The manifest is what gets signed: it names the bundle's hash and every file's hash.
  const signed = await options.verifier.verify(manifestBytes, signature);
  if (!signed.ok || !signed.signer) throw new Error(signed.reason || "its signature was not verified");
  const bundles = readdirSync(dir).filter((name) => name.endsWith(".tar.gz"));
  if (bundles.length !== 1) throw new Error(`it must hold exactly one .tar.gz bundle, found ${bundles.length}`);
  const bundleBytes = readFileSync(join(dir, bundles[0]!));
  const checked = checkBundle(manifestBytes, bundleBytes);
  if (!checked.ok) throw new Error(checked.reason);
  const needs = checked.manifest.min_engine_version;
  if (!compatible(options.engineVersion, needs)) throw new Error(`it needs engine ${needs} or newer, this is ${options.engineVersion}`);
  return { manifestBytes, bundleBytes, signature, signer: signed.signer, manifest: checked.manifest, files: checked.files };
}

function compatible(engineVersion: string, minEngineVersion: string): boolean {
  return semver.valid(engineVersion) !== null && semver.valid(minEngineVersion) !== null && semver.gte(engineVersion, minEngineVersion);
}

/**
 * The stored bundle is verified again every time it is read: the stored signature over the
 * stored manifest, then the hashes. Nothing recorded at storing time is trusted, so a bundle
 * edited in the cache, or stored by a build that checked less, is not used. The pinned trust
 * root makes this work offline.
 */
async function readStored(dir: string, verifier: Verifier): Promise<{ verified?: Verified; failure?: string }> {
  let manifestBytes: Buffer, bundleBytes: Buffer;
  try {
    manifestBytes = readFileSync(join(dir, "manifest.json"));
    bundleBytes = readFileSync(join(dir, "bundle.tar.gz"));
  } catch {
    return {}; // nothing stored yet
  }
  const refused = (reason: string) => ({ failure: `stored feed bundle refused: ${reason}` });
  let signature: Buffer;
  try {
    signature = readFileSync(join(dir, SIGNATURE));
  } catch {
    return refused(`it has no stored signature (${SIGNATURE}); run feed-update to fetch the release again`);
  }
  const signed = await verifier.verify(manifestBytes, signature);
  if (!signed.ok || !signed.signer) return refused(signed.reason || "its signature was not verified");
  const checked = checkBundle(manifestBytes, bundleBytes);
  if (!checked.ok) return refused(checked.reason);
  return { verified: { manifest: checked.manifest, files: checked.files, signer: signed.signer } };
}

/**
 * Rollback protection (T043). A signed but older release is still a valid signature, so an
 * attacker who can serve files could replay one to hide newer overlays. A candidate must be
 * generated after the verified feed. The same release again is "same"; anything else is the reason
 * it is refused.
 */
function compareFeeds(candidate: Manifest, current: Manifest): "newer" | "same" | string {
  const c = Date.parse(candidate.generated_at);
  const v = Date.parse(current.generated_at);
  const was = `the verified feed ${current.feed_version} (generated_at ${current.generated_at})`;
  if (c > v) return "newer";
  if (c < v) return `it is older than ${was}; a rollback is not allowed`;
  if (candidate.feed_version === current.feed_version && candidate.bundle_sha256 === current.bundle_sha256) return "same";
  return `it has the same generated_at as ${was} but a different feed_version or bundle_sha256`;
}

/**
 * Verifies a candidate feed release and makes it the bundle in use. On any failure the
 * candidate is refused, the last verified bundle stays in use, and `status.failure` says why
 * (FR-005, US2). A feed is never used unverified: with no verified bundle, `files` is empty.
 */
export async function loadFeed(options: LoadFeedOptions): Promise<LoadedFeed> {
  const { candidateDir, cacheDir, maxAgeHours, engineVersion, now = new Date() } = options;
  const storeDir = join(cacheDir, "feed", "verified");
  const stored = await readStored(storeDir, options.verifier);
  let verified: Verified | undefined;
  let failure: string | null = null;

  if (candidateDir !== undefined) {
    try {
      const c = await verifyCandidate(candidateDir, options);
      // Checked only after verification, so an unverified candidate is never compared, let alone kept.
      const order = stored.verified ? compareFeeds(c.manifest, stored.verified.manifest) : "newer";
      // "same" is the feed in use offered again, say a second update from one release: not a failure.
      if (order !== "newer" && order !== "same") throw new Error(order);
      if (order === "newer") {
        // Written beside the store, then swapped in. A crash in between leaves no stored bundle,
        // which means no feed, never a half-written one.
        const incoming = `${storeDir}.incoming`;
        rmSync(incoming, { recursive: true, force: true });
        mkdirSync(incoming, { recursive: true });
        writeFileSync(join(incoming, "manifest.json"), c.manifestBytes);
        writeFileSync(join(incoming, "bundle.tar.gz"), c.bundleBytes);
        writeFileSync(join(incoming, SIGNATURE), c.signature);
        // A record for people. It is never read back: readStored verifies the signature again.
        writeFileSync(join(incoming, "verified.json"), JSON.stringify({ signer: c.signer, verified_at: now.toISOString() }));
        rmSync(storeDir, { recursive: true, force: true });
        renameSync(incoming, storeDir);
        verified = { manifest: c.manifest, files: c.files, signer: c.signer };
      }
    } catch (err) {
      failure = `feed bundle refused: ${(err as Error).message}`;
    }
  }
  if (!verified) {
    verified = stored.verified;
    failure ??= stored.failure ?? null;
  }

  if (!verified) {
    const status: FeedStatus = {
      version: null,
      signature_verified: false,
      signer: null,
      generated_at: null,
      age_hours: null,
      tiers: null,
      min_engine_version: null,
      engine_compatible: false,
      failure,
      warnings: [],
    };
    return { manifest: null, files: new Map(), status };
  }

  const { manifest, files, signer } = verified;
  const age_hours = Math.round((now.getTime() - Date.parse(manifest.generated_at)) / 360_000) / 10;
  const warnings: string[] = [];
  if (age_hours > maxAgeHours) {
    warnings.push(`feed ${manifest.feed_version} is ${age_hours} hours old, older than the configured maximum of ${maxAgeHours} hours`);
  }
  return {
    manifest,
    files,
    status: {
      version: manifest.feed_version,
      signature_verified: true,
      signer,
      generated_at: manifest.generated_at,
      age_hours,
      tiers: manifest.tiers,
      min_engine_version: manifest.min_engine_version,
      engine_compatible: compatible(engineVersion, manifest.min_engine_version),
      failure,
      warnings,
    },
  };
}
