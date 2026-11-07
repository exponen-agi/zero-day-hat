# MCP tool contracts (v0.1, planned)

Status: pre-alpha contract. Nothing is implemented. Types refer to the JSON Schemas in
[`schemas/`](../../../schemas/). All tools return structured JSON. Errors use MCP error results with
a stable `code`.

## scan

Builds a fingerprint (or accepts one) and returns findings, including dropped ones.

Input:

```json
{ "path": "string, optional, repo root (default: server working directory)",
  "fingerprint": "object, optional, fingerprint.schema.json instance",
  "include_dropped": "boolean, default true" }
```

Output:

```json
{ "feed": { "version": "string", "signature_verified": true, "age_hours": 0 },
  "findings": ["finding.schema.json instance"],
  "summary": { "surfaced": 0, "watch": 0, "dropped": 0 },
  "warnings": ["string"] }
```

Rules: never writes. Never sends source code anywhere. Provide exactly one of `path` or
`fingerprint`, or neither to use the default path. Errors: `FEED_UNVERIFIED`, `NO_SUPPORTED_ECOSYSTEM`,
`LOCKFILE_INVALID`.

## explain_finding

Input: `{ "id": "string, finding ID" }`

Output: advisory summary fields, per-stage reasoning, overlay evidence links, exploit status,
and the limits of the analysis (which stages were `unknown` or `skipped`). Errors: `FINDING_NOT_FOUND`.

## propose_fix

Input: `{ "id": "string" }`

Output:

```json
{ "finding_id": "string",
  "kind": "dependency_bump | config_change | patch | none",
  "diff": "unified diff text, not applied",
  "test_plan": ["string"],
  "mitigations": ["string"],
  "requires_approval": true }
```

Rules: dry run only. Must leave the working tree byte-identical. Must not contact a Git host.
Errors: `FINDING_NOT_FOUND`, `NO_FIX_KNOWN` (returns mitigations if any).

## feed_status

Input: none.

Output: `{ "version", "signature_verified", "generated_at", "age_hours", "tiers": {hot, warm, cold},
"min_engine_version", "engine_compatible": true }`.

Rules: reports failure details when verification failed and the engine fell back to the previous bundle.

## apply_fix (v0.3, not part of v0.1)

Input: `{ "id": "string", "approval_token": "string" }`

Output: `{ "branch": "string", "pull_request_url": "string" }`

Rules, fixed now so v0.1 does not preclude them: requires a token issued after the user sees the
dry run, creates a new branch, opens a PR only, never touches a default branch, never merges. Not
registered by the v0.1 server.
