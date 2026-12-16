import { readFileSync } from "node:fs";
import { isAbsolute, posix, relative, resolve } from "node:path";
import semver from "semver";
import { cachedAdvisory } from "../explain.ts";
import { matchAdvisory } from "../stages/match.ts";
import type { Finding, OsvRecord, Overlay } from "../types.ts";
import { compareVersions, normalizeName } from "../versions.ts";

/** The propose_fix output of contracts/mcp-tools.md, plus `summary` (as in finding.proposed_fix). */
export interface FixProposal {
  finding_id: string;
  kind: "dependency_bump" | "config_change" | "patch" | "none";
  /** One plain sentence: what the change is, or why there is none. */
  summary: string;
  /** Unified diff text. Never applied. Empty when kind is none. */
  diff: string;
  test_plan: string[];
  mitigations: string[];
  requires_approval: true;
}

export interface ProposeFixOptions {
  /** The overlay joined to this finding, if known. Its mitigations are offered when no fix is known. */
  overlay?: Overlay | null;
  /**
   * The other surfaced findings of the same scan on the same installed copy, with their cached
   * advisory records (null when not cached). The target is then the lowest version that clears
   * all of them, when one exists. See relatedFindings.
   */
  related?: { finding: Finding; record: OsvRecord | null }[];
}

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"] as const;
// A plain version, optionally with ^ or ~. Anything else (ranges, tags, git URLs) is not edited.
const PLAIN_SPEC = /^([\^~]?)(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]*)?)$/;
const CONTEXT = 3;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The lowest `fixed` version above the installed one that is itself outside every affected
 * range of the advisory, compared by the ecosystem's own rules. Null when none is known.
 */
function fixedTarget(subject: Finding["subject"], record: OsvRecord, alsoClear: OsvRecord[] = []): string | null {
  const { ecosystem, name, version } = subject;
  const wanted = normalizeName(ecosystem, name);
  const fixed = new Set<string>();
  for (const r of [record, ...alsoClear]) {
    for (const entry of r.affected ?? []) {
      if (entry.package?.ecosystem !== ecosystem || normalizeName(ecosystem, entry.package.name) !== wanted) continue;
      for (const range of entry.ranges ?? []) {
        if (range.type === "GIT") continue; // commit hashes are not package versions
        for (const e of range.events) if (e.fixed !== undefined) fixed.add(e.fixed);
      }
    }
  }
  const above = [...fixed].filter((v) => (compareVersions(ecosystem, v, version) ?? 0) > 0);
  above.sort((a, b) => compareVersions(ecosystem, a, b) ?? 0);
  return above.find((v) => [record, ...alsoClear].every((r) => clears(subject, v, r))) ?? null;
}

const clears = ({ ecosystem, name }: Finding["subject"], version: string, record: OsvRecord) =>
  matchAdvisory({ ecosystem, name, version }, record).status === "drop";

/** A one-hunk unified diff that replaces line `at` of `lines`. */
function unifiedDiff(path: string, text: string, at: number, replacement: string): string {
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  const start = Math.max(0, at - CONTEXT);
  const end = Math.min(lines.length - 1, at + CONTEXT);
  const len = end - start + 1;
  const out = [`--- a/${path}`, `+++ b/${path}`, `@@ -${start + 1},${len} +${start + 1},${len} @@`];
  for (let i = start; i <= end; i++) {
    if (i === at) out.push(`-${lines[i]}`, `+${replacement}`);
    else out.push(` ${lines[i]}`);
  }
  if (end === lines.length - 1 && !text.endsWith("\n")) out.push("\\ No newline at end of file");
  return `${out.join("\n")}\n`;
}

/**
 * T031: propose_fix for dependency bumps. A dry run: it reads the advisory record it is given
 * and, for a direct npm dependency, the package.json next to the lockfile. It writes nothing,
 * runs no command, does not touch git and contacts no host (FR-007, constitution III).
 */
