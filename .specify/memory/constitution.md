# Zero-Day Hat Constitution

Source of truth for product intent is [intent/INTENT.md](../../intent/INTENT.md). This
constitution turns its principles into gates that every spec, plan and task list is checked
against. Operating rules for coding agents are in [AGENTS.md](../../AGENTS.md).

## Core Principles

### I. Relevance Over Coverage
The product is the filter, not the database. Advisory facts stay upstream (OSV, GHSA, KEV).
This project stores only overlays keyed by advisory ID, and each overlay MUST cite at least one
evidence link. Features that copy advisory databases are rejected.

### II. Local First
Scanning and analysis run where the code runs. The engine MUST NOT send source code off the
machine. Allowed outbound traffic is downloading the signed feed and calling an LLM with
structured fields only. Any new network call needs a spec amendment.

### III. A Person Approves Every Fix
Fixes follow a fixed path: dry run, explicit approval, new branch, pull request, CI must pass.
The engine MUST NOT push to a default branch or auto-merge. `propose_fix` never writes. Code
that applies fixes is not available before v0.3.

### IV. Never Silently Hide
Every advisory removed by a filter stage is recorded with the stage and a reason. A dropped
finding is still a finding record with disposition `dropped`. No stage may discard without a log.

### V. Signed Knowledge
Feed releases are verified before use. Unsigned or failing bundles are refused and reported by
`feed_status`. Learned changes are proposals that a person approves. Guardrails and the approval
gate are outside anything a learning loop can edit.

### VI. Passive Before Active
Read-only inventory and reachability come first. Active probing (DAST-style) requires a written
scope design and an opt-in per target before any code is written.

### VII. Tokens Last
Deterministic matching runs first. The LLM sees only findings that survive earlier stages, as
structured fields rather than raw advisory text. Results are cached by advisory ID and overlay
version. Every LLM call site is optional: the engine MUST work with the LLM disabled.

### VIII. Verification Is Mandatory
Plausibility is not correctness. Each requirement has an automated check, and work is reported
done only after the check was run and its output read. Rules:

- Test first for engine and pipeline logic. A failing test exists before the implementation.
- The data contract is `schemas/`. Engine and pipeline tests validate their output against it.
- Filter changes are measured on the replay benchmark (`evals/`). A change that hides a replayed
  case is a regression, even if all unit tests pass.
- Benchmark cases must be checked against OSV before use. Unverified cases are labelled.
- Gates run in CI: skills, evals, doc coherence, schema validation.

## Additional Constraints

- Engine, MCP server, CLI, collector: TypeScript on Node 22 or newer. Feed pipeline and learning
  loop: Python 3.13 with `uv`.
- Never fabricate advisory IDs, versions, URLs or benchmark numbers in code, docs, fixtures or
  examples. Fixtures use obviously fake IDs (`EXAMPLE-0001`).
- Documents state each fact once and link to the owner.
- Pre-alpha: nothing in the repository describes released behaviour. Planned features are
  labelled as planned.

## Development Workflow

- Spec first: `/speckit-specify`, `/speckit-plan`, `/speckit-tasks` before non-trivial code.
- Every plan has a Constitution Check against the principles above.
- Changes are small and traceable to a task. Conventional Commits. User-visible changes update
  `CHANGELOG.md`.
- Complexity beyond what the spec needs must be justified in the plan's Complexity Tracking.

## Governance

This constitution supersedes other practices where they conflict, except that
`intent/INTENT.md` wins on product questions. Amendments are made by pull request, state the
principle changed and why, and bump the version: MAJOR for removing or redefining a principle,
MINOR for adding one or materially expanding guidance, PATCH for wording. Reviewers verify
compliance on every pull request.

**Version**: 1.0.0 | **Ratified**: 2026-11-07 | **Last Amended**: 2026-11-07
