import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBundle } from "../../src/feed/verify.ts";
import { validator } from "../helpers/schema.ts";

/**
 * T027: the engine's reader and the schema agree with what the publisher really writes. This runs
 * the feed repo's own builder, so it needs a checkout of zero-day-hat-feed next to this repo (or
 * at ZDH_FEED_REPO) and python3. Without either it is skipped and says why, never passed.
 */
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const feedRepo = process.env.ZDH_FEED_REPO || resolve(repoRoot, "../zero-day-hat-feed");
const builder = join(feedRepo, "scripts", "build_bundle.py");
const exampleOverlay = join(feedRepo, "examples", "overlay.EXAMPLE-0001.yml");
const python = spawnSync("python3", ["--version"]);
const skip =
  python.error || python.status !== 0
    ? "python3 is not available, so the feed repo's build_bundle.py cannot run"
    : !existsSync(builder) || !existsSync(exampleOverlay)
      ? `no zero-day-hat-feed checkout at ${feedRepo}; set ZDH_FEED_REPO to one`
      : false;

test("a manifest built by the feed repo's build_bundle.py validates against the schema and passes checkBundle (T027)", { skip }, () => {
  const root = mkdtempSync(join(tmpdir(), "zdh-contract-"));
  try {
    const src = join(root, "src");
    const out = join(root, "out");
    mkdirSync(join(src, "overlays"), { recursive: true });
    mkdirSync(join(src, "rules"), { recursive: true });
    copyFileSync(exampleOverlay, join(src, "overlays", "example-0001.yml"));
    // Fake. A file outside overlays/ is listed with tier null.
    writeFileSync(join(src, "rules", "example-rule.yml"), "# EXAMPLE ONLY. Not a real rule.\nid: EXAMPLE-RULE-0001\n");
    const built = spawnSync(
      "python3",
      ["-I", builder, "--root", src, "--out", out, "--feed-version", "0.0.0",
        "--generated-at", "2026-11-07T00:00:00Z", "--source", "EXAMPLE=https://example.com/feed"],
      { encoding: "utf8" },
    );
    assert.equal(built.status, 0, built.stderr);

    // The release asset name that downloadFeed derives from feed_version.
    const bundle = readFileSync(join(out, "zero-day-hat-feed-0.0.0.tar.gz"));
    const manifestBytes = readFileSync(join(out, "manifest.json"));
    const manifest = JSON.parse(manifestBytes.toString("utf8"));

    const validate = validator("bundle-manifest.schema.json");
    assert.equal(validate(manifest), true, JSON.stringify(validate.errors, null, 2));
    // The schema is able to fail: the same manifest without bundle_sha256 is rejected.
    const { bundle_sha256: _, ...unhashed } = manifest;
    assert.equal(validate(unhashed), false);

    const checked = checkBundle(manifestBytes, bundle);
    assert.equal(checked.ok, true, checked.ok ? "" : checked.reason);
    if (!checked.ok) return;
    assert.deepEqual([...checked.files.keys()], ["overlays/example-0001.yml", "rules/example-rule.yml"]);
    assert.deepEqual(
      checked.manifest.files.map((f) => [f.path, f.tier]),
      [["overlays/example-0001.yml", "warm"], ["rules/example-rule.yml", null]],
    );
    assert.deepEqual(checked.manifest.tiers, { hot: 0, warm: 1, cold: 0 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