export function proposeFix(finding: Finding, repoPath: string, osvRecord: OsvRecord | null, options: ProposeFixOptions = {}): FixProposal {
  const { id: advisoryId } = finding.advisory;
  const { ecosystem, name, version, location } = finding.subject;
  const none = (summary: string, mitigations: string[], test_plan: string[] = []): FixProposal => ({
    finding_id: finding.id,
    kind: "none",
    summary,
    diff: "",
    test_plan,
    mitigations,
    requires_approval: true,
  });
  const overlay = options.overlay ?? null;
  const overlayMitigations = (overlay?.fix.mitigations ?? []).map((m) => `${m} (overlay ${overlay!.id})`);
  const noFixKnown = overlayMitigations.length ? overlayMitigations : [`No fixed version is known for ${advisoryId} in ${ecosystem} ${name}.`];

  if (osvRecord && osvRecord.id !== advisoryId) throw new Error(`advisory record ${osvRecord.id} does not belong to finding ${finding.id}`);
  if (osvRecord?.withdrawn) return none(`No fix is needed: ${advisoryId} was withdrawn upstream on ${osvRecord.withdrawn}.`, []);
  if (finding.disposition === "dropped") return none(`No fix is proposed for a dropped finding: ${finding.reason}`, []);
  if (!osvRecord) {
    return none(`The advisory record ${advisoryId} is not in the local OSV cache, so the fixed version is unknown. Run zdh scan with network access, then try again.`, noFixKnown);
  }
  const ownTarget = fixedTarget(finding.subject, osvRecord);
  if (!ownTarget) return none(`No fixed version of ${name} above ${version} is known in ${advisoryId}.`, noFixKnown);
  // Other surfaced advisories on this same copy: prefer one version that clears them all.
  const others = (options.related ?? []).filter((r) => r.finding.id !== finding.id && r.finding.advisory.id !== advisoryId);
  const known = others.flatMap((r) => (r.record ? [r.record] : []));
  const target = (known.length ? fixedTarget(finding.subject, osvRecord, known) : null) ?? ownTarget;
  const alsoFixed = known.filter((r) => clears(finding.subject, target, r)).map((r) => r.id).sort();
  const notFixed = known.filter((r) => !clears(finding.subject, target, r)).map((r) => r.id).sort();
  const unchecked = others.filter((r) => !r.record).map((r) => r.finding.advisory.id).sort();
  const note =
    (alsoFixed.length ? `; this also fixes ${alsoFixed.join(", ")}` : "") +
    (notFixed.length ? `; it does not fix ${notFixed.join(", ")}, because no single fixed version clears every advisory on ${name} ${version}` : "");
  const notCached = unchecked.length
    ? [`Not checked, because its advisory record is not in the local OSV cache: ${unchecked.join(", ")}. Run zdh scan with network access, then propose-fix again.`]
    : [];

  const lockfile = location ?? "the lockfile";
  const upgrade = `upgrade ${name} to >= ${target}, then regenerate the lockfile (${lockfile})`;
  const cleared = [advisoryId, ...alsoFixed].join(", ");
  const rescan = `Run zdh scan again and check that ${finding.id} is gone and no ${cleared} finding is surfaced for ${name}.`;
  const manualPlan = [`On a new branch, ${upgrade}.`, "Run the project's tests.", rescan, ...notCached];
  const noEdit = (why: string) => none(`${name} ${version} is fixed in ${target}${note}, but ${why}`, [upgrade], manualPlan);

  if (ecosystem !== "npm") return noEdit(`no lockfile edit is proposed for ${ecosystem}: regenerating the lockfile needs the package manager.`);
  if (!location) return noEdit("the finding records no lockfile location, so the package.json to edit is not known.");

  const manifestPath = posix.join(posix.dirname(location), "package.json");
  const root = resolve(repoPath);
  const rel = relative(root, resolve(root, manifestPath));
  if (rel.startsWith("..") || isAbsolute(rel)) return noEdit(`the finding's location ${location} is outside the repository, so it was not read.`);

  let text: string;
  let manifest: Partial<Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, unknown>>>;
  try {
    text = readFileSync(resolve(root, manifestPath), "utf8");
    manifest = JSON.parse(text);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return noEdit(`there is no ${manifestPath} next to ${location}, so there is no declared dependency to edit.`);
    return noEdit(`${manifestPath} could not be read (${(err as Error).message}).`);
  }
  const specs = DEPENDENCY_FIELDS.map((field) => manifest[field]?.[name]).filter((s): s is string => typeof s === "string");
  if (specs.length === 0) {
    return noEdit(`it is not a direct dependency in ${manifestPath}: a transitive package is upgraded by regenerating the lockfile, which needs the package manager.`);
  }
  if (specs.length > 1) return noEdit(`${manifestPath} declares it more than once, so the line to change is not clear.`);
  const spec = specs[0]!;
  const plain = PLAIN_SPEC.exec(spec);
  if (!plain) return noEdit(`its declared version "${spec}" in ${manifestPath} is not a plain version, so it is not edited.`);
  // The vulnerable copy may be a nested one that another package pulls in, not the declared one.
  if (!semver.satisfies(version, spec)) {
    return noEdit(`the installed ${version} does not satisfy the declared "${spec}" in ${manifestPath}, so it is a nested copy that another package pulls in.`);
  }
  const newSpec = `${plain[1]}${target}`;
  const line = new RegExp(`^(\\s*"${escape(name)}"\\s*:\\s*)"${escape(spec)}"(,?\\s*)$`);
  const lines = text.split("\n");
  const at = lines.flatMap((l, i) => (line.test(l) ? [i] : []));
  if (at.length !== 1) return noEdit(`exactly one line declaring it was not found in ${manifestPath}.`);
  const replacement = lines[at[0]!]!.replace(line, `$1"${newSpec}"$2`);

  const dir = posix.dirname(location);
  return {
    finding_id: finding.id,
    kind: "dependency_bump",
    summary: `Bump ${name} from ${version} to ${target} in ${manifestPath} ("${spec}" to "${newSpec}")${note}.`,
    diff: unifiedDiff(manifestPath, text, at[0]!, replacement),
    test_plan: [
      "Apply the diff on a new branch, after your approval.",
      `Run npm install in ${dir === "." ? "the repository root" : dir} to update ${location}, and check that it now resolves ${name} to ${target} or newer.`,
      "Run the project's tests.",
      rescan,
      ...notCached,
    ],
    mitigations: [],
    requires_approval: true,
  };
}

/**
 * The other surfaced findings of a saved scan on the same installed copy as `finding`, with their
 * advisory records from the local OSV cache (null when not cached). Reads the cache only, never
 * the network. Pass the result as `related` to proposeFix.
 */
export async function relatedFindings(findings: Finding[], finding: Finding, osvCacheDir: string): Promise<{ finding: Finding; record: OsvRecord | null }[]> {
  const same = (a: Finding["subject"], b: Finding["subject"]) =>
    a.ecosystem === b.ecosystem && a.name === b.name && a.version === b.version && a.location === b.location;
  const others = findings.filter((f) => f.id !== finding.id && f.disposition === "surfaced" && same(f.subject, finding.subject));
  return Promise.all(others.map(async (f) => ({ finding: f, record: (await cachedAdvisory(osvCacheDir, f))?.record ?? null })));
}
