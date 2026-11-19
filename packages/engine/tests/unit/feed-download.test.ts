import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { downloadFeed, importFeed } from "../../src/feed/download.ts";
import { loadFeed } from "../../src/feed/load.ts";
import type { Verifier } from "../../src/feed/verify.ts";

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));
const BUNDLE = "zero-day-hat-feed-0.0.0.tar.gz";
const RELEASE = "https://github.com/exponen-agi/zero-day-hat-feed/releases/download/v0.0.0/";
const LATEST = "https://github.com/exponen-agi/zero-day-hat-feed/releases/latest/download/";
const signed: Verifier = { verify: async () => ({ ok: true, signer: "stub-signer", reason: "" }) };

/** The three release assets of a fixture, as the release workflow would attach them. */
function assets(fixture: string): Record<string, Buffer> {
  return {
    "manifest.json": readFileSync(join(fixtures, fixture, "manifest.json")),
    "manifest.json.sigstore.json": Buffer.from("{}"),
    [BUNDLE]: readFileSync(join(fixtures, fixture, BUNDLE)),
  };
}

/** A stub fetch that serves `files` at the release URL and records every request. No network. */
function server(files: Record<string, Buffer>, route: (url: string) => Response | undefined = () => undefined) {
  const calls: { url: string; redirect: string | undefined }[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, redirect: init?.redirect });
    const routed = route(url);
    if (routed) return routed;
    const name = url.startsWith(RELEASE) ? url.slice(RELEASE.length) : undefined;
    const body = name === undefined ? undefined : files[name];
    return body ? new Response(new Uint8Array(body)) : new Response("Not Found", { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, calls };
}

const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

function setup() {
  const root = mkdtempSync(join(tmpdir(), "zdh-download-"));
  return { root, dest: join(root, "candidate"), done: () => rmSync(root, { recursive: true }) };
}

const load = (candidateDir: string, cacheDir: string) =>
  loadFeed({ candidateDir, cacheDir, verifier: signed, maxAgeHours: 48, engineVersion: "0.0.0", now: new Date("2026-11-07T03:00:00Z") });

test("downloads exactly the three release assets of a tag into a candidate that loadFeed verifies (T040)", async () => {
  const s = setup();
  try {
    const { fetch, calls } = server(assets("feed-good"));
    const r = await downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch });
    assert.deepEqual(r, { candidateDir: s.dest, feedVersion: "0.0.0", files: ["manifest.json", "manifest.json.sigstore.json", BUNDLE] });
    assert.deepEqual(
      calls.map((c) => c.url),
      [`${RELEASE}manifest.json`, `${RELEASE}manifest.json.sigstore.json`, `${RELEASE}${BUNDLE}`],
    );
    // Redirects are followed by hand, so every hop is checked.
    assert.ok(calls.every((c) => c.redirect === "manual"));
    assert.deepEqual(readdirSync(s.dest).sort(), ["manifest.json", "manifest.json.sigstore.json", BUNDLE]);
    const loaded = await load(r.candidateDir, join(s.root, "cache"));
    assert.equal(loaded.status.signature_verified, true);
    assert.equal(loaded.status.failure, null);
    assert.equal(loaded.status.version, "0.0.0");
  } finally {
    s.done();
  }
});

test("latest follows GitHub's redirects to the tag and on to the asset host", async () => {
  const s = setup();
  try {
    const files = assets("feed-good");
    const { fetch, calls } = server(files, (url) => {
      if (url.startsWith(LATEST)) return redirect(`${RELEASE}${url.slice(LATEST.length)}`);
      if (url.startsWith(RELEASE)) return redirect(`https://release-assets.githubusercontent.com/asset/${url.slice(RELEASE.length)}?sig=x`);
      const asset = /^https:\/\/release-assets\.githubusercontent\.com\/asset\/([^?]+)/.exec(url)?.[1];
      return asset ? new Response(new Uint8Array(files[asset]!)) : undefined;
    });
    const r = await downloadFeed({ tag: "latest", destDir: s.dest, fetch });
    assert.equal(r.feedVersion, "0.0.0");
    assert.equal(calls[0]!.url, `${LATEST}manifest.json`);
    assert.equal(calls.length, 9);
    assert.equal((await load(r.candidateDir, join(s.root, "cache"))).status.version, "0.0.0");
  } finally {
    s.done();
  }
});

test("a redirect off GitHub, to plain http, or out of the feed repo's releases is refused and nothing is written", async () => {
  for (const location of [
    "https://evil.example.com/manifest.json",
    "http://github.com/exponen-agi/zero-day-hat-feed/releases/download/v0.0.0/manifest.json",
    "https://github.com/someone-else/zero-day-hat-feed/releases/download/v0.0.0/manifest.json",
    "https://objects.githubusercontent.com.evil.example.com/x",
  ]) {
    const s = setup();
    try {
      const { fetch } = server(assets("feed-good"), (url) => (url.endsWith("manifest.json") && url.startsWith(RELEASE) ? redirect(location) : undefined));
      await assert.rejects(downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch }), /not allowed/, location);
      assert.equal(existsSync(s.dest), false, location);
    } finally {
      s.done();
    }
  }
});

test("redirect loops are cut off", async () => {
  const s = setup();
  try {
    const { fetch } = server({}, (url) => redirect(url));
    await assert.rejects(downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch }), /redirects/);
  } finally {
    s.done();
  }
});

