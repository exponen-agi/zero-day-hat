import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { bundleFromJSON, isBundleWithMessageSignature } from "@sigstore/bundle";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import { toSignedEntity, toTrustMaterial, Verifier as SigstoreVerifier } from "@sigstore/verify";

export interface VerifyResult {
  ok: boolean;
  /** Who signed, as the signing scheme names them. Null when the check failed. */
  signer: string | null;
  /** Why the check failed. Empty when ok. */
  reason: string;
}

/**
 * Hides the signing scheme (FR-016). The first implementation is cosign keyless, below. A
 * project key would be another object of this shape.
 */
export interface Verifier {
  verify(artifact: Uint8Array, signature: Uint8Array): Promise<VerifyResult>;
}

/** The manifest as the feed's `scripts/build_bundle.py` writes it. `tier` is null for files outside `overlays/`. */
export interface Manifest {
  schema_version: 1;
  feed_version: string;
  generated_at: string;
  min_engine_version: string;
  tiers: { hot: number; warm: number; cold: number };
  files: { path: string; sha256: string; bytes: number; tier: "hot" | "warm" | "cold" | null }[];
  sources: { name: string; url: string; retrieved_at: string }[];
  bundle_sha256: string;
}

export type BundleCheck =
  | { ok: true; manifest: Manifest; files: Map<string, Uint8Array> }
  | { ok: false; reason: string };

/** A bundle is small text. This cap stops a crafted gzip from filling memory. */
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;
const BLOCK = 512;

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function parseManifest(bytes: Uint8Array): Manifest {
  let m: any;
  try {
    m = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new Error("manifest is not valid JSON");
  }
  if (m === null || typeof m !== "object") throw new Error("manifest is not a JSON object");
  if (m.schema_version !== 1) throw new Error(`manifest schema_version ${JSON.stringify(m.schema_version)} is not supported`);
  const strings = ["feed_version", "generated_at", "min_engine_version", "bundle_sha256"];
  const bad = strings.find((k) => typeof m[k] !== "string");
  if (bad) throw new Error(`manifest has no ${bad}`);
  if (Number.isNaN(Date.parse(m.generated_at))) throw new Error("manifest generated_at is not a date");
  if (!["hot", "warm", "cold"].every((t) => Number.isInteger(m.tiers?.[t]))) throw new Error("manifest has no tier counts");
  const filesOk =
    Array.isArray(m.files) &&
    m.files.every((f: any) => typeof f?.path === "string" && typeof f.sha256 === "string" && Number.isInteger(f.bytes));
  if (!filesOk) throw new Error("manifest has no valid file list");
  return m;
}

/** A NUL-terminated header field. */
function field(header: Buffer, start: number, end: number): string {
  const raw = header.subarray(start, end);
  const nul = raw.indexOf(0);
  return raw.subarray(0, nul < 0 ? raw.length : nul).toString("utf8");
}

/** The `path` record of a PAX extended header. Python's tarfile writes one for a long or non-ASCII name. */
function paxPath(body: Buffer): string | undefined {
  let path: string | undefined;
  for (let pos = 0; pos < body.length; ) {
    const space = body.indexOf(0x20, pos);
    const length = space < 0 ? NaN : Number(body.subarray(pos, space).toString("latin1"));
    if (!Number.isInteger(length) || length <= space - pos || pos + length > body.length) {
      throw new Error("bundle has a malformed PAX header");
    }
    const record = body.subarray(space + 1, pos + length - 1).toString("utf8");
    if (record.startsWith("path=")) path = record.slice(5);
    pos += length;
  }
  return path;
}

