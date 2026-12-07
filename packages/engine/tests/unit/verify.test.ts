import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { checkBundle, cosignKeylessVerifier, feedVerifierFromEnv, pinnedTrustedRoot, sha256Hex } from "../../src/feed/verify.ts";
import { mockSigstore } from "../helpers/sigstore-mock.ts";

const BUNDLE = "zero-day-hat-feed-0.0.0.tar.gz";
const fixture = (dir: string, file: string) => readFileSync(new URL(`../fixtures/${dir}/${file}`, import.meta.url));
const good = { manifest: fixture("feed-good", "manifest.json"), bundle: fixture("feed-good", BUNDLE) };
const text = (obj: unknown) => Buffer.from(JSON.stringify(obj));

function refused(manifest: Uint8Array, bundle: Uint8Array): string {
  const r = checkBundle(manifest, bundle);
  assert.equal(r.ok, false);
  return r.ok ? "" : r.reason;
}

/** One tar entry in the layout the feed builder writes, wrapped as a bundle with a matching manifest. */
function bundleWith(name: string, typeflag: string, listed = name) {
  const data = Buffer.from("tier: warm\n");
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(data.length.toString(8).padStart(11, "0"), 124);
  header.write(typeflag, 156);
  header.write("ustar\0" + "00", 257);
  const body = Buffer.alloc(512);
  data.copy(body);
  const bundle = gzipSync(Buffer.concat([header, body, Buffer.alloc(1024)]));
  const manifest = {
    ...JSON.parse(good.manifest.toString()),
    files: [{ path: listed, sha256: sha256Hex(data), bytes: data.length, tier: null }],
    bundle_sha256: sha256Hex(bundle),
  };
  return { manifest: text(manifest), bundle };
}

test("a bundle built by the feed's builder passes and yields its files", () => {
  const r = checkBundle(good.manifest, good.bundle);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.manifest.feed_version, "0.0.0");
  assert.deepEqual([...r.files.keys()], ["overlays/example-0001.yml"]);
  assert.match(Buffer.from(r.files.get("overlays/example-0001.yml")!).toString(), /^id: EXAMPLE-0001$/m);
});

test("a hand-built entry in the same layout passes, so the refusals below test one thing each", () => {
  const b = bundleWith("overlays/a.yml", "0");
  assert.equal(checkBundle(b.manifest, b.bundle).ok, true);
});

test("an altered file is refused and the reason names the file", () => {
  const reason = refused(fixture("feed-tampered", "manifest.json"), fixture("feed-tampered", BUNDLE));
  assert.match(reason, /overlays\/example-0001\.yml/);
  assert.match(reason, /sha256/);
});

test("a bundle that is not the one the manifest names is refused", () => {
  assert.match(refused(good.manifest, fixture("feed-tampered", BUNDLE)), /bundle_sha256/);
});

test("a manifest with a wrong bundle hash is refused", () => {
  const manifest = { ...JSON.parse(good.manifest.toString()), bundle_sha256: "0".repeat(64) };
  assert.match(refused(text(manifest), good.bundle), /bundle_sha256/);
});

test("a path-traversal entry is refused even when the manifest lists it", () => {
  const reason = refused(fixture("feed-traversal", "manifest.json"), fixture("feed-traversal", BUNDLE));
  assert.match(reason, /\.\.\/evil\.yml/);
  assert.match(reason, /unsafe path/);
});

test("absolute paths, links and unlisted entries are refused", () => {
  const abs = bundleWith("/etc/evil.yml", "0");
  assert.match(refused(abs.manifest, abs.bundle), /\/etc\/evil\.yml.*unsafe path/);
  const link = bundleWith("overlays/a.yml", "2");
  assert.match(refused(link.manifest, link.bundle), /overlays\/a\.yml.*not a regular file/);
  const extra = bundleWith("overlays/a.yml", "0", "overlays/b.yml");
  assert.match(refused(extra.manifest, extra.bundle), /overlays\/a\.yml.*not listed/);
});

