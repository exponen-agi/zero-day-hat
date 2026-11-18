# MCP tool contracts (v0.1, planned)

Status: pre-alpha contract. `scan` and `feed_status` exist in the engine and the `zdh` CLI, not
yet over MCP (T034). `explain_finding` and `propose_fix` are not implemented. Types refer to the JSON Schemas in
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
{ "feed": { "version": "string", "signature_verified": true, "age_hours": 0 } | null,
  "findings": ["finding.schema.json instance"],
  "summary": { "surfaced": 0, "watch": 0, "dropped": 0 },
  "warnings": ["string"] }
```

Rules: never writes. Never sends source code anywhere. Provide exactly one of `path` or
`fingerprint`, or neither to use the default path.

- No verified feed: `scan` runs the match stage only, returns `feed: null` and a warning. This is
  not an error; `feed_status` reports why verification failed.
- A malformed lockfile is a warning that names the file. The other lockfiles are still scanned.
- No supported ecosystem: empty `findings` and a warning, not a clean bill of health.
- An OSV answer served from a stale cache entry produces a warning.
- Finding IDs include the lockfile location, so the same package at two locations gives two IDs.

Errors: `LOCKFILE_INVALID`, only when no lockfile could be read at all.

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
When no fix is known, the answer is `kind: none` with `mitigations`, not an error.
Errors: `FINDING_NOT_FOUND`.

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
