import { makeFinding } from "./findings.ts";
import type { OsvClient } from "./osv/client.ts";
import { matchAdvisory } from "./stages/match.ts";
import type { Dependency, Finding } from "./types.ts";

/**
 * Stage 1 only: every advisory OSV holds for each package, matched against each installed
 * version. Advisories that do not match are kept as dropped findings with the reason.
 * Overlay join, usage and exposure (T016 to T019) are not built yet.
 */
export async function scanDependencies(deps: Dependency[], osv: Pick<OsvClient, "queryPackage">): Promise<Finding[]> {
  const byPackage = new Map<string, Dependency[]>();
  for (const dep of deps) {
    const key = `${dep.ecosystem}\0${dep.name}`;
    byPackage.set(key, [...(byPackage.get(key) ?? []), dep]);
  }
  const findings = new Map<string, Finding>();
  for (const installed of byPackage.values()) {
    const { ecosystem, name } = installed[0]!;
    const { vulns } = await osv.queryPackage(ecosystem, name);
    for (const advisory of vulns) {
      for (const dep of installed) {
        const subject = { ecosystem, name, version: dep.version, location: dep.source_file };
        const finding = makeFinding(advisory, subject, matchAdvisory(subject, advisory));
        findings.set(`${finding.id}\0${dep.source_file}`, finding);
      }
    }
  }
  return [...findings.values()];
}
