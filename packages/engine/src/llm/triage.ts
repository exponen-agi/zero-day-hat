import { readCached, writeCached } from "./cache.ts";
import { buildTriageInput, buildTriagePrompt, cacheKey, MAX_OUTPUT_TOKENS, PROMPT_VERSION, validateTriageOutput } from "./prompt.ts";
import type { Finding } from "../types.ts";
import type { TraceSpan, TriageOptions, TriageResult, TriageRun } from "./types.ts";

/** Roughly four characters a token. Used only to stop before a call that would break the budget. */
const estimateTokens = (text: string) => Math.ceil(text.length / 4);

/**
 * Optional LLM triage of findings that survived every deterministic stage (T032, FR-009).
 *
 * Disabled unless `enabled` is true and a provider is given; then nothing runs, nothing is read
 * or written, and the result is empty. It only adds a priority hint and an explanation. It never
 * returns a changed finding, so it cannot drop one or change a disposition. It never throws:
 * a provider error, an invalid reply or an exhausted budget leaves that finding without a hint.
 */
export async function triageFindings(findings: readonly Finding[], options: TriageOptions = {}): Promise<TriageRun> {
  const run: TriageRun = {
    enabled: false,
    note: "LLM triage is off. Enable it explicitly and give a provider.",
    results: [],
    usage: { calls: 0, cache_hits: 0, input_tokens: 0, output_tokens: 0 },
    budget_exhausted: false,
    spans: [],
  };
  const provider = options.provider;
  if (options.enabled !== true) return run;
  if (!provider) return { ...run, note: "LLM triage was enabled but no provider was given, so it is off" };
  run.enabled = true;
  run.note = `LLM triage on (${provider.name}, prompt ${PROMPT_VERSION})`;

  for (const finding of findings) {
    const overlay = options.overlayFor?.(finding) ?? null;
    const input = buildTriageInput(finding, overlay);
    if (!input) continue; // dropped: never sent
    const unavailable = (note: string): TriageResult => ({ finding_id: finding.id, status: "unavailable", note });

    const key = cacheKey(input, input.overlay_updated);
    const cached = readCached(options.cacheDir, key, input);
    if (cached) {
      run.usage.cache_hits += 1;
      run.results.push({ finding_id: finding.id, status: "cached", hint: cached, note: `from the cache, prompt ${PROMPT_VERSION}` });
      continue;
    }

    const prompt = buildTriagePrompt(input);
    const budget = options.budget;
    if (budget && (run.usage.input_tokens + estimateTokens(prompt.system + prompt.user) > budget.max_input_tokens || run.usage.output_tokens + MAX_OUTPUT_TOKENS > budget.max_output_tokens)) {
      run.budget_exhausted = true;
      run.results.push(unavailable("not triaged: the token budget for this run is used up"));
      continue;
    }

    let response;
    try {
      response = await provider.complete({ ...prompt, max_output_tokens: MAX_OUTPUT_TOKENS });
    } catch (err) {
      // Only the error class is kept. A message from an HTTP client can echo a credential.
      run.results.push(unavailable(`not triaged: the provider call failed (${err instanceof Error ? err.name : "error"})`));
      continue;
    }
    const usage = {
      input_tokens: Number.isFinite(response.usage?.input_tokens) ? response.usage.input_tokens : 0,
      output_tokens: Number.isFinite(response.usage?.output_tokens) ? response.usage.output_tokens : 0,
    };
    run.usage.calls += 1;
    run.usage.input_tokens += usage.input_tokens;
    run.usage.output_tokens += usage.output_tokens;
    const span: TraceSpan = {
      name: `chat ${provider.model}`,
      attributes: {
        "gen_ai.operation.name": "chat",
        "gen_ai.provider.name": provider.name,
        "gen_ai.request.model": provider.model,
        "gen_ai.request.max_tokens": MAX_OUTPUT_TOKENS,
        "gen_ai.prompt.name": "zdh-triage",
        "gen_ai.prompt.version": PROMPT_VERSION,
        "gen_ai.usage.input_tokens": usage.input_tokens,
        "gen_ai.usage.output_tokens": usage.output_tokens,
        "zdh.advisory.id": input.advisory_id,
      },
    };
    run.spans.push(span);
    try {
      options.onSpan?.(span);
    } catch {
      // a broken exporter never fails a scan
    }

    const checked = validateTriageOutput(response.text, input);
    if (!checked.ok) {
      run.results.push(unavailable(`not triaged: the reply failed validation (${checked.problem})`));
      continue;
    }
    writeCached(options.cacheDir, key, checked.output, { provider: provider.name, model: provider.model });
    run.results.push({ finding_id: finding.id, status: "triaged", hint: checked.output, note: `triaged by ${provider.name} ${provider.model}, prompt ${PROMPT_VERSION}` });
  }
  return run;
}