test("a file the manifest lists but the bundle lacks is refused", () => {
  const m = JSON.parse(good.manifest.toString());
  m.files.push({ path: "overlays/missing.yml", sha256: "0".repeat(64), bytes: 0, tier: "warm" });
  assert.match(refused(text(m), good.bundle), /overlays\/missing\.yml.*missing/);
});

test("a manifest that is not JSON, or not schema version 1, is refused", () => {
  assert.match(refused(Buffer.from("not json"), good.bundle), /manifest/);
  const m = { ...JSON.parse(good.manifest.toString()), schema_version: 2 };
  assert.match(refused(text(m), good.bundle), /schema_version/);
});

/*
 * Signature checks against a fake Sigstore built by @sigstore/mock (see helpers/sigstore-mock.ts).
 * These prove the verification logic. They do not prove the real feed's signature verifies.
 */
const identity = "^https://github\\.com/example/feed/\\.github/workflows/release\\.yml@refs/tags/v.*$";
const signerIdentity = "https://github.com/example/feed/.github/workflows/release.yml@refs/tags/v0.1.0";
const issuer = "https://token.actions.githubusercontent.com";
const manifest = good.manifest;

async function fixtureSigstore() {
  const sigstore = await mockSigstore();
  const bundle = Buffer.from(await sigstore.signBlob(manifest, { identity: signerIdentity, issuer }));
  return { sigstore, bundle, verifier: cosignKeylessVerifier({ trustedRoot: sigstore.trustedRoot, identity, issuer }) };
}

test("a manifest signed by the expected identity and issuer is accepted, and the signer is reported", async () => {
  const { verifier, bundle } = await fixtureSigstore();
  assert.deepEqual(await verifier.verify(manifest, bundle), { ok: true, signer: signerIdentity, reason: "" });
});

test("a manifest changed after signing is refused", async () => {
  const { verifier, bundle } = await fixtureSigstore();
  const tampered = Buffer.concat([manifest, Buffer.from(" ")]);
  const r = await verifier.verify(tampered, bundle);
  assert.equal(r.ok, false);
  assert.equal(r.signer, null);
  assert.match(r.reason, /signature check failed/);
});

test("a signature from another workflow identity is refused, and the reason names both", async () => {
  const { sigstore, verifier } = await fixtureSigstore();
  const other = "https://github.com/attacker/feed/.github/workflows/release.yml@refs/tags/v0.1.0";
  const r = await verifier.verify(manifest, Buffer.from(await sigstore.signBlob(manifest, { identity: other, issuer })));
  assert.equal(r.ok, false);
  assert.match(r.reason, /certificate identity/);
  assert.match(r.reason, /attacker/);
});

test("a branch ref is refused when the policy names version tags", async () => {
  const { sigstore, verifier } = await fixtureSigstore();
  const branch = "https://github.com/example/feed/.github/workflows/release.yml@refs/heads/main";
  const r = await verifier.verify(manifest, Buffer.from(await sigstore.signBlob(manifest, { identity: branch, issuer })));
  assert.equal(r.ok, false);
});

test("a signature from another OIDC issuer is refused", async () => {
  const { sigstore, verifier } = await fixtureSigstore();
  const r = await verifier.verify(
    manifest,
    Buffer.from(await sigstore.signBlob(manifest, { identity: signerIdentity, issuer: "https://accounts.google.com" })),
  );
  assert.equal(r.ok, false);
  assert.match(r.reason, /issuer/);
});

test("a bundle from a Sigstore the verifier does not trust is refused", async () => {
  const { verifier } = await fixtureSigstore();
  const stranger = await mockSigstore();
  const r = await verifier.verify(manifest, Buffer.from(await stranger.signBlob(manifest, { identity: signerIdentity, issuer })));
  assert.equal(r.ok, false);
  assert.equal(r.signer, null);
});

test("an empty, non-JSON or non-bundle signature is refused", async () => {
  const { verifier } = await fixtureSigstore();
  for (const junk of ["", "not json", "{}", "[]", "null", JSON.stringify({ mediaType: "application/vnd.dev.sigstore.bundle+json;version=0.1" })]) {
    const r = await verifier.verify(manifest, Buffer.from(junk));
    assert.equal(r.ok, false, junk);
    assert.equal(r.signer, null);
    assert.notEqual(r.reason, "");
  }
});

