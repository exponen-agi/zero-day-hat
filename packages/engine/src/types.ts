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
