import semver from "semver";
import { compare as pep440Compare, valid as pep440Valid } from "@renovatebot/pep440";

type Compare = (a: string, b: string) => number | null;

// Each ecosystem orders versions by its own rules. A generic comparator would put 1.10 before
// 1.9 or a prerelease after its release, and a wrong order hides a real finding.
const RULES: Record<string, Compare> = {
  npm: (a, b) => {
    const [x, y] = [semver.parse(a, { loose: true }), semver.parse(b, { loose: true })];
    return x && y ? semver.compare(x, y) : null;
  },
  PyPI: (a, b) => (pep440Valid(a) && pep440Valid(b) ? pep440Compare(a, b) : null),
};

export const supportsEcosystem = (ecosystem: string): boolean => ecosystem in RULES;

/** Negative, zero or positive like a sort comparator. Null when the versions cannot be compared. */
export function compareVersions(ecosystem: string, a: string, b: string): number | null {
  return RULES[ecosystem]?.(a, b) ?? null;
}

/** Package names as each ecosystem treats them (PEP 503 for PyPI, exact for the rest). */
export function normalizeName(ecosystem: string, name: string): string {
  return ecosystem === "PyPI" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name;
}
