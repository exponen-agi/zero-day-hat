import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
   * `signedBy` picks the identity, and `placeholder` writes "{}" instead of a real signature.
   */
  async function release(fixture = "feed-good", options: { signedBy?: string; placeholder?: boolean } = {}) {
    const dir = mkdtempSync(join(tmpdir(), "zdh-release-"));
    register(dir);
    cpSync(join(fixtures, fixture), dir, { recursive: true });
    const manifest = readFileSync(join(dir, "manifest.json"));
    const bundle = options.placeholder ? "{}" : await sigstore.signBlob(manifest, { identity: options.signedBy ?? SIGNER, issuer: ISSUER });
    writeFileSync(join(dir, "manifest.json.sigstore.json"), bundle);
    return dir;
  }
  return { env, release };
}
