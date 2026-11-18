// Hand-written to mirror schemas/*.schema.json. T006 replaces these with generated types.

export interface Dependency {
  ecosystem: string;
  name: string;
  version: string;
  direct: boolean;
  scope: "prod" | "dev";
  source_file: string;
}

export interface Subject {
  ecosystem: string;
  name: string;
  version: string;
  location?: string;
}

export interface Stage {
  status: "pass" | "drop" | "unknown" | "skipped";
  reason: string;
}

export interface Finding {
  schema_version: 1;
  id: string;
  advisory: { id: string; aliases?: string[]; severity?: string; source: string };
  subject: Subject;
  stages: { match: Stage; usage: Stage; exposure: Stage };
  disposition: "surfaced" | "dropped" | "watch";
  reason: string;
  overlay: { used: boolean; feed_version?: string };
  proposed_fix: null;
  created: string;
}

/** The parts of an upstream OSV record the engine reads. Never stored in this repo. */
export interface OsvEvent {
  introduced?: string;
  fixed?: string;
  last_affected?: string;
  limit?: string;
}

export interface OsvRecord {
  id: string;
  aliases?: string[];
  modified?: string;
  withdrawn?: string;
  database_specific?: { severity?: string };
  affected?: {
    package?: { ecosystem: string; name: string };
    versions?: string[];
    ranges?: { type: string; events: OsvEvent[] }[];
  }[];
}

/** Mirrors schemas/overlay.schema.json. Overlays reach the engine already parsed and verified. */
export interface Overlay {
  schema_version: 1;
  id: string;
  aliases?: string[];
  packages: { ecosystem: string; name: string }[];
  affected_symbols?: {
    package: string;
    symbol: string;
    kind: "function" | "class" | "module" | "config" | "endpoint" | "binary";
    note?: string;
  }[];
  exploit_conditions?: string[];
  runtime_indicators?: { kind: "process" | "library" | "port" | "header" | "file" | "env"; value: string; note?: string }[];
  exploit_status: "unknown" | "none_known" | "poc_public" | "exploited_in_wild";
  fix: {
    summary: string;
    min_fixed_versions: { ecosystem: string; name: string; version: string }[];
    mitigations?: string[];
  };
  evidence: { url: string; title: string; retrieved: string }[];
  tier: "hot" | "warm" | "cold";
  provenance: { drafted_by: "llm" | "human"; reviewed_by: string[]; reviewed_on: string | null };
  updated: string;
  $comment?: string;
}

/** The `exposure` and `user_context` fields of schemas/fingerprint.schema.json. */
export interface ExposureContext {
  exposure?: { internet_facing?: boolean | null; handles?: string[]; notes?: string };
  user_context?: string[];
}
