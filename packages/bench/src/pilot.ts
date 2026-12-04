import type { Finding } from "@zero-day-hat/engine";

/**
 * Pilot-repo drop-rate measurement (FR-011, SC-002, SC-003). Joins person-made labels
 * (evals/pilot/labels.schema.json) to the engine's findings by finding ID and counts.
 * It prints measurements; the go or stop decision is made elsewhere (INTENT.md).
 */

export const LABELS = ["relevant", "safe_to_drop", "unsure"] as const;
export type Label = (typeof LABELS)[number];
const TOOLS = ["dependabot", "trivy", "grype", "osv_scanner"] as const;

export interface PilotLabels {
  $comment?: string;
  schema_version: 1;
  repo: { name: string; commit: string; lockfiles: string[] };
  baseline?: Partial<Record<(typeof TOOLS)[number], { version?: string; alerts: number; recorded_at?: string }>>;
  findings: { finding_id: string; labels: { by: string; label: Label; reason: string }[] }[];
}

/** The parts of a saved `zdh scan --json` (or `stage1 --json`) output the runner reads. */
export interface SavedScan {
  findings: Pick<Finding, "id" | "disposition" | "stages" | "reason">[];
}

export interface PilotReport {
  scan: { findings: number; surfaced: number; watch: number; dropped: number };
  /** SC-002. `rate` is null when nothing is labelled safe_to_drop. */
  safe_to_drop: { labelled: number; dropped: number; rate: number | null; dropped_at: { match: number; usage: number; exposure: number } };
  /** SC-003. Any drop here is a failure. */
  relevant: { labelled: number; dropped: number; dropped_ids: string[] };
  /** Includes the disagreements. */
  unsure: number;
  disagreements: { id: string; labels: { by: string; label: Label }[] }[];
  unlabelled: { id: string; disposition: Finding["disposition"] }[];
  /** Labels whose finding is not in the scan. Not counted above. */
  stale: { id: string; label: Label }[];
  sc003_failed: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown) => typeof v === "string" && v.trim() !== "";

function only(obj: Record<string, unknown>, keys: string[], where: string) {
  for (const k of Object.keys(obj)) if (!keys.includes(k)) throw new Error(`${where}: unknown field "${k}"`);
}

/** Checks the rules of labels.schema.json by hand. Throws with the first problem found. */
export function parseLabels(data: unknown): PilotLabels {
  if (!isObject(data)) throw new Error("labels file: not a JSON object");
  only(data, ["$comment", "schema_version", "repo", "baseline", "findings"], "labels file");
  if (data.schema_version !== 1) throw new Error(`schema_version must be 1, got ${JSON.stringify(data.schema_version)}`);

  const repo = data.repo;
  if (!isObject(repo)) throw new Error("repo: missing");
  only(repo, ["name", "commit", "lockfiles"], "repo");
  if (!text(repo.name)) throw new Error("repo.name: missing");
  if (typeof repo.commit !== "string" || !/^[0-9a-f]{7,40}$/.test(repo.commit)) throw new Error("repo.commit: must be a commit hash");
  if (!Array.isArray(repo.lockfiles) || repo.lockfiles.length === 0 || !repo.lockfiles.every(text)) {
    throw new Error("repo.lockfiles: must list at least one lockfile path");
  }

  if (data.baseline !== undefined) {
    if (!isObject(data.baseline)) throw new Error("baseline: must be an object");
    for (const [tool, entry] of Object.entries(data.baseline)) {
      const where = `baseline.${tool}`;
      if (!(TOOLS as readonly string[]).includes(tool)) throw new Error(`${where}: not one of ${TOOLS.join(", ")}`);
      if (!isObject(entry)) throw new Error(`${where}: must be an object`);
      only(entry, ["version", "alerts", "recorded_at"], where);
      if (!Number.isInteger(entry.alerts) || (entry.alerts as number) < 0) throw new Error(`${where}.alerts: must be a whole number, 0 or more`);
      if (entry.version !== undefined && !text(entry.version)) throw new Error(`${where}.version: must be a non-empty string`);
      if (entry.recorded_at !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(entry.recorded_at))) throw new Error(`${where}.recorded_at: must be a date (YYYY-MM-DD)`);
    }
  }

  if (!Array.isArray(data.findings)) throw new Error("findings: must be an array");
  const seen = new Set<string>();
  data.findings.forEach((f, i) => {
    const where = `findings[${i}]`;
    if (!isObject(f)) throw new Error(`${where}: must be an object`);
    only(f, ["finding_id", "labels"], where);
    if (!text(f.finding_id)) throw new Error(`${where}.finding_id: missing`);
    const fid = f.finding_id as string;
    if (seen.has(fid)) throw new Error(`${where}: ${fid} is labelled more than once`);
    seen.add(fid);
    if (!Array.isArray(f.labels) || f.labels.length !== 2) throw new Error(`${where} (${fid}): needs exactly two labellers`);
    f.labels.forEach((l, j) => {
      const lw = `${where}.labels[${j}]`;
      if (!isObject(l)) throw new Error(`${lw}: must be an object`);
      only(l, ["by", "label", "reason"], lw);
      if (!text(l.by)) throw new Error(`${lw}.by: missing`);
      if (!(LABELS as readonly unknown[]).includes(l.label)) throw new Error(`${lw}.label: must be one of ${LABELS.join(", ")}`);
      if (!text(l.reason)) throw new Error(`${lw}.reason: missing`);
    });
    if (f.labels[0].by === f.labels[1].by) throw new Error(`${where} (${fid}): the two labels must come from two different people`);
  });
  return data as unknown as PilotLabels;
}