test("an oversized asset is refused, by its Content-Length or while it streams", async () => {
  const s = setup();
  try {
    const big = assets("feed-good");
    const declared = server(big, (url) =>
      url === `${RELEASE}${BUNDLE}` ? new Response("x", { headers: { "content-length": String(17 * 1024 * 1024) } }) : undefined,
    );
    await assert.rejects(downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch: declared.fetch }), new RegExp(`${BUNDLE}.*larger than`));
    const chunk = new Uint8Array(1024 * 1024);
    const streamed = server(big, (url) => {
      if (url !== `${RELEASE}manifest.json.sigstore.json`) return undefined;
      let sent = 0;
      return new Response(new ReadableStream({ pull: (c) => (sent++ < 4 ? c.enqueue(chunk) : c.close()) }));
    });
    await assert.rejects(downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch: streamed.fetch }), /manifest\.json\.sigstore\.json.*larger than/);
    assert.equal(existsSync(s.dest), false);
  } finally {
    s.done();
  }
});

test("a missing asset names the asset and the HTTP status", async () => {
  const s = setup();
  try {
    const files = assets("feed-good");
    delete files["manifest.json.sigstore.json"];
    const { fetch } = server(files);
    await assert.rejects(downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch }), /manifest\.json\.sigstore\.json.*HTTP 404/);
    assert.equal(existsSync(s.dest), false);
  } finally {
    s.done();
  }
});

test("a manifest for another version than the tag, or with an unsafe feed_version, is refused", async () => {
  const s = setup();
  try {
    const { fetch } = server(assets("feed-good"), (url) => (url.includes("/v0.0.9/") ? redirect(url.replace("/v0.0.9/", "/v0.0.0/")) : undefined));
    await assert.rejects(downloadFeed({ tag: "v0.0.9", destDir: s.dest, fetch }), /feed_version 0\.0\.0.*v0\.0\.9/);
    for (const feed_version of ["../../evil", "a/b", "", 7]) {
      const files = assets("feed-good");
      files["manifest.json"] = Buffer.from(JSON.stringify({ ...JSON.parse(files["manifest.json"]!.toString()), feed_version }));
      const bad = server(files, (url) => (url.startsWith(LATEST) ? redirect(`${RELEASE}${url.slice(LATEST.length)}`) : undefined));
      await assert.rejects(downloadFeed({ tag: "latest", destDir: s.dest, fetch: bad.fetch }), /feed_version/, String(feed_version));
    }
    assert.equal(existsSync(s.dest), false);
  } finally {
    s.done();
  }
});

test("a bad repo or tag is refused before any request, and so is a destination that is not empty", async () => {
  const s = setup();
  try {
    const { fetch, calls } = server(assets("feed-good"));
    await assert.rejects(downloadFeed({ repo: "a/b/c", tag: "v0.0.0", destDir: s.dest, fetch }), /repo/);
    await assert.rejects(downloadFeed({ repo: "../x", tag: "v0.0.0", destDir: s.dest, fetch }), /repo/);
    await assert.rejects(downloadFeed({ tag: "../v0.0.0", destDir: s.dest, fetch }), /tag/);
    await assert.rejects(downloadFeed({ tag: "v0.0.0?x=1", destDir: s.dest, fetch }), /tag/);
    mkdirSync(s.dest);
    writeFileSync(join(s.dest, "old.tar.gz"), "x");
    await assert.rejects(downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch }), /not empty/);
    assert.equal(calls.length, 0);
  } finally {
    s.done();
  }
});

test("downloading never makes a feed trusted: a tampered release downloads, then loadFeed refuses it", async () => {
  const s = setup();
  try {
    const { fetch } = server(assets("feed-tampered"));
    const r = await downloadFeed({ tag: "v0.0.0", destDir: s.dest, fetch });
    const loaded = await load(r.candidateDir, join(s.root, "cache"));
    assert.match(loaded.status.failure!, /refused/);
    assert.equal(loaded.files.size, 0);
  } finally {
    s.done();
  }
});

test("importFeed copies the same three files from a user's directory, and nothing else (air-gapped path)", async () => {
  const s = setup();
  try {
    const from = join(s.root, "usb");
    cpSync(join(fixtures, "feed-good"), from, { recursive: true }); // also holds a README.md
    writeFileSync(join(from, "manifest.json.sigstore.json"), "{}");
    writeFileSync(join(from, "zero-day-hat-feed-0.0.1.tar.gz"), "another release");
    const r = importFeed(from, s.dest);
    assert.deepEqual(r, { candidateDir: s.dest, feedVersion: "0.0.0", files: ["manifest.json", "manifest.json.sigstore.json", BUNDLE] });
    assert.deepEqual(readdirSync(s.dest).sort(), ["manifest.json", "manifest.json.sigstore.json", BUNDLE]);
    assert.equal((await load(r.candidateDir, join(s.root, "cache"))).status.version, "0.0.0");
  } finally {
    s.done();
  }
});

test("importFeed refuses a directory missing a file, an unsafe feed_version and a non-empty destination", () => {
  const s = setup();
  try {
    const from = join(s.root, "usb");
    cpSync(join(fixtures, "feed-good"), from, { recursive: true });
    assert.throws(() => importFeed(from, s.dest), /manifest\.json\.sigstore\.json/);
    writeFileSync(join(from, "manifest.json.sigstore.json"), "{}");
    rmSync(join(from, BUNDLE));
    assert.throws(() => importFeed(from, s.dest), new RegExp(BUNDLE.replaceAll(".", "\\.")));
    const m = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8"));
    writeFileSync(join(from, "manifest.json"), JSON.stringify({ ...m, feed_version: "../evil" }));
    assert.throws(() => importFeed(from, s.dest), /feed_version/);
    assert.equal(existsSync(s.dest), false);
    mkdirSync(s.dest);
    writeFileSync(join(s.dest, "x"), "x");
    assert.throws(() => importFeed(join(fixtures, "feed-good"), s.dest), /not empty/);
  } finally {
    s.done();
  }
});
