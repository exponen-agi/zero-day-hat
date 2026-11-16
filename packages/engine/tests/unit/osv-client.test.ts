import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOsvClient } from "../../src/osv/client.ts";

const record = { id: "EXAMPLE-0001", affected: [] };

function setup(responder: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const cacheDir = mkdtempSync(join(tmpdir(), "zdh-osv-"));
  const calls: { url: string; body: unknown }[] = [];
  const fetchFn = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return responder(String(url), init);
  };
  return { cacheDir, calls, fetchFn: fetchFn as typeof fetch, done: () => rmSync(cacheDir, { recursive: true }) };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("getVuln fetches once, then serves from cache", async () => {
  const s = setup(() => json(record));
  try {
    const client = createOsvClient({ cacheDir: s.cacheDir, fetch: s.fetchFn });
    const a = await client.getVuln("EXAMPLE-0001");
    const b = await client.getVuln("EXAMPLE-0001");
    assert.deepEqual(a.record, record);
    assert.deepEqual(b.record, record);
    assert.equal(s.calls.length, 1);
    assert.match(s.calls[0]!.url, /\/v1\/vulns\/EXAMPLE-0001$/);
    assert.equal(b.stale, false);
  } finally {
    s.done();
  }
});

test("queryPackage sends only ecosystem and name, and follows pagination", async () => {
  const s = setup((_url, init) => {
    const body = JSON.parse(String(init!.body));
    return body.page_token
      ? json({ vulns: [{ id: "EXAMPLE-0002" }] })
      : json({ vulns: [record], next_page_token: "t1" });
  });
  try {
    const client = createOsvClient({ cacheDir: s.cacheDir, fetch: s.fetchFn });
    const r = await client.queryPackage("npm", "@example/scoped");
    assert.deepEqual(r.vulns.map((v) => v.id), ["EXAMPLE-0001", "EXAMPLE-0002"]);
    assert.deepEqual(s.calls[0]!.body, { package: { ecosystem: "npm", name: "@example/scoped" } });
    assert.deepEqual(s.calls[1]!.body, { package: { ecosystem: "npm", name: "@example/scoped" }, page_token: "t1" });
    await client.queryPackage("npm", "@example/scoped");
    assert.equal(s.calls.length, 2);
  } finally {
    s.done();
  }
});

test("an expired entry is refreshed; if the network fails the stale copy is used and flagged", async () => {
  let fail = false;
  const s = setup(() => {
    if (fail) throw new Error("network down");
    return json(record);
  });
  try {
    const client = createOsvClient({ cacheDir: s.cacheDir, fetch: s.fetchFn, maxAgeMs: -1 });
    await client.getVuln("EXAMPLE-0001");
    await client.getVuln("EXAMPLE-0001");
    assert.equal(s.calls.length, 2);
    fail = true;
    const r = await client.getVuln("EXAMPLE-0001");
    assert.deepEqual(r.record, record);
    assert.equal(r.stale, true);
  } finally {
    s.done();
  }
});

test("offline never calls the network; with no cache it fails with a clear error", async () => {
  const s = setup(() => json(record));
  try {
    await createOsvClient({ cacheDir: s.cacheDir, fetch: s.fetchFn }).getVuln("EXAMPLE-0001");
    const offline = createOsvClient({ cacheDir: s.cacheDir, fetch: s.fetchFn, offline: true, maxAgeMs: -1 });
    assert.deepEqual((await offline.getVuln("EXAMPLE-0001")).record, record);
    assert.equal(s.calls.length, 1);
    await assert.rejects(offline.getVuln("EXAMPLE-0009"), /EXAMPLE-0009.*no cached copy/);
  } finally {
    s.done();
  }
});

test("an HTTP error with no cache is reported, not treated as 'no advisories'", async () => {
  const s = setup(() => json({ message: "boom" }, 500));
  try {
    const client = createOsvClient({ cacheDir: s.cacheDir, fetch: s.fetchFn });
    await assert.rejects(client.queryPackage("npm", "example-package"), /HTTP 500/);
  } finally {
    s.done();
  }
});
