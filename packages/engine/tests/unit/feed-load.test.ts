import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadFeed } from "../../src/feed/load.ts";
import type { Verifier } from "../../src/feed/verify.ts";

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));
const signed: Verifier = { verify: async () => ({ ok: true, signer: "stub-signer", reason: "" }) };
const badSignature: Verifier = { verify: async () => ({ ok: false, signer: null, reason: "stub says no" }) };
/** Three hours after the fixtures' generated_at. */
const now = new Date("2026-11-07T03:00:00Z");

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zdh-feed-"));
  /** A downloaded release: the fixture's manifest and bundle, plus a signature file unless told otherwise. */
  const candidate = (fixture: string, sign = true) => {
    const dir = mkdtempSync(join(root, "candidate-"));
    cpSync(join(fixtures, fixture), dir, { recursive: true });
    if (sign) writeFileSync(join(dir, "manifest.json.sigstore.json"), "{}");
    return dir;
  };
  const load = (candidateDir: string | undefined, extra: { verifier?: Verifier; now?: Date; engineVersion?: string } = {}) =>
    loadFeed({ candidateDir, cacheDir: join(root, "cache"), verifier: signed, maxAgeHours: 48, now, engineVersion: "0.0.0", ...extra });
  return { candidate, load, cacheDir: join(root, "cache"), done: () => rmSync(root, { recursive: true }) };
}

test("a good signed bundle is loaded and feed_status shows it verified (US2 scenario 1)", async () => {
  const s = setup();
  try {
    const r = await s.load(s.candidate("feed-good"));
    assert.deepEqual(r.status, {
      version: "0.0.0",
      signature_verified: true,
      signer: "stub-signer",
      generated_at: "2026-11-07T00:00:00Z",
      age_hours: 3,
      tiers: { hot: 0, warm: 1, cold: 0 },
      min_engine_version: "0.0.0",
      engine_compatible: true,
      failure: null,
      warnings: [],
    });
    assert.deepEqual([...r.files.keys()], ["overlays/example-0001.yml"]);
    assert.equal(r.manifest?.feed_version, "0.0.0");
  } finally {
    s.done();
  }
});

test("the last verified bundle is served again when there is no new candidate, checked again offline", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    const r = await s.load(undefined);
    assert.equal(r.status.signature_verified, true);
    assert.equal(r.status.signer, "stub-signer");
    assert.equal(r.status.failure, null);
    assert.equal(r.files.size, 1);
  } finally {
    s.done();
  }
});

test("the stored bundle is verified again on every load, with the signature that was stored with it", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    const seen: Uint8Array[][] = [];
    const watching: Verifier = { verify: async (artifact, signature) => (seen.push([artifact, signature]), { ok: true, signer: "again", reason: "" }) };
    const r = await s.load(undefined, { verifier: watching });
    assert.equal(r.status.signer, "again");
    assert.equal(seen.length, 1);
    const dir = join(s.cacheDir, "feed", "verified");
    assert.deepEqual(seen[0]![0], readFileSync(join(dir, "manifest.json")));
    assert.deepEqual(seen[0]![1], readFileSync(join(dir, "manifest.json.sigstore.json")));
  } finally {
    s.done();
  }
});

test("a stored bundle whose signature no longer verifies is not used, and says why", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    const r = await s.load(undefined, { verifier: badSignature });
    assert.equal(r.status.signature_verified, false);
    assert.equal(r.status.version, null);
    assert.equal(r.files.size, 0);
    assert.equal(r.manifest, null);
    assert.match(r.status.failure!, /stored feed bundle refused: stub says no/);
  } finally {
    s.done();
  }
});

test("a stored bundle with no stored signature, as an older build wrote it, is not used", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    rmSync(join(s.cacheDir, "feed", "verified", "manifest.json.sigstore.json"));
    const r = await s.load(undefined);
    assert.equal(r.status.signature_verified, false);
    assert.equal(r.files.size, 0);
    assert.match(r.status.failure!, /stored feed bundle refused: .*no stored signature/);
  } finally {
    s.done();
  }
});

