import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mockSigstore } from "./sigstore-mock.ts";

/*
 * Fixture feed releases signed by a fake Sigstore (see sigstore-mock.ts), for tests of the CLI and
 * the MCP server. `env` points the verifier at the fake trust root and the fake signer. This
 * proves the wiring and the logic, not that the real feed's signature verifies.
 */

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));
export const SIGNER = "https://github.com/example/feed/.github/workflows/release.yml@refs/tags/v0.0.0";
export const ISSUER = "https://token.actions.githubusercontent.com";

export async function signedReleases(register: (dir: string) => void) {
  const sigstore = await mockSigstore();
  const root = mkdtempSync(join(tmpdir(), "zdh-trust-"));
  register(root);
  const rootFile = join(root, "trusted_root.json");
  writeFileSync(rootFile, JSON.stringify(sigstore.trustedRoot));
  /** Environment for a verifier that trusts only the fake Sigstore and the fake signer. */
  const env = {
    ZDH_FEED_TRUSTED_ROOT: rootFile,
    ZDH_FEED_IDENTITY: "^https://github\\.com/example/feed/\\.github/workflows/release\\.yml@refs/tags/v.*$",
    ZDH_FEED_ISSUER: ISSUER,
  };
  /**
   * A release directory: a feed fixture with `manifest.json.sigstore.json` over its manifest.
   * `fixture` is a folder under tests/fixtures or an absolute path (see feedWithEditedOverlay).
   * `signedBy` picks the identity, and `placeholder` writes "{}" instead of a real signature.
   */
  async function release(fixture = "feed-good", options: { signedBy?: string; placeholder?: boolean } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "zdh-release-"));
    register(dir);
    cpSync(isAbsolute(fixture) ? fixture : join(fixtures, fixture), dir, { recursive: true });
    const manifest = readFileSync(join(dir, "manifest.json"));
    const bundle = options.placeholder ? "{}" : await sigstore.signBlob(manifest, { identity: options.signedBy ?? SIGNER, issuer: ISSUER });
    writeFileSync(join(dir, "manifest.json.sigstore.json"), bundle);
    return dir;
  }
  return { env, release };
}

/**
 * A copy of the feed-good fixture whose one overlay text went through `edit`, with the manifest
 * hashes and the bundle rebuilt to match. Returns the folder; sign it with release(folder).
 */
export function feedWithEditedOverlay(register: (dir: string) => void, edit: (yaml: string) => string): string {
  const out = mkdtempSync(join(tmpdir(), "zdh-feed-"));
  register(out);
  const work = mkdtempSync(join(tmpdir(), "zdh-feed-work-"));
  register(work);
  const good = join(fixtures, "feed-good");
  const manifest = JSON.parse(readFileSync(join(good, "manifest.json"), "utf8"));
  const extracted = spawnSync("tar", ["xzf", join(good, "zero-day-hat-feed-0.0.0.tar.gz"), "-C", work]);
  if (extracted.status !== 0) throw new Error(`tar x failed: ${extracted.stderr}`);
  mkdirSync(join(work, "overlays"), { recursive: true });
  const overlay = Buffer.from(edit(readFileSync(join(work, "overlays", "example-0001.yml"), "utf8")));
  writeFileSync(join(work, "overlays", "example-0001.yml"), overlay);
  const bundle = join(out, "zero-day-hat-feed-0.0.0.tar.gz");
  const packed = spawnSync("tar", ["czf", bundle, "-C", work, "overlays/example-0001.yml"]);
  if (packed.status !== 0) throw new Error(`tar c failed: ${packed.stderr}`);
  manifest.files[0].sha256 = createHash("sha256").update(overlay).digest("hex");
  manifest.files[0].bytes = overlay.length;
  manifest.bundle_sha256 = createHash("sha256").update(readFileSync(bundle)).digest("hex");
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
  return out;
}

/** The overlay of feed-good with its review removed: an LLM draft nobody has reviewed. */
export const unreviewedDraft = (yaml: string) =>
  yaml.replace("drafted_by: human", "drafted_by: llm").replace("reviewed_by: [example-reviewer]", "reviewed_by: []").replace("reviewed_on: 2026-11-07", "reviewed_on: null");
