# Data Model: MVP Filter Engine

Field definitions are in the JSON Schemas under [`schemas/`](../../schemas/). This file covers
relationships and lifecycle only.

## Entities

- **Advisory** (upstream, read-only): OSV record. Never stored in this project or the feed repo.
- **Overlay**: [`overlay.schema.json`](../../schemas/overlay.schema.json). Keyed by advisory ID, with
  aliases. At most one overlay per primary ID. Requires evidence.
- **Bundle manifest**: [`bundle-manifest.schema.json`](../../schemas/bundle-manifest.schema.json).
  Lists the bundle's files (overlays, rules, watchlist) with hashes, and overlay counts per tier.
  It is the file the release signs. Attached to a signed release, never committed.
- **Fingerprint**: [`fingerprint.schema.json`](../../schemas/fingerprint.schema.json). Local only.
- **Finding**: [`finding.schema.json`](../../schemas/finding.schema.json). One per advisory and subject.

## Relationships

```text
Fingerprint.dependencies --match--> Advisory (OSV)
Advisory.id/aliases --join--> Overlay.id/aliases
Finding.advisory, Finding.subject, Finding.overlay.feed_version
Bundle manifest.files --> Overlay files (verified by sha256)
```

## Stage flow and disposition

Stages run in order: match, usage, exposure. Each records `pass`, `drop`, `unknown` or `skipped`
with a reason.

- `skipped`: the stage had no input (no overlay, or no usable data).
- `unknown`: the stage had input and could not decide.

Disposition rules, in order. The first rule that matches wins.

1. match is `drop`: `dropped`.
2. usage or exposure is `drop`, from a reviewed overlay: `dropped`. The reason names the stage.
3. Otherwise: `surfaced`.

A `drop` from an unreviewed overlay (empty `reviewed_by` or null `reviewed_on`) is recorded as
`unknown`. Usage and exposure rules per stage are in the plan's
[Design decisions](plan.md#design-decisions).

`watch` is reserved and not emitted in v0.1, because `exploit_status` ages with the feed.

Unknown never drops. This protects the kill criterion.

## Lifecycle

- Overlay tier: hot, warm, cold, by activity. Changes are logged. Nothing is deleted.
- Bundle: built by feed CI, signed, released. The engine keeps the last verified bundle.
- Finding: regenerated each scan. LLM triage output is cached by advisory ID and overlay version.
