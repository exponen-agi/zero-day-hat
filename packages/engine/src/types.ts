// Schema-backed types are generated into ./types/ (npm run types:generate). This module keeps
// the import path the rest of the engine uses. Hand-written types below have no schema.

import type { Fingerprint } from "./types/fingerprint.ts";
import type { Finding as GeneratedFinding } from "./types/finding.ts";

export type { Overlay } from "./types/overlay.ts";
export type { Finding } from "./types/finding.ts";
export type { Fingerprint } from "./types/fingerprint.ts";
export type { BundleManifest } from "./types/bundle-manifest.ts";
export type { RulePack } from "./types/rule.ts";

export type Dependency = Fingerprint["dependencies"][number];
export type Subject = GeneratedFinding["subject"];
export type Stage = GeneratedFinding["stages"]["match"];

/** The `exposure` and `user_context` fields of the fingerprint. */
export type ExposureContext = Pick<Fingerprint, "exposure" | "user_context">;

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
