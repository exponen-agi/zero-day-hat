import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeFinding } from "../../src/findings.ts";
import type { Finding, OsvRecord, Overlay, Stage } from "../../src/types.ts";
import {
  buildTriageInput,
  buildTriagePrompt,
  cacheKey,
  createFakeProvider,
  PROMPT_VERSION,
  triageFindings,
  validateTriageOutput,
  type TriageProvider,
} from "../../src/llm/index.ts";

const read = (rel: string) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const advisory = read("../fixtures/osv.EXAMPLE-0001.json") as OsvRecord;
const overlay = read("../../../../schemas/examples/overlay.example.json") as Overlay;
const now = new Date("2026-11-19T00:00:00Z");
const pass: Stage = { status: "pass", reason: "inside the affected range" };
const drop: Stage = { status: "drop", reason: "outside the affected range" };
// The location is a file path. It must never reach a prompt.
const where = "services/secret-project/package-lock.json";
const surfaced = makeFinding(advisory, { ecosystem: "npm", name: "example-package", version: "1.2.3", location: where }, pass, now);
const dropped = makeFinding(advisory, { ecosystem: "npm", name: "example-package", version: "1.2.4", location: where }, drop, now);
const joined = { used: true, reviewed: true, overlay_id: "EXAMPLE-0001", usage: { status: "pass", reason: "imported in src/app.js" } as Stage, exposure: { status: "unknown", reason: "no user context" } as Stage, exploit_status: "poc_public" as const, feed_version: "0.0.0" };
const withOverlay = makeFinding(advisory, { ecosystem: "npm", name: "example-package", version: "1.2.3", location: where }, pass, now, joined);

const made: string[] = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "zdh-triage-"));
  made.push(d);
  return d;
};

/** A provider that records what it was sent and answers with `reply`. */
function recording(reply: (user: string) => string, usage = { input_tokens: 100, output_tokens: 40 }) {
  const calls: { system: string; user: string }[] = [];
  const provider: TriageProvider = {
    name: "test",
    model: "test-model",
    complete: async (req) => {
      calls.push({ system: req.system, user: req.user });
      return { text: reply(req.user), usage };
    },
  };
  return { provider, calls };
}
const validReply = JSON.stringify({ priority: "high", factors: ["severity_high"], explanation: "High severity advisory for this package." });

