export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

/** The facts a hint may cite. Each one is derived from the structured input, never from advisory text. */
export const FACTORS = [
  "exploited_in_wild",
  "poc_public",
  "no_known_exploit",
  "severity_critical",
  "severity_high",
  "severity_low",
  "usage_confirmed",
  "usage_unknown",
  "internet_facing",
  "exposure_unknown",
  "fix_available",
] as const;
export type Factor = (typeof FACTORS)[number];

/**
 * Everything a provider is ever sent about a finding. Enumerated values and identifiers only:
 * no file path, no stage reason, no advisory or overlay prose, no source code.
 */
export interface TriageInput {
  advisory_id: string;
  ecosystem: string;
  package: string;
  version: string;
  severity: "critical" | "high" | "moderate" | "low" | "unknown";
  stages: { match: Stage["status"]; usage: Stage["status"]; exposure: Stage["status"] };
  exploit_status: Overlay["exploit_status"];
  /** Whether the overlay names a fixed version. Null when no overlay was used. */
  fix_available: boolean | null;
  /** The overlay's `updated`, or null. Part of the cache key. */
  overlay_updated: string | null;
}

/** What triage adds to a finding. It is a hint and an explanation, never a disposition. */
export interface TriageOutput {
  priority: Priority;
  factors: Factor[];
  explanation: string;
}

export interface TriageRequest {
  system: string;
  user: string;
  max_output_tokens: number;
}

export interface TriageResponse {
  text: string;
  usage: { input_tokens: number; output_tokens: number };
}

/** Provider-agnostic. A provider reads its own credential from its own environment variable and never logs it. */
export interface TriageProvider {
  /** Names the provider on a span. */
  readonly name: string;
  /** Names the model on a span. */
  readonly model: string;
  complete(request: TriageRequest): Promise<TriageResponse>;
}

export interface TriageBudget {
  max_input_tokens: number;
  max_output_tokens: number;
}

export interface TraceSpan {
  name: string;
  attributes: Record<string, string | number | boolean>;
}

/** Off unless `enabled` is true AND a provider is given. */
export interface TriageOptions {
  enabled?: boolean;
  provider?: TriageProvider;
  /** Directory that holds the `llm/` cache. Without it nothing is cached. */
  cacheDir?: string;
  budget?: TriageBudget;
  /** The overlay each finding used, joined by the caller the way explain joins it. */
  overlayFor?: (finding: Finding) => Overlay | null;
  /** Called once per model call. The caller may turn it into an OpenTelemetry span. */
  onSpan?: (span: TraceSpan) => void;
}

export interface TriageResult {
  finding_id: string;
  status: "triaged" | "cached" | "unavailable";
  hint?: TriageOutput;
  /** Why there is no hint, or where the hint came from. */
  note: string;
}

export interface TriageRun {
  enabled: boolean;
  note: string;
  results: TriageResult[];
  usage: { calls: number; cache_hits: number; input_tokens: number; output_tokens: number };
  budget_exhausted: boolean;
  spans: TraceSpan[];
}

import type { Finding, Overlay, Stage } from "../types.ts";