test("a stored manifest edited after storing fails the signature check, not just the hash check", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    // Verifier that, like a real one, accepts only the exact manifest bytes it saw at download.
    const original = readFileSync(join(s.cacheDir, "feed", "verified", "manifest.json"));
    const strict: Verifier = {
      verify: async (artifact) => (Buffer.compare(Buffer.from(artifact), original) === 0 ? { ok: true, signer: "stub-signer", reason: "" } : { ok: false, signer: null, reason: "manifest changed" }),
    };
    writeFileSync(join(s.cacheDir, "feed", "verified", "manifest.json"), original.toString().replace("0.0.0", "9.9.9"));
    const r = await s.load(undefined, { verifier: strict });
    assert.equal(r.status.signature_verified, false);
    assert.equal(r.files.size, 0);
  } finally {
    s.done();
  }
});

test("a tampered bundle is refused, the previous one is kept, and the failure is reported (US2 scenario 2)", async () => {
  const s = setup();
  try {
    const before = await s.load(s.candidate("feed-good"));
    const r = await s.load(s.candidate("feed-tampered"));
    assert.match(r.status.failure!, /refused.*overlays\/example-0001\.yml/);
    assert.equal(r.status.signature_verified, true);
    assert.deepEqual(r.files, before.files);
    assert.deepEqual((await s.load(undefined)).files, before.files);
  } finally {
    s.done();
  }
});

test("an unsigned bundle is refused without asking the verifier (SC-005)", async () => {
  const s = setup();
  try {
    let asked = false;
    const verifier: Verifier = { verify: async () => ((asked = true), { ok: true, signer: "stub-signer", reason: "" }) };
    const r = await s.load(s.candidate("feed-good", false), { verifier });
    assert.match(r.status.failure!, /unsigned/);
    assert.equal(asked, false);
    assert.equal(r.status.signature_verified, false);
    assert.equal(r.status.version, null);
    assert.equal(r.manifest, null);
    assert.equal(r.files.size, 0);
    assert.equal((await s.load(undefined)).files.size, 0);
  } finally {
    s.done();
  }
});

test("a bundle whose signature fails is refused with the verifier's reason", async () => {
  const s = setup();
  try {
    const r = await s.load(s.candidate("feed-good"), { verifier: badSignature });
    assert.match(r.status.failure!, /stub says no/);
    assert.equal(r.files.size, 0);
  } finally {
    s.done();
  }
});

test("the signature is checked over the manifest bytes, with the signature file's bytes", async () => {
  const s = setup();
  try {
    const dir = s.candidate("feed-good");
    const seen: Uint8Array[] = [];
    const verifier: Verifier = {
      verify: async (artifact, signature) => (seen.push(artifact, signature), { ok: true, signer: "stub-signer", reason: "" }),
    };
    await s.load(dir, { verifier });
    assert.deepEqual(Buffer.from(seen[0]!), readFileSync(join(dir, "manifest.json")));
    assert.equal(Buffer.from(seen[1]!).toString(), "{}");
  } finally {
    s.done();
  }
});

test("wrong manifest hash, path traversal and a missing bundle are refused", async () => {
  const s = setup();
  try {
    const wrong = s.candidate("feed-good");
    const m = JSON.parse(readFileSync(join(wrong, "manifest.json"), "utf8"));
    writeFileSync(join(wrong, "manifest.json"), JSON.stringify({ ...m, bundle_sha256: "0".repeat(64) }));
    assert.match((await s.load(wrong)).status.failure!, /bundle_sha256/);
    assert.match((await s.load(s.candidate("feed-traversal"))).status.failure!, /unsafe path/);
    const empty = s.candidate("feed-good");
    rmSync(join(empty, "zero-day-hat-feed-0.0.0.tar.gz"));
    assert.match((await s.load(empty)).status.failure!, /\.tar\.gz/);
    assert.equal((await s.load(undefined)).files.size, 0);
  } finally {
    s.done();
  }
});

test("a bundle that needs a newer engine is refused", async () => {
  const s = setup();
  try {
    const dir = s.candidate("feed-good");
    const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    writeFileSync(join(dir, "manifest.json"), JSON.stringify({ ...m, min_engine_version: "9.0.0" }));
    assert.match((await s.load(dir)).status.failure!, /engine 9\.0\.0/);
  } finally {
    s.done();
  }
});

