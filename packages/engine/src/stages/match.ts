import type { OsvEvent, OsvRecord, Stage, Subject } from "../types.ts";
import { compareVersions, normalizeName } from "../versions.ts";

const eventVersion = (e: OsvEvent) => e.introduced ?? e.fixed ?? e.last_affected ?? e.limit ?? "0";

/**
 * The OSV range evaluation algorithm (https://ossf.github.io/osv-schema/#evaluation).
 * Returns null when a version cannot be ordered, so the caller reports unknown instead of guessing.
 */
function inRange(ecosystem: string, version: string, events: OsvEvent[]): boolean | null {
  // "0" is OSV's marker for "before every version" and is not itself a version.
  const cmp = (a: string, b: string) => (a === "0" ? (b === "0" ? 0 : -1) : b === "0" ? 1 : compareVersions(ecosystem, a, b));
  let comparable = true;
  const order = (a: string, b: string) => {
    const c = cmp(a, b);
    if (c === null) comparable = false;
    return c ?? 0;
  };
  const sorted = [...events].sort((a, b) => order(eventVersion(a), eventVersion(b)));
  let affected = false;
  for (const e of sorted) {
    if (e.introduced !== undefined) {
      if (order(version, e.introduced) >= 0) affected = true;
    } else if (e.fixed !== undefined) {
      if (order(version, e.fixed) >= 0) affected = false;
    } else if (e.last_affected !== undefined) {
      if (order(version, e.last_affected) > 0) affected = false;
    }
  }
  return comparable ? affected : null;
}

const describe = (events: OsvEvent[]) =>
  events.map((e) => Object.entries(e).map(([k, v]) => `${k} ${v}`).join(" ")).join(", ");

/** Stage 1: is this installed version inside the advisory's affected versions? */
export function matchAdvisory(subject: Pick<Subject, "ecosystem" | "name" | "version">, advisory: OsvRecord): Stage {
  const { ecosystem, name, version } = subject;
  const wanted = normalizeName(ecosystem, name);
  const entries = (advisory.affected ?? []).filter(
    (a) => a.package?.ecosystem === ecosystem && normalizeName(ecosystem, a.package.name) === wanted,
  );
  if (entries.length === 0) {
    return { status: "drop", reason: `${advisory.id} lists no affected entry for ${ecosystem} package ${name}` };
  }
  // A withdrawn advisory is one upstream no longer stands behind. It is kept as a dropped finding.
  if (advisory.withdrawn) {
    return { status: "drop", reason: `${advisory.id} was withdrawn upstream on ${advisory.withdrawn}` };
  }
  let uncomparable = false;
  let listed = false;
  const outside: string[] = [];
  const unparsedListed: string[] = [];
  for (const entry of entries) {
    for (const v of entry.versions ?? []) {
      listed = true;
      // Equal strings are equal versions in any ecosystem. Otherwise the ecosystem decides, so
      // PEP 440 "1.0" matches "1.0.0".
      const c = v === version ? 0 : compareVersions(ecosystem, version, v);
      if (c === 0) return { status: "pass", reason: `${version} is listed as an affected version in ${advisory.id}` };
      if (c === null) unparsedListed.push(v);
    }
    for (const range of entry.ranges ?? []) {
      if (range.type === "GIT") continue; // commit ranges say nothing about a package version
      const result = inRange(ecosystem, version, range.events);
      if (result === true) {
        return { status: "pass", reason: `${version} is inside the affected range of ${advisory.id} (${describe(range.events)})` };
      }
      if (result === null) uncomparable = true;
      else outside.push(describe(range.events));
    }
  }
  // A listed version that cannot be compared (OSV lists often mix in git tags such as "v0.1.1d")
  // is ignored only when every range compared and at least one puts the version outside it: the
  // installed version is then orderable, so it cannot equal that string. Otherwise it is unknown.
  const ignoredListed = unparsedListed.length > 0 && !uncomparable && outside.length > 0;
  if (unparsedListed.length > 0 && !ignoredListed) uncomparable = true;
  if (uncomparable) {
    return {
      status: "unknown",
      reason: `could not compare ${ecosystem} version ${version} with the affected versions of ${advisory.id}, so it is not dropped`,
    };
  }
  const why = [
    ...(outside.length ? [`is outside every affected range of ${advisory.id} (${outside.join("; ")})`] : []),
    ...(listed ? [`is not in the listed affected versions of ${advisory.id}`] : []),
  ];
  const ignored = ignoredListed ? `; ignored listed versions that are not valid ${ecosystem} versions: ${unparsedListed.join(", ")}` : "";
  return { status: "drop", reason: `${version} ${why.length ? why.join(" and ") : `matches no affected range of ${advisory.id}`}${ignored}` };
}
