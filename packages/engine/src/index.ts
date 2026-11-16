export { parseNpmLockfile } from "./fingerprint/npm.ts";
export { createOsvClient } from "./osv/client.ts";
export type { OsvClient, OsvClientOptions } from "./osv/client.ts";
export { matchAdvisory } from "./stages/match.ts";
export { makeFinding } from "./findings.ts";
export { scanDependencies } from "./scan.ts";
export { supportsEcosystem } from "./versions.ts";
export type { Dependency, Finding, OsvRecord, Stage, Subject } from "./types.ts";
