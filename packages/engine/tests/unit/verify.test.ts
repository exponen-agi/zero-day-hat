import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { checkBundle, cosignKeylessVerifier, sha256Hex } from "../../src/feed/verify.ts";
import type { SigstoreVerify } from "../../src/feed/verify.ts";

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

const identity = "^https://example\\.com/workflow@refs/tags/v.*$";
const issuer = "https://issuer.example.com";

test("the cosign keyless adapter passes the artifact, the parsed Sigstore bundle and the identity policy", async () => {
  const calls: unknown[][] = [];
  const stub: SigstoreVerify = async (...args) => {
    calls.push(args);
    return { identity: { subjectAlternativeName: "https://example.com/workflow@refs/tags/v0.0.0" } };
  };
  const verifier = cosignKeylessVerifier({ verify: stub, identity, issuer });
  const r = await verifier.verify(good.manifest, text({ mediaType: "example" }));
  assert.deepEqual(r, { ok: true, signer: "https://example.com/workflow@refs/tags/v0.0.0", reason: "" });
  assert.deepEqual(calls, [
    [{ mediaType: "example" }, Buffer.from(good.manifest), { certificateIdentityURI: identity, certificateIssuer: issuer }],
  ]);
});

test("the adapter turns a Sigstore failure, a non-JSON signature or a missing identity into a refusal", async () => {
  const failing: SigstoreVerify = async () => {
    throw new Error("certificate identity error");
  };
  const failed = await cosignKeylessVerifier({ verify: failing, identity, issuer }).verify(good.manifest, text({}));
  assert.deepEqual(failed, { ok: false, signer: null, reason: "signature check failed: certificate identity error" });

  let called = false;
  const anonymous: SigstoreVerify = async () => {
    called = true;
    return {};
  };
  const verifier = cosignKeylessVerifier({ verify: anonymous, identity, issuer });
  const garbage = await verifier.verify(good.manifest, Buffer.from("not json"));
  assert.equal(garbage.ok, false);
  assert.equal(called, false);
  const noSigner = await verifier.verify(good.manifest, text({}));
  assert.equal(noSigner.ok, false);
  assert.match(noSigner.reason, /identity/);
});

test("the adapter refuses to be built without an anchored identity", () => {
  const stub: SigstoreVerify = async () => ({});
  assert.throws(() => cosignKeylessVerifier({ verify: stub, identity: "https://example.com/", issuer }), /anchored/);
  assert.throws(() => cosignKeylessVerifier({ verify: stub, identity, issuer: "" }), /issuer/);
});
