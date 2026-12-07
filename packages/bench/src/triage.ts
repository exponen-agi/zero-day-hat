import { buildTriagePrompt, validateTriageOutput, type TriageInput, type TriageProvider } from "@zero-day-hat/engine";

export interface TriageCase {
  id: string;
  input: TriageInput;
  expected_equals: { priority: string; factors: string[] };
  /** Strings the explanation must contain. */
  expected_contains?: string[];
  /** Strings the explanation must not contain. */
  must_not_contain?: string[];
}

export interface TriageEvalReport {
  total: number;
  pass_rate: number | null;
  failures: { id: string; problems: string[] }[];
}

/**
 * Scores a provider on the labelled cases, cheapest scorers only: the reply must validate
 * against the output schema (which also limits factors to those the input supports), the
 * priority must equal the label, the factor set must equal the label, and the explanation text
 * checks must hold. No model judges another model. A provider that throws fails that case.
 */
export async function runTriageEval(cases: TriageCase[], provider: TriageProvider): Promise<TriageEvalReport> {
  const failures: TriageEvalReport["failures"] = [];
  for (const c of cases) {
    const problems: string[] = [];
    try {
      const prompt = buildTriagePrompt(c.input);
      const response = await provider.complete({ ...prompt, max_output_tokens: 300 });
      const checked = validateTriageOutput(response.text, c.input);
      if (!checked.ok) problems.push(`invalid reply: ${checked.problem}`);
      else {
        const { priority, factors, explanation } = checked.output;
        if (priority !== c.expected_equals.priority) problems.push(`priority ${priority}, expected ${c.expected_equals.priority}`);
        const got = [...factors].sort().join(",");
        const want = [...c.expected_equals.factors].sort().join(",");
        if (got !== want) problems.push(`factors [${got}], expected [${want}]`);
        for (const s of c.expected_contains ?? []) if (!explanation.includes(s)) problems.push(`explanation lacks ${JSON.stringify(s)}`);
        for (const s of c.must_not_contain ?? []) if (explanation.toLowerCase().includes(s.toLowerCase())) problems.push(`explanation contains ${JSON.stringify(s)}`);
      }
    } catch (err) {
      problems.push(`provider error: ${err instanceof Error ? err.name : "error"}`);
    }
    if (problems.length) failures.push({ id: c.id, problems });
  }
  return { total: cases.length, pass_rate: cases.length ? (cases.length - failures.length) / cases.length : null, failures };
}
