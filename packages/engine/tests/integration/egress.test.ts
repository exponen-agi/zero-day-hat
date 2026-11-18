import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createOsvClient } from "../../src/osv/client.ts";
import { scan } from "../../src/scan.ts";

// T010 / SC-006 / FR-008: with the LLM disabled, a scan talks to OSV and nothing else, and
// sends only the ecosystem and name of each package.

const repo = fileURLToPath(new URL("../fixtures/repo-example", import.meta.url));
const advisory = JSON.parse(readFileSync(new URL("../fixtures/osv.EXAMPLE-0001.json", import.meta.url), "utf8"));

test("scan calls only api.osv.dev, and each request body holds only ecosystem and package name", async () => {
  const cache = mkdtempSync(join(tmpdir(), "zdh-egress-"));
  const calls: { url: string; body: string }[] = [];
  const recordingFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, body: typeof init?.body === "string" ? init.body : "" });
    if (new URL(url).hostname !== "api.osv.dev") throw new Error(`egress to ${url} is not allowed`);
    const name = JSON.parse(String(init?.body ?? "{}")).package?.name;
    return new Response(JSON.stringify({ vulns: name === "example-package" ? [advisory] : [] }), { status: 200 });
  }) as typeof fetch;
  // Anything that reaches for the global fetch instead of the injected one is caught too.
  const realFetch = globalThis.fetch;
  globalThis.fetch = recordingFetch;
  try {
    const osv = createOsvClient({ cacheDir: cache, fetch: recordingFetch });
    const result = await scan({ path: repo, osv });
    assert.ok(result.findings.length > 0);
  } finally {
    globalThis.fetch = realFetch;
    rmSync(cache, { recursive: true, force: true });
  }

  assert.ok(calls.length > 0);
  assert.deepEqual([...new Set(calls.map((c) => new URL(c.url).hostname))], ["api.osv.dev"]);
  const files = ["package-lock.json", "requirements.txt", "services/api/poetry.lock"].map((f) => readFileSync(join(repo, f), "utf8"));
  for (const { body } of calls) {
    const parsed = JSON.parse(body);
    assert.deepEqual(Object.keys(parsed), ["package"], body);
    assert.deepEqual(Object.keys(parsed.package).sort(), ["ecosystem", "name"], body);
    // No versions, paths or file contents.
    assert.doesNotMatch(body, /\d+\.\d+|lock|requirements|\//, body);
    for (const text of files) assert.ok(!body.includes(text.slice(0, 40)));
  }
  assert.deepEqual(
    calls.map((c) => JSON.parse(c.body).package).map((p: { ecosystem: string; name: string }) => `${p.ecosystem}:${p.name}`).sort(),
    ["PyPI:example-linter", "PyPI:example-package", "PyPI:example-web", "npm:example-package", "npm:example-transitive"],
  );
});