/** Joins labels to findings by ID and counts. Two labellers who disagree make the finding unsure. */
export function runPilot(labels: PilotLabels, scan: SavedScan): PilotReport {
  const findings = new Map(scan.findings.map((f) => [f.id, f]));
  const labelled = new Set<string>();
  const count = (d: Finding["disposition"]) => scan.findings.filter((f) => f.disposition === d).length;
  const report: PilotReport = {
    scan: { findings: scan.findings.length, surfaced: count("surfaced"), watch: count("watch"), dropped: count("dropped") },
    safe_to_drop: { labelled: 0, dropped: 0, rate: null, dropped_at: { match: 0, usage: 0, exposure: 0 } },
    relevant: { labelled: 0, dropped: 0, dropped_ids: [] },
    unsure: 0,
    disagreements: [],
    unlabelled: [],
    stale: [],
    sc003_failed: false,
  };

  for (const { finding_id, labels: pair } of labels.findings) {
    const [a, b] = pair as [PilotLabels["findings"][number]["labels"][number], PilotLabels["findings"][number]["labels"][number]];
    const agreed = a.label === b.label;
    const label: Label = agreed ? a.label : "unsure";
    const finding = findings.get(finding_id);
    if (!finding) {
      report.stale.push({ id: finding_id, label });
      continue;
    }
    labelled.add(finding_id);
    if (!agreed) report.disagreements.push({ id: finding_id, labels: pair.map(({ by, label }) => ({ by, label })) });
    const dropped = finding.disposition === "dropped";
    if (label === "unsure") report.unsure++;
    else if (label === "relevant") {
      report.relevant.labelled++;
      if (dropped) {
        report.relevant.dropped++;
        report.relevant.dropped_ids.push(finding_id);
      }
    } else {
      report.safe_to_drop.labelled++;
      if (dropped) {
        report.safe_to_drop.dropped++;
        const stage = (["match", "usage", "exposure"] as const).find((s) => finding.stages[s].status === "drop");
        if (stage) report.safe_to_drop.dropped_at[stage]++;
      }
    }
  }

  for (const f of scan.findings) if (!labelled.has(f.id)) report.unlabelled.push({ id: f.id, disposition: f.disposition });
  const s = report.safe_to_drop;
  s.rate = s.labelled ? s.dropped / s.labelled : null;
  report.sc003_failed = report.relevant.dropped > 0;
  return report;
}

/** Plain-text report. Measurements only, plus the SC-003 verdict. */
export function formatPilot(labels: PilotLabels, report: PilotReport, findingReason: (id: string) => string): string[] {
  const { repo, baseline } = labels;
  const s = report.safe_to_drop;
  const pct = s.rate === null ? "no rate: nothing labelled safe_to_drop" : `${s.dropped}/${s.labelled}, ${Math.round(s.rate * 1000) / 10}%`;
  const byDisposition = (d: Finding["disposition"]) => report.unlabelled.filter((u) => u.disposition === d).length;
  const lines = [
    `pilot: ${repo.name} @ ${repo.commit.slice(0, 12)} (${repo.lockfiles.join(", ")})`,
    `  findings in scan: ${report.scan.findings} (surfaced ${report.scan.surfaced}, watch ${report.scan.watch}, dropped ${report.scan.dropped})`,
  ];
  const tools = Object.entries(baseline ?? {});
  if (tools.length) lines.push(`  baseline alerts: ${tools.map(([t, e]) => `${t}${e!.version ? ` ${e!.version}` : ""} ${e!.alerts}`).join(", ")}`);
  lines.push(
    `  labelled safe_to_drop: ${s.labelled}, dropped by the filter: ${s.dropped} (${pct}); dropped at match ${s.dropped_at.match}, usage ${s.dropped_at.usage}, exposure ${s.dropped_at.exposure}`,
    `  labelled relevant: ${report.relevant.labelled}, dropped by the filter: ${report.relevant.dropped}`,
    `  unsure: ${report.unsure} (${report.disagreements.length} from labeller disagreement)`,
    `  findings without a label: ${report.unlabelled.length} (surfaced ${byDisposition("surfaced")}, watch ${byDisposition("watch")}, dropped ${byDisposition("dropped")})`,
    `  labels whose finding is not in the scan: ${report.stale.length}`,
  );
  for (const d of report.disagreements) lines.push(`DISAGREE ${d.id}: ${d.labels.map((l) => `${l.by}=${l.label}`).join(", ")}`);
  for (const st of report.stale) lines.push(`STALE ${st.id} (label: ${st.label})`);
  for (const fid of report.relevant.dropped_ids) lines.push(`DROPPED-RELEVANT ${fid}: ${findingReason(fid)}`);
  lines.push(
    report.sc003_failed
      ? `SC-003: FAIL, ${report.relevant.dropped} finding(s) labelled relevant were dropped`
      : `SC-003: pass, 0 of ${report.relevant.labelled} finding(s) labelled relevant were dropped`,
    "SC-002: not judged here; it is judged on all pilot repos together against the target fixed before the run",
  );
  return lines;
}
