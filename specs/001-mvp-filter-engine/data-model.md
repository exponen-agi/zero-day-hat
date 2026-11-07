# Data Model: MVP Filter Engine

Field definitions are in the JSON Schemas under [`schemas/`](../../schemas/). This file covers
relationships and lifecycle only.

## Entities

- **Advisory** (upstream, read-only): OSV record. Never stored in this project or the feed repo.
- **Overlay**: [`overlay.schema.json`](../../schemas/overlay.schema.json). Keyed by advisory ID, with
  aliases. At most one overlay per primary ID. Requires evidence.
- **Bundle manifest**: [`bundle-manifest.schema.json`](../../schemas/bundle-manifest.schema.json).
  Lists overlay files with hashes and tier counts. Attached to a signed release, never committed.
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

| Condition | Disposition |
| :-- | :-- |
| match is `drop` | `dropped` |
| usage or exposure is `drop` with overlay evidence | `dropped` |
| all run stages `pass` | `surfaced` |
| any stage `unknown` and none `drop` | `surfaced` (unknown never drops) |
| overlay says exploit_status `none_known` and exposure `unknown` | `watch` is allowed, rule to be fixed in the plan |

Unknown never drops. This protects the kill criterion.

## Lifecycle

- Overlay tier: hot, warm, cold, by activity. Changes are logged. Nothing is deleted.
- Bundle: built by feed CI, signed, released. The engine keeps the last verified bundle.
- Finding: regenerated each scan. LLM triage output is cached by advisory ID and overlay version.
