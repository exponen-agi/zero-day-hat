import { isReviewed } from "./disposition.ts";
import type { FeedStatus } from "./feed/load.ts";
import { buildFingerprint, type Fingerprint } from "./fingerprint/index.ts";
import { makeFinding, mergeAliasedFindings, type OverlayStages } from "./findings.ts";
import type { OsvClient } from "./osv/client.ts";
import { findOverlay, indexOverlays } from "./overlay.ts";
import { checkExposure } from "./stages/exposure.ts";
import { matchAdvisory } from "./stages/match.ts";
import { checkUsage, readRepo, type RepoFiles } from "./stages/usage.ts";
import type { Dependency, ExposureContext, Finding, Overlay } from "./types.ts";
import { normalizeName, supportsEcosystem } from "./versions.ts";

export interface ScanOptions {
  /** Repository root. Defaults to the working directory when no fingerprint is given. */
  path?: string;
  /** A fingerprint built elsewhere, instead of `path`. Usage then has no repository to read. */
  fingerprint?: Fingerprint;
  /** Overlays from the feed. Used only when `feed` is verified. */
  overlays?: Overlay[];
  /** Status of the feed the overlays came from. Null or unverified means match only. */
  feed?: FeedStatus | null;
  /** User-supplied exposure context (fingerprint `exposure` and `user_context`). */
  context?: ExposureContext;
  osv: Pick<OsvClient, "queryPackage">;
  now?: Date;
}

/** The `scan` output of contracts/mcp-tools.md. */
export interface ScanResult {
  feed: { version: string; signature_verified: true; age_hours: number | null } | null;
  findings: Finding[];
  summary: { surfaced: number; watch: number; dropped: number };
  warnings: string[];
}

const notRun = (reason: string): OverlayStages => ({
  used: false,
  reviewed: false,
  usage: { status: "skipped", reason },
  exposure: { status: "skipped", reason },
});

/**
 * Fingerprint, match against OSV, join overlays, usage, exposure, disposition (T020). Never
 * writes to the repository. Only the ecosystem and name of each package go to OSV.
 */
export async function scan(options: ScanOptions): Promise<ScanResult> {
  const { osv, now = new Date() } = options;
  if (options.path !== undefined && options.fingerprint) throw new Error("give a path or fingerprint, not both");
  const warnings: string[] = [];

  let fingerprint = options.fingerprint;
  // Whether another installed package requires each npm dependency. Only known from the lockfiles,
  // so a fingerprint given by the caller leaves it unknown and usage cannot drop.
  let requiredByOthers: Map<Dependency, boolean> | undefined;
  const root = fingerprint ? undefined : (options.path ?? process.cwd());
  if (!fingerprint) {
    const built = buildFingerprint(root!, { now });
    fingerprint = built.fingerprint;
    requiredByOthers = built.requiredByOthers;
    warnings.push(...built.problems.map((p) => `${p.file}: ${p.message}`));
  } else if (fingerprint.dependencies.length === 0) {
    warnings.push("No supported ecosystem: the fingerprint lists no dependency. Nothing was checked, so this is not a clean result.");
  }

  // An unverified feed never influences a result (constitution V): its overlays are not joined.
  const feed = options.feed;
  const useFeed = feed?.signature_verified === true && feed.engine_compatible && feed.version !== null;
  if (useFeed) warnings.push(...feed.warnings);
  else {
    const why = feed?.failure ? ` (${feed.failure})` : feed && !feed.engine_compatible && feed.signature_verified ? " (the feed needs a newer engine)" : "";
    warnings.push(`no verified feed${why}: ran match only, overlays were not used, usage and exposure are skipped`);
  }
  const index = indexOverlays(useFeed ? (options.overlays ?? []) : []);
  warnings.push(...index.refused.map((r) => `overlay ${r.id} refused: ${r.reason}`));
  const context = options.context ?? (fingerprint as ExposureContext);

  let repo: RepoFiles | undefined;
  const byPackage = new Map<string, Dependency[]>();
  const unsupported = new Map<string, number>();
  for (const dep of fingerprint.dependencies) {
    if (!supportsEcosystem(dep.ecosystem)) {
      unsupported.set(dep.ecosystem, (unsupported.get(dep.ecosystem) ?? 0) + 1);
      continue;
    }
    // PEP 503 for PyPI, so two spellings of one package are one OSV query.
    const key = `${dep.ecosystem}\0${normalizeName(dep.ecosystem, dep.name)}`;
    byPackage.set(key, [...(byPackage.get(key) ?? []), dep]);
  }
  for (const [ecosystem, n] of unsupported) {
    warnings.push(`${n} ${ecosystem} dependenc${n === 1 ? "y was" : "ies were"} not checked: ${ecosystem} is not a supported ecosystem yet`);
  }

  const findings = new Map<string, Finding>();
  for (const installed of byPackage.values()) {
    const { ecosystem } = installed[0]!;
    const name = normalizeName(ecosystem, installed[0]!.name);
    const result = await osv.queryPackage(ecosystem, name);
    if (result.stale) {
      warnings.push(`OSV data for ${ecosystem} package ${name} is from the cache, fetched at ${result.fetched_at}, and could not be refreshed`);
    }
    for (const advisory of result.vulns) {
      const lookup = findOverlay(index, advisory);
      for (const dep of installed) {
        const subject = { ecosystem, name: dep.name, version: dep.version, location: dep.source_file };
        const match = matchAdvisory(subject, advisory);
        let joined: OverlayStages;
        if (match.status === "drop") joined = notRun("not run, because match dropped this advisory");
        else if (!lookup.overlay) joined = notRun(lookup.reason);
        else {
          const overlay = lookup.overlay;
          if (root !== undefined) repo ??= readRepo(root);
          joined = {
            used: true,
            reviewed: isReviewed(overlay),
            overlay_id: overlay.id,
            usage: checkUsage({ overlay, subject, dependency: { direct: dep.direct, required_by_others: requiredByOthers?.get(dep) }, repo }),
            exposure: checkExposure(overlay, context),
            exploit_status: overlay.exploit_status,
            feed_version: feed!.version!,
          };
        }
        const finding = makeFinding(advisory, subject, match, now, joined);
        findings.set(finding.id, finding);
      }
    }
  }

  const merged = mergeAliasedFindings([...findings.values()]);
  warnings.push(...merged.warnings);
  const all = merged.findings;
  const count = (d: Finding["disposition"]) => all.filter((f) => f.disposition === d).length;
  return {
    feed: useFeed ? { version: feed.version!, signature_verified: true, age_hours: feed.age_hours } : null,
    findings: all,
    summary: { surfaced: count("surfaced"), watch: count("watch"), dropped: count("dropped") },
    warnings,
  };
}