test("a bundle that signs a DSSE envelope instead of the manifest bytes is refused", async () => {
  const { verifier, bundle } = await fixtureSigstore();
  const json = JSON.parse(bundle.toString());
  const { messageSignature, ...rest } = json;
  const payload = Buffer.from("something else").toString("base64");
  const dsse = { ...rest, dsseEnvelope: { payload, payloadType: "text/plain", signatures: [{ sig: messageSignature.signature, keyid: "" }] } };
  const r = await verifier.verify(manifest, Buffer.from(JSON.stringify(dsse)));
  assert.equal(r.ok, false);
});

test("the verifier refuses to be built without an anchored identity, an issuer or a trusted root", async () => {
  const { sigstore } = await fixtureSigstore();
  const trustedRoot = sigstore.trustedRoot;
  assert.throws(() => cosignKeylessVerifier({ trustedRoot, identity: "https://example.com/", issuer }), /anchored/);
  assert.throws(() => cosignKeylessVerifier({ trustedRoot, identity, issuer: "" }), /issuer/);
  assert.throws(() => cosignKeylessVerifier({ trustedRoot: {}, identity, issuer }), /trusted root/);
});

test("the pinned Sigstore trusted root is the file that the provenance note describes", () => {
  const root = pinnedTrustedRoot() as { certificateAuthorities: unknown[]; tlogs: unknown[]; ctlogs: unknown[] };
  assert.ok(root.certificateAuthorities.length > 0 && root.tlogs.length > 0 && root.ctlogs.length > 0);
  const file = readFileSync(new URL("../../trust/sigstore-trusted-root.json", import.meta.url));
  const note = readFileSync(new URL("../../trust/README.md", import.meta.url), "utf8");
  assert.ok(note.includes(sha256Hex(file)), "trust/README.md must record the sha256 of sigstore-trusted-root.json");
});

test("the default policy is the feed repository's release workflow on GitHub Actions, and is configurable", async () => {
  const sigstore = await mockSigstore();
  const real = "https://github.com/exponen-agi/zero-day-hat-feed/.github/workflows/release.yml@refs/tags/v0.1.0";
  const sign = async (id: string, iss = issuer) => Buffer.from(await sigstore.signBlob(manifest, { identity: id, issuer: iss }));
  const rootFile = mkdtempSync(join(tmpdir(), "zdh-root-"));
  const rootPath = join(rootFile, "root.json");
  writeFileSync(rootPath, JSON.stringify(sigstore.trustedRoot));
  try {
    const byDefault = feedVerifierFromEnv({ ZDH_FEED_TRUSTED_ROOT: rootPath });
    assert.equal((await byDefault.verify(manifest, await sign(real))).ok, true);
    assert.equal((await byDefault.verify(manifest, await sign(signerIdentity))).ok, false);
    assert.equal((await byDefault.verify(manifest, await sign(real, "https://accounts.google.com"))).ok, false);
    const custom = feedVerifierFromEnv({ ZDH_FEED_TRUSTED_ROOT: rootPath, ZDH_FEED_IDENTITY: identity, ZDH_FEED_ISSUER: issuer });
    assert.equal((await custom.verify(manifest, await sign(signerIdentity))).ok, true);
    assert.equal((await custom.verify(manifest, await sign(real))).ok, false);
    assert.throws(() => feedVerifierFromEnv({ ZDH_FEED_TRUSTED_ROOT: join(rootFile, "missing.json") }), /trusted root/);
  } finally {
    rmSync(rootFile, { recursive: true, force: true });
  }
});

test("with no environment overrides, the verifier uses the pinned root, so a mock-signed bundle is refused", async () => {
  const { bundle } = await fixtureSigstore();
  const r = await feedVerifierFromEnv({}).verify(manifest, bundle);
  assert.equal(r.ok, false);
});
