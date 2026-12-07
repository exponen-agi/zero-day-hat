import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createFakeProvider, type TriageProvider } from "@zero-day-hat/engine";
import { runTriageEval, type TriageCase } from "../src/triage.ts";

const dataset = JSON.parse(readFileSync(new URL("../../../evals/triage.json", import.meta.url), "utf8")) as { threshold: number; cases: TriageCase[] };

test("the triage dataset passes its threshold offline with the fake provider", async () => {
  const report = await runTriageEval(dataset.cases, createFakeProvider());
  assert.deepEqual(report.failures, []);
  assert.equal(report.pass_rate, 1);
  assert.ok((report.pass_rate ?? 0) >= dataset.threshold);
  assert.equal(report.total, dataset.cases.length);
});

test("the dataset can fail: a provider that always says normal misses the labelled priorities", async () => {
  const lazy: TriageProvider = {
    name: "lazy",
    model: "lazy",
    complete: async () => ({ text: JSON.stringify({ priority: "normal", factors: [], explanation: "example-package needs a look." }), usage: { input_tokens: 1, output_tokens: 1 } }),
  };
  const report = await runTriageEval(dataset.cases, lazy);
  assert.ok((report.pass_rate ?? 0) < dataset.threshold);
  assert.ok(report.failures.some((f) => f.id === "exploited-critical-used" && f.problems.some((p) => /priority/.test(p))));
});

test("an invalid reply, a thrown error and a dismissive explanation each fail the case", async () => {
  const one = [dataset.cases[0]!];
  const reply = (text: string): TriageProvider => ({ name: "t", model: "t", complete: async () => ({ text, usage: { input_tokens: 1, output_tokens: 1 } }) });
  const good = { priority: "urgent", factors: ["exploited_in_wild"], explanation: "example-package is exploited." };
  assert.equal((await runTriageEval(one, reply(JSON.stringify(good)))).pass_rate, 1);
  assert.equal((await runTriageEval(one, reply("nope"))).pass_rate, 0);
  assert.equal((await runTriageEval(one, reply(JSON.stringify({ ...good, explanation: "example-package: safe to ignore." })))).pass_rate, 0);
  const throwing: TriageProvider = { name: "t", model: "t", complete: async () => Promise.reject(new Error("boom")) };
  assert.equal((await runTriageEval(one, throwing)).pass_rate, 0);
});

test("an extra factor or a missing factor fails the exact-set scorer", async () => {
  const one = [dataset.cases[0]!];
  const reply = (factors: string[]): TriageProvider => ({ name: "t", model: "t", complete: async () => ({ text: JSON.stringify({ priority: "urgent", factors, explanation: "example-package." }), usage: { input_tokens: 1, output_tokens: 1 } }) });
  assert.equal((await runTriageEval(one, reply(["exploited_in_wild", "severity_critical"]))).pass_rate, 0);
  assert.equal((await runTriageEval(one, reply([]))).pass_rate, 0);
});
