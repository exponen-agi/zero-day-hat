import { makeFinding, matchAdvisory, supportsEcosystem, type OsvClient } from "@zero-day-hat/engine";

export interface ReplayCase {
  id: string;
  input: { advisory_id: string; ecosystem: string; package: string; version: string };
  expected_equals: "surfaced" | "dropped" | "watch";
}

export interface ReplayReport {
  total: number;
  /** Cases the engine actually ran. Unsupported ecosystems and lookup errors are not in here. */
  evaluated: number;
  surfaced: { expected: number; correct: number };
  dropped: { expected: number; correct: number };
  /** Correct dispositions over evaluated cases. Null when nothing was evaluated. */
  pass_rate: number | null;
  /** Vulnerable cases the engine did not surface. Any entry is a failure under the kill criteria. */
  missed_surfaced: string[];
  unsupported: string[];
  errors: { id: string; error: string }[];
  results: { id: string; expected: string; actual: string; ok: boolean; reason: string }[];
}

/** Runs each case through stage 1 against the upstream advisory and compares dispositions. */
export async function runReplay(cases: ReplayCase[], osv: Pick<OsvClient, "getVuln">): Promise<ReplayReport> {
  const report: ReplayReport = {
    total: cases.length,
    evaluated: 0,
    surfaced: { expected: 0, correct: 0 },
    dropped: { expected: 0, correct: 0 },
    pass_rate: null,
    missed_surfaced: [],
    unsupported: [],
    errors: [],
    results: [],
  };
  for (const c of cases) {
    const { advisory_id, ecosystem, package: name, version } = c.input;
    if (!supportsEcosystem(ecosystem)) {
      report.unsupported.push(c.id);
      continue;
    }
    let finding;
    try {
      const subject = { ecosystem, name, version };
      const { record } = await osv.getVuln(advisory_id);
      finding = makeFinding(record, subject, matchAdvisory(subject, record));
    } catch (err) {
      report.errors.push({ id: c.id, error: (err as Error).message });
      continue;
    }
    const ok = finding.disposition === c.expected_equals;
    report.evaluated += 1;
    if (c.expected_equals !== "watch") {
      report[c.expected_equals].expected += 1;
      if (ok) report[c.expected_equals].correct += 1;
    }
    if (c.expected_equals === "surfaced" && !ok) report.missed_surfaced.push(c.id);
    report.results.push({ id: c.id, expected: c.expected_equals, actual: finding.disposition, ok, reason: finding.reason });
  }
  if (report.evaluated > 0) report.pass_rate = report.results.filter((r) => r.ok).length / report.evaluated;
  return report;
}

/** IDs and aliases of the advisories OSV lists for one exact package version. */
export type ListedByOsv = (ecosystem: string, name: string, version: string) => Promise<string[]>;

/**
 * Checks the dataset itself against OSV, independently of the engine's matcher: a `surfaced`
 * case must be listed by OSV for that version and a `dropped` case must not be.
 */
export async function verifyAgainstOsv(cases: ReplayCase[], listed: ListedByOsv) {
  const problems: { id: string; problem: string }[] = [];
  for (const c of cases) {
    const { advisory_id, ecosystem, package: name, version } = c.input;
    const present = (await listed(ecosystem, name, version)).includes(advisory_id);
    if (c.expected_equals === "surfaced" && !present) {
      problems.push({ id: c.id, problem: `OSV does not list ${advisory_id} for ${ecosystem} ${name} ${version}` });
    } else if (c.expected_equals === "dropped" && present) {
      problems.push({ id: c.id, problem: `OSV lists ${advisory_id} for ${ecosystem} ${name} ${version}, so it is not a control` });
    }
  }
  return problems;
}

export const osvQueryApi: ListedByOsv = async (ecosystem, name, version) => {
  const ids: string[] = [];
  let page_token: string | undefined;
  do {
    const res = await fetch("https://api.osv.dev/v1/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ package: { ecosystem, name }, version, ...(page_token ? { page_token } : {}) }),
    });
    if (!res.ok) throw new Error(`OSV query for ${ecosystem} ${name} ${version} returned HTTP ${res.status}`);
    const page = (await res.json()) as { vulns?: { id: string; aliases?: string[] }[]; next_page_token?: string };
    for (const v of page.vulns ?? []) ids.push(v.id, ...(v.aliases ?? []));
    page_token = page.next_page_token;
  } while (page_token);
  return ids;
};