test("a feed older than the maximum age carries a staleness warning (US2 scenario 3)", async () => {
  const s = setup();
  try {
    const dir = s.candidate("feed-good");
    assert.deepEqual((await s.load(dir, { now: new Date("2026-11-09T00:00:00Z") })).status.warnings, []);
    const r = await s.load(dir, { now: new Date("2026-11-09T12:00:00Z") });
    assert.equal(r.status.age_hours, 60);
    assert.equal(r.status.warnings.length, 1);
    assert.match(r.status.warnings[0]!, /60 hours old.*48/);
    assert.equal(r.files.size, 1);
  } finally {
    s.done();
  }
});

/** Rewrites manifest fields of a candidate. The stub verifier accepts any manifest, and checkBundle does not read these fields. */
function edit(dir: string, fields: Record<string, unknown>) {
  const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ ...m, ...fields }));
  return dir;
}

test("a candidate older than the verified feed is refused and the verified one is kept (rollback, T043)", async () => {
  const s = setup();
  try {
    const before = await s.load(s.candidate("feed-good"));
    const r = await s.load(edit(s.candidate("feed-other"), { generated_at: "2026-11-06T00:00:00Z" }));
    assert.match(r.status.failure!, /refused.*older than the verified feed 0\.0\.0/);
    assert.equal(r.status.version, "0.0.0");
    assert.equal(r.status.signature_verified, true);
    assert.deepEqual(r.files, before.files);
    const again = await s.load(undefined);
    assert.equal(again.status.version, "0.0.0");
    assert.deepEqual(again.files, before.files);
  } finally {
    s.done();
  }
});

test("a candidate with the same generated_at but another bundle or version is refused (T043)", async () => {
  const s = setup();
  try {
    const before = await s.load(s.candidate("feed-good"));
    // feed-other was built with the same generated_at as feed-good, from one changed line.
    const r = await s.load(s.candidate("feed-other"));
    assert.match(r.status.failure!, /refused.*same generated_at as the verified feed 0\.0\.0/);
    assert.deepEqual(r.files, before.files);
    const relabelled = await s.load(edit(s.candidate("feed-good"), { feed_version: "0.0.9" }));
    assert.match(relabelled.status.failure!, /same generated_at/);
    assert.equal(relabelled.status.version, "0.0.0");
  } finally {
    s.done();
  }
});

test("the verified feed offered again is a no-op, not a failure, and the store is not rewritten (T043)", async () => {
  const s = setup();
  try {
    const before = await s.load(s.candidate("feed-good"));
    const stored = join(s.cacheDir, "feed", "verified", "verified.json");
    const recorded = readFileSync(stored, "utf8");
    const r = await s.load(s.candidate("feed-good"), { now: new Date("2026-11-07T05:00:00Z") });
    assert.equal(r.status.failure, null);
    assert.equal(r.status.version, "0.0.0");
    assert.equal(r.status.age_hours, 5);
    assert.deepEqual(r.files, before.files);
    assert.equal(readFileSync(stored, "utf8"), recorded);
  } finally {
    s.done();
  }
});

test("a newer candidate replaces the verified feed, after which the old one is a rollback (T043)", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    const r = await s.load(edit(s.candidate("feed-other"), { generated_at: "2026-11-07T01:00:00Z" }));
    assert.equal(r.status.failure, null);
    assert.equal(r.status.version, "0.0.1");
    assert.equal(r.status.generated_at, "2026-11-07T01:00:00Z");
    const back = await s.load(s.candidate("feed-good"));
    assert.match(back.status.failure!, /older than the verified feed 0\.0\.1/);
    assert.equal(back.status.version, "0.0.1");
  } finally {
    s.done();
  }
});

test("a rollback check never runs before verification: an unsigned copy of the verified feed is still refused", async () => {
  const s = setup();
  try {
    await s.load(s.candidate("feed-good"));
    const r = await s.load(s.candidate("feed-good", false));
    assert.match(r.status.failure!, /unsigned/);
    assert.equal(r.status.version, "0.0.0");
  } finally {
    s.done();
  }
});