test("disabled by default: no provider call, no cache write, empty results, nothing thrown", async () => {
  const { provider, calls } = recording(() => validReply);
  const dir = tmp();
  for (const options of [{}, { provider, cacheDir: dir }, { enabled: false, provider, cacheDir: dir }]) {
    const run = await triageFindings([surfaced], options);
    assert.equal(run.enabled, false);
    assert.deepEqual(run.results, []);
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(readdirSync(dir), []);
});

test("enabled without a provider is disabled, with a reason, not an error", async () => {
  const run = await triageFindings([surfaced], { enabled: true });
  assert.equal(run.enabled, false);
  assert.match(run.note, /no provider/);
});

test("the input holds only structured fields: no file path, no reason text, no source text", () => {
  const input = buildTriageInput(withOverlay, overlay)!;
  const sent = JSON.stringify(input);
  assert.ok(!sent.includes("secret-project") && !sent.includes("package-lock") && !sent.includes("src/app.js") && !sent.includes("no user context"));
  assert.deepEqual(input.stages, { match: "pass", usage: "pass", exposure: "unknown" });
  assert.equal(input.exploit_status, "none_known");
  assert.equal(input.severity, "high");
  const prompt = buildTriagePrompt(input);
  assert.ok(prompt.user.includes("EXAMPLE-0001"));
  assert.ok(!(prompt.system + prompt.user).includes("secret-project"));
});

test("a dropped finding gets no input: only survivors are triaged", () => {
  assert.equal(buildTriageInput(dropped, null), null);
});

test("only surfaced and watch findings reach the provider; dropped ones never do", async () => {
  const { provider, calls } = recording(() => validReply);
  const run = await triageFindings([dropped, surfaced], { enabled: true, provider, cacheDir: tmp() });
  assert.equal(calls.length, 1);
  assert.deepEqual(run.results.map((r) => r.finding_id), [surfaced.id]);
});

test("triage never changes a finding: no disposition, reason or stage is touched", async () => {
  const before = JSON.parse(JSON.stringify([surfaced, dropped, withOverlay]));
  const { provider } = recording(() => validReply);
  await triageFindings([surfaced, dropped, withOverlay], { enabled: true, provider, cacheDir: tmp() });
  assert.deepEqual([surfaced, dropped, withOverlay], before);
});

test("a valid reply is returned as a hint and cached; the second run is a cache hit with no provider call", async () => {
  const { provider, calls } = recording(() => validReply);
  const cacheDir = tmp();
  const first = await triageFindings([withOverlay], { enabled: true, provider, cacheDir, overlayFor: () => overlay });
  assert.equal(first.results[0]!.status, "triaged");
  assert.equal(first.results[0]!.hint?.priority, "high");
  assert.equal(first.usage.calls, 1);
  const second = await triageFindings([withOverlay], { enabled: true, provider, cacheDir, overlayFor: () => overlay });
  assert.equal(second.results[0]!.status, "cached");
  assert.deepEqual(second.results[0]!.hint, first.results[0]!.hint);
  assert.equal(calls.length, 1);
  assert.equal(second.usage.cache_hits, 1);
});

test("the cache key changes with the overlay version, the prompt version and the facts", () => {
  const input = buildTriageInput(withOverlay, overlay)!;
  const base = cacheKey(input, overlay.updated);
  assert.notEqual(base, cacheKey(input, "2026-12-01"));
  assert.notEqual(base, cacheKey(input, overlay.updated, "triage-next"));
  assert.notEqual(base, cacheKey({ ...input, exploit_status: "exploited_in_wild" }, overlay.updated));
  assert.equal(base, cacheKey({ ...input }, overlay.updated));
  assert.ok(base.startsWith(`EXAMPLE-0001|${overlay.updated}|${PROMPT_VERSION}|`));
});

test("a newer overlay version is not served the old cached answer", async () => {
  const { provider, calls } = recording(() => validReply);
  const cacheDir = tmp();
  await triageFindings([withOverlay], { enabled: true, provider, cacheDir, overlayFor: () => overlay });
  await triageFindings([withOverlay], { enabled: true, provider, cacheDir, overlayFor: () => ({ ...overlay, updated: "2026-12-01" }) });
  assert.equal(calls.length, 2);
});

test("invalid replies are rejected and never cached or crash: not JSON, wrong enum, extra key, unsupported factor, URL in text", async () => {
  const bad = [
    "not json at all",
    JSON.stringify({ priority: "critical", factors: [], explanation: "x" }),
    JSON.stringify({ priority: "high", factors: [], explanation: "x", extra: 1 }),
    JSON.stringify({ priority: "high", factors: ["exploited_in_wild"], explanation: "Not supported by the input facts." }),
    JSON.stringify({ priority: "high", factors: ["severity_high"], explanation: "See https://evil.example/ for details." }),
    JSON.stringify({ priority: "high", factors: ["severity_high"], explanation: "y".repeat(500) }),
    "```json\n" + validReply + "\n```",
  ];
  for (const reply of bad) {
    const { provider } = recording(() => reply);
    const cacheDir = tmp();
    const run = await triageFindings([withOverlay], { enabled: true, provider, cacheDir, overlayFor: () => overlay });
    assert.equal(run.results[0]!.status, "unavailable", reply.slice(0, 30));
    assert.equal(run.results[0]!.hint, undefined);
    assert.match(run.results[0]!.note, /validation|JSON/);
    assert.deepEqual(readdirSync(cacheDir), [], "an invalid reply is not cached");
  }
});

test("a provider that throws falls back to no triage and the error text, which may hold a key, is not kept", async () => {
  const provider: TriageProvider = { name: "t", model: "m", complete: async () => Promise.reject(new Error("401 for key sk-SECRET")) };
  const run = await triageFindings([surfaced, withOverlay], { enabled: true, provider, cacheDir: tmp() });
  assert.deepEqual(run.results.map((r) => r.status), ["unavailable", "unavailable"]);
  assert.ok(!JSON.stringify(run).includes("sk-SECRET"));
});

test("a corrupt cache entry is a miss, not a crash", async () => {
  const { provider, calls } = recording(() => validReply);
  const cacheDir = tmp();
  await triageFindings([surfaced], { enabled: true, provider, cacheDir });
  const dir = join(cacheDir, "llm");
  for (const f of readdirSync(dir)) writeFileSync(join(dir, f), "{ nope");
  const run = await triageFindings([surfaced], { enabled: true, provider, cacheDir });
  assert.equal(run.results[0]!.status, "triaged");
  assert.equal(calls.length, 2);
});

test("a cache entry holding an output that no longer validates is a miss", async () => {
  const { provider, calls } = recording(() => validReply);
  const cacheDir = tmp();
  await triageFindings([surfaced], { enabled: true, provider, cacheDir });
  const dir = join(cacheDir, "llm");
  for (const f of readdirSync(dir)) {
    const entry = JSON.parse(readFileSync(join(dir, f), "utf8"));
    entry.output.priority = "banana";
    writeFileSync(join(dir, f), JSON.stringify(entry));
  }
  await triageFindings([surfaced], { enabled: true, provider, cacheDir });
  assert.equal(calls.length, 2);
});

test("the token budget caps a run: findings after the cap are unavailable and the provider is not called for them", async () => {
  const { provider, calls } = recording(() => validReply, { input_tokens: 400, output_tokens: 50 });
  const many: Finding[] = [1, 2, 3].map((n) => makeFinding(advisory, { ecosystem: "npm", name: `pkg-${n}`, version: "1.0.0" }, pass, now));
  const run = await triageFindings(many, { enabled: true, provider, cacheDir: tmp(), budget: { max_input_tokens: 900, max_output_tokens: 1000 } });
  assert.deepEqual(run.results.map((r) => r.status), ["triaged", "triaged", "unavailable"]);
  assert.match(run.results[2]!.note, /budget/);
  assert.equal(run.budget_exhausted, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(run.usage, { calls: 2, cache_hits: 0, input_tokens: 800, output_tokens: 100 });
});

test("a cache hit costs no budget", async () => {
  const { provider, calls } = recording(() => validReply, { input_tokens: 400, output_tokens: 50 });
  const cacheDir = tmp();
  await triageFindings([surfaced], { enabled: true, provider, cacheDir });
  const run = await triageFindings([surfaced], { enabled: true, provider, cacheDir, budget: { max_input_tokens: 1, max_output_tokens: 1 } });
  assert.equal(run.results[0]!.status, "cached");
  assert.equal(calls.length, 1);
});

test("spans use OpenTelemetry GenAI names, record token usage and carry no content or file path", async () => {
  const { provider } = recording(() => validReply, { input_tokens: 123, output_tokens: 45 });
  const seen: { name: string; attributes: Record<string, unknown> }[] = [];
  const run = await triageFindings([surfaced], { enabled: true, provider, cacheDir: tmp(), onSpan: (s) => seen.push(s) });
  assert.deepEqual(run.spans, seen);
  const span = seen[0]!;
  assert.equal(span.name, "chat test-model");
  assert.equal(span.attributes["gen_ai.operation.name"], "chat");
  assert.equal(span.attributes["gen_ai.provider.name"], "test");
  assert.equal(span.attributes["gen_ai.request.model"], "test-model");
  assert.equal(span.attributes["gen_ai.usage.input_tokens"], 123);
  assert.equal(span.attributes["gen_ai.usage.output_tokens"], 45);
  const text = JSON.stringify(span);
  assert.ok(!text.includes("secret-project") && !text.includes("gen_ai.input.messages") && !text.includes("gen_ai.output.messages"));
  for (const key of Object.keys(span.attributes)) assert.match(key, /^(gen_ai|zdh)\./);
});

test("validateTriageOutput accepts a good reply and reports the first problem of a bad one", () => {
  const input = buildTriageInput(withOverlay, overlay)!;
  assert.equal(validateTriageOutput(validReply, input).ok, true);
  const r = validateTriageOutput('{"priority":"high"}', input);
  assert.equal(r.ok, false);
});

test("the fake provider is deterministic and answers in the output schema", async () => {
  const fake = createFakeProvider();
  const input = buildTriageInput(withOverlay, overlay)!;
  const p = buildTriagePrompt(input);
  const a = await fake.complete({ ...p, max_output_tokens: 300 });
  const b = await fake.complete({ ...p, max_output_tokens: 300 });
  assert.deepEqual(a, b);
  assert.equal(validateTriageOutput(a.text, input).ok, true);
});
