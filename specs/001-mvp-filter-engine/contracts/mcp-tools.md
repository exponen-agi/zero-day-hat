# MCP tool contracts (v0.1)

Status: pre-alpha, implemented. The four v0.1 tools are served over stdio by `packages/mcp-server`
(`zdh-mcp`) and are the same commands as the `zdh` CLI. Types refer to the JSON Schemas in
[`schemas/`](../../../schemas/). All tools return structured JSON, as `structuredContent` and as the
same JSON in a text block. Errors are MCP error results (`isError: true`) whose JSON is
`{ "code", "message" }`: the codes below, or `ERROR` for any other failure (bad input, a path that
does not exist, OSV data missing with no cache).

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

Rules: never writes to the repository. Never sends source code anywhere. Provide exactly one of
`path` or `fingerprint`, or neither to use the default path.

- No verified feed: `scan` runs the match stage only, returns `feed: null` and a warning. This is
  not an error; `feed_status` reports why verification failed.
- A malformed lockfile is a warning that names the file. The other lockfiles are still scanned.
- No supported ecosystem: empty `findings` and a warning, not a clean bill of health.
- An OSV answer served from a stale cache entry produces a warning.
- Finding IDs include the lockfile location, so the same package at two locations gives two IDs.
- A scan of a path is saved, dropped findings included, in the user's cache (never in the repo).
  `explain_finding` and `propose_fix` read that saved scan. A scan of a `fingerprint` is not saved,
  and says so in a warning.
- `include_dropped: false` leaves dropped findings out of `findings` only. `summary` still counts
  them, and a warning says how many were left out and that the saved scan keeps them.

Errors: `LOCKFILE_INVALID`, only when no lockfile could be read at all.

## explain_finding

Input: `{ "id": "string, finding ID", "path": "string, optional, repo root whose last scan holds it (default: server working directory)" }`

Output:

```json
{ "finding_id": "string", "disposition": "surfaced | watch | dropped", "reason": "string",
  "subject": "finding.subject",
  "advisory": { "id": "string", "aliases": ["string"], "severity": "string, empty when none",
                "source": "string", "summary": "string | null",
                "references": [{ "type": "string", "url": "string" }], "upstream": "string" },
  "stages": [{ "name": "match | usage | exposure", "status": "string", "reason": "string" }],
  "overlay": { "used": true, "id": "string | null", "feed_version": "string | null",
               "evidence": ["overlay evidence entry"], "note": "string",
               "provenance": { "drafted_by": "llm | human", "reviewed": true,
                               "reviewed_by": ["string"], "reviewed_on": "string | null" } | null },
  "exploit_status": { "status": "string", "source": "string", "reviewed": true | false | null },
  "limits": ["string, one per stage that was unknown or skipped"] }
```

Rules: reads the saved scan and the local OSV cache only. Never calls the network. `summary` and
`references` are upstream text, present only when the record is cached; `upstream` says which.
Review marker: every claim that comes from an overlay, `exploit_status` here, is only as good as
its review. `overlay.provenance` is copied from the overlay's
`provenance` and is `null` when no overlay was joined. `reviewed` is `true` only when
`reviewed_by` is not empty and `reviewed_on` is set, the same test the drop rule uses. An overlay
with `reviewed: false` is an unreviewed draft: `exploit_status.reviewed` is `false` too, and
`exploit_status.source` says "unreviewed `<drafted_by>` draft, not confirmed by a person". A client
must not present such a status as a plain fact. `exploit_status.reviewed` is `null` when there is
no overlay. These fields change which findings are shown in no way.
Errors: `FINDING_NOT_FOUND`.

## propose_fix

Input: `{ "id": "string", "path": "string, optional, as for explain_finding" }`

Output:

```json
{ "finding_id": "string",
  "kind": "dependency_bump | config_change | patch | none",
  "summary": "string, one sentence: the change, or why there is none",
  "diff": "unified diff text, not applied, empty when kind is none",
  "test_plan": ["string"],
  "mitigations": ["string"],
  "requires_approval": true }
```

Rules: dry run only. Must leave the working tree byte-identical. Must not contact a Git host or any
other host, and runs no command.
When no fix is known, the answer is `kind: none` with `mitigations`, not an error.
Errors: `FINDING_NOT_FOUND`.

## feed_status

Input: none.

Output: `{ "version", "signature_verified", "generated_at", "age_hours", "max_age_hours",
"tiers": {hot, warm, cold}, "min_engine_version", "engine_compatible": true, "signer", "failure",
"warnings" }`.

Rules: reports failure details when verification failed and the engine fell back to the previous bundle.
The stored feed is verified again on every call (Sigstore bundle over `manifest.json`, offline,
against the pinned trust root and the configured signer; see
[`packages/engine/trust/README.md`](../../../packages/engine/trust/README.md)). Only a feed that
verifies is reported as verified and used. With none stored, or one that fails, `signature_verified`
is `false`, `version` is `null` and `failure` says why.

`max_age_hours` is the maximum feed age in effect. A feed older than it adds a warning
("older than the configured maximum of N hours"). The server reads it when it starts, from
`ZDH_FEED_MAX_AGE_HOURS` (hours, a number of 0 or more), default 48, the default of the CLI's
`--max-feed-age-hours`. A bad value stops `zdh-mcp` with exit code 2 and a message. No tool input
sets it, and no tool installs a feed: that is `zdh feed-update`, outside the MCP server.

## apply_fix (v0.3, not part of v0.1)

Input: `{ "id": "string", "approval_token": "string" }`

Output: `{ "branch": "string", "pull_request_url": "string" }`

Rules, fixed now so v0.1 does not preclude them: requires a token issued after the user sees the
dry run, creates a new branch, opens a PR only, never touches a default branch, never merges. Not
registered by the v0.1 server.