function isSafePath(path: string): boolean {
  return (
    path !== "" &&
    !path.includes("\\") &&
    !path.includes("\0") &&
    path.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

/**
 * Reads a tar archive in memory. Only regular files are accepted, and only the ones named in
 * `listed`. Nothing is written to disk, so a hostile entry name cannot reach the file system.
 */
function readTar(tar: Buffer, listed: Set<string>): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let longName: string | undefined;
  for (let offset = 0; offset + BLOCK <= tar.length; ) {
    const header = tar.subarray(offset, offset + BLOCK);
    if (header.every((byte) => byte === 0)) break;
    const type = String.fromCharCode(header[156]!);
    const prefix = field(header, 257, 262) === "ustar" ? field(header, 345, 500) : "";
    const name = longName ?? (prefix ? `${prefix}/` : "") + field(header, 0, 100);
    const size = parseInt(field(header, 124, 136).trim() || "0", 8);
    const end = offset + BLOCK + size;
    if (!Number.isInteger(size) || end > tar.length) throw new Error(`bundle entry ${JSON.stringify(name)} is truncated`);
    const body = tar.subarray(offset + BLOCK, end);
    offset = offset + BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    if (type === "x") {
      longName = paxPath(body);
      continue;
    }
    longName = undefined;
    const shown = JSON.stringify(name);
    if (!isSafePath(name)) throw new Error(`bundle entry ${shown} has an unsafe path`);
    if (type !== "0" && type !== "\0") throw new Error(`bundle entry ${shown} is not a regular file`);
    if (!listed.has(name)) throw new Error(`bundle entry ${shown} is not listed in the manifest`);
    if (files.has(name)) throw new Error(`bundle entry ${shown} appears twice`);
    files.set(name, body);
  }
  return files;
}

/**
 * The deterministic half of feed verification: the bundle is the one the manifest names, and
 * it holds exactly the files the manifest lists, each with the listed hash. This says nothing
 * about who wrote the manifest. That is the Verifier's job, and `loadFeed` runs it first.
 */
export function checkBundle(manifestBytes: Uint8Array, bundleBytes: Uint8Array): BundleCheck {
  try {
    const manifest = parseManifest(manifestBytes);
    // build_bundle.py sets bundle_sha256 to the SHA-256 of the tar.gz bytes.
    if (sha256Hex(bundleBytes) !== manifest.bundle_sha256) {
      throw new Error("bundle does not match the manifest's bundle_sha256");
    }
    let tar: Buffer;
    try {
      tar = gunzipSync(bundleBytes, { maxOutputLength: MAX_UNPACKED_BYTES });
    } catch (err) {
      throw new Error(`bundle cannot be unpacked: ${(err as Error).message}`);
    }
    const files = readTar(tar, new Set(manifest.files.map((f) => f.path)));
    for (const f of manifest.files) {
      const data = files.get(f.path);
      if (!data) throw new Error(`file ${f.path} is missing from the bundle`);
      if (data.length !== f.bytes || sha256Hex(data) !== f.sha256) {
        throw new Error(`file ${f.path} does not match its sha256 in the manifest`);
      }
    }
    return { ok: true, manifest, files };
  } catch (err) {
    return { ok: false, reason: (err as Error).message };
  }
}

/** The committed Sigstore public-good trusted root, with its provenance and refresh steps in `trust/README.md`. */
const PINNED_TRUSTED_ROOT = new URL("../../trust/sigstore-trusted-root.json", import.meta.url);

/** The pinned trusted root as parsed JSON. Throws if the file is missing or not JSON. */
export function pinnedTrustedRoot(): unknown {
  return JSON.parse(readFileSync(PINNED_TRUSTED_ROOT, "utf8"));
}

export interface CosignKeylessOptions {
  /** A Sigstore `trusted_root.json` as parsed JSON: the CAs and logs this verifier accepts. Use `pinnedTrustedRoot()`. */
  trustedRoot: unknown;
  /**
   * Regular expression the signing certificate's identity must match, for example the feed's
   * release workflow at any `v` tag. It must carry `^` and `$`: an unanchored pattern would
   * match any identity that merely contains it.
   */
  identity: string;
  /** OIDC issuer the certificate must name, exactly. For GitHub Actions: `https://token.actions.githubusercontent.com`. */
  issuer: string;
}

/**
 * Cosign keyless (FR-016), checked offline with `@sigstore/verify` against a pinned trusted
 * root. The signature is a Sigstore bundle, the JSON file that `cosign sign-blob --bundle`
 * writes. A detached `.sig` plus `.pem` pair is not enough. A bundle is accepted only when the
 * certificate chains to the trusted root, the transparency log entry is valid, the signature is
 * over exactly these artifact bytes, and the certificate's identity and issuer match the policy.
 */
export function cosignKeylessVerifier(options: CosignKeylessOptions): Verifier {
  const { identity, issuer } = options;
  if (!identity.startsWith("^") || !identity.endsWith("$")) throw new Error("identity must be an anchored pattern (^...$)");
  if (!issuer) throw new Error("issuer is required");
  let sigstore: SigstoreVerifier;
  try {
    const root = TrustedRoot.fromJSON(options.trustedRoot);
    // An empty root would reject everything anyway, but say why instead of "no matching certificate authority".
    if (!root.certificateAuthorities.length || !root.tlogs.length) throw new Error("it lists no certificate authority or no transparency log");
    sigstore = new SigstoreVerifier(toTrustMaterial(root));
  } catch (err) {
    throw new Error(`trusted root is not usable: ${(err as Error).message}`);
  }
  const subjectAlternativeName = new RegExp(identity);
  const refuse = (reason: string): VerifyResult => ({ ok: false, signer: null, reason });
  return {
    async verify(artifact, signature) {
      try {
        const bundle = bundleFromJSON(JSON.parse(Buffer.from(signature).toString("utf8")));
        // A DSSE envelope or public-key bundle would not bind these artifact bytes.
        if (!isBundleWithMessageSignature(bundle)) return refuse("signature is not a Sigstore message-signature bundle");
        const signer = sigstore.verify(toSignedEntity(bundle, Buffer.from(artifact)), { subjectAlternativeName, extensions: { issuer } });
        const name = signer.identity?.subjectAlternativeName;
        return name ? { ok: true, signer: name, reason: "" } : refuse("signature carries no certificate identity");
      } catch (err) {
        return refuse(`signature check failed: ${(err as Error).message}`);
      }
    },
  };
}

/**
 * The signer the feed repository's `release.yml` produces (cosign keyless through GitHub
 * Actions OIDC). Confirmed on 2026-12-10: the first signed release, v0.0.1-rc1, verified under
 * this default (certificate identity `.../release.yml@refs/tags/v0.0.1-rc1`, bundle v0.3 with a
 * messageSignature). Override with ZDH_FEED_IDENTITY and ZDH_FEED_ISSUER if it differs.
 */
export const DEFAULT_FEED_IDENTITY =
  "^https://github\\.com/exponen-agi/zero-day-hat-feed/\\.github/workflows/release\\.yml@refs/tags/v.*$";
export const DEFAULT_FEED_ISSUER = "https://token.actions.githubusercontent.com";

/**
 * The verifier the CLI and MCP server use. Policy comes from ZDH_FEED_IDENTITY (anchored regular
 * expression) and ZDH_FEED_ISSUER, defaulting to the feed repository's release workflow. The
 * trust root is the pinned one unless ZDH_FEED_TRUSTED_ROOT names another file (a private
 * Sigstore deployment). A bad setting throws: no feed is ever checked under a policy the user
 * did not mean.
 */
export function feedVerifierFromEnv(env: Record<string, string | undefined> = process.env): Verifier {
  const file = env.ZDH_FEED_TRUSTED_ROOT;
  let trustedRoot: unknown;
  try {
    trustedRoot = file ? JSON.parse(readFileSync(file, "utf8")) : pinnedTrustedRoot();
  } catch (err) {
    throw new Error(`trusted root ${file ?? "(pinned)"} cannot be read: ${(err as Error).message}`);
  }
  return cosignKeylessVerifier({
    trustedRoot,
    identity: env.ZDH_FEED_IDENTITY || DEFAULT_FEED_IDENTITY,
    issuer: env.ZDH_FEED_ISSUER || DEFAULT_FEED_ISSUER,
  });
}
