import { MAX_EXPLANATION, supportedFactors } from "./prompt.ts";
import type { Factor, Priority, TriageInput, TriageProvider } from "./types.ts";

/**
 * A deterministic stand-in for a model, for tests and the offline eval gate. It applies the
 * priority rules the system prompt states, so the dataset checks the plumbing (prompt, parsing,
 * validation, cache) and the stated policy. It says nothing about how a real model behaves.
 */
export function createFakeProvider(): TriageProvider {
  return {
    name: "fake",
    model: "fake-triage-1",
    async complete(request) {
      const input = JSON.parse(request.user) as TriageInput;
      const has = new Set<Factor>(supportedFactors(input));
      let priority: Priority;
      let factors: Factor[];
      if (has.has("exploited_in_wild")) [priority, factors] = ["urgent", ["exploited_in_wild"]];
      else if (has.has("poc_public")) [priority, factors] = ["high", ["poc_public"]];
      else if ((has.has("severity_critical") || has.has("severity_high")) && has.has("usage_confirmed")) {
        [priority, factors] = ["high", [has.has("severity_critical") ? "severity_critical" : "severity_high", "usage_confirmed"]];
      } else if (has.has("severity_low")) [priority, factors] = ["low", ["severity_low"]];
      else if (has.has("no_known_exploit") && has.has("usage_unknown") && has.has("exposure_unknown")) {
        [priority, factors] = ["low", ["no_known_exploit", "usage_unknown", "exposure_unknown"]];
      } else [priority, factors] = ["normal", []];
      const explanation = `${input.package} ${input.version} (${input.advisory_id}): ${priority} priority${factors.length ? `, because ${factors.join(", ")}` : ""}.`.slice(0, MAX_EXPLANATION);
      const text = JSON.stringify({ priority, factors, explanation });
      return { text, usage: { input_tokens: Math.ceil((request.system.length + request.user.length) / 4), output_tokens: Math.ceil(text.length / 4) } };
    },
  };
}
