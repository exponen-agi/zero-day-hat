# Implementation Plan: MVP Filter Engine (v0.1)

**Branch**: `001-mvp-filter-engine` | **Date**: 2026-11-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-mvp-filter-engine/spec.md`

## Summary

A local TypeScript engine builds a fingerprint from lockfiles, matches it against OSV, joins signed
feed overlays by advisory ID, and returns findings with a reason per stage and for every drop. It is
exposed as an MCP server and CLI. A Python feed pipeline and a CI signing step produce the feed. A
replay benchmark measures whether the filter hides real cases. The LLM is optional and last.

## Technical Context

**Language/Version**: TypeScript on Node 22.18+ (engine, MCP server, CLI). Python 3.13 with `uv` (feed pipeline, later in v0.1 scope only for the schema validator and a bundle builder).

**Primary Dependencies**: MCP TypeScript SDK (not yet chosen), `semver` and `@renovatebot/pep440` for version order, `ajv` for schema validation in tests. See [research.md](research.md).

**Storage**: Files only. Verified feed bundle cache and OSV cache under a user cache directory.

**Testing**: The Node test runner (`node --test`) on TypeScript sources, with `tsc --noEmit` for type checks. Contract tests validate output against `schemas/`. Replay benchmark from `evals/`.

**Target Platform**: Developer machines and CI on Linux, macOS and Windows.

**Project Type**: Library plus CLI plus MCP server (monorepo under `packages/`).

**Performance Goals**: To be set after the first benchmark. No numbers are claimed now.

**Constraints**: No source code egress. Works offline from cache. Works with the LLM disabled.

**Scale/Scope**: One repo per scan, npm and PyPI lockfiles, hundreds to low thousands of dependencies.

## Constitution Check

Against [.specify/memory/constitution.md](../../.specify/memory/constitution.md) v1.0.0.

| Principle | Status | Note |
| :-- | :-- | :-- |
| I Relevance over coverage | Pass | Overlays only, no advisory copies |
| II Local first | Pass | Egress limited to feed, OSV, structured LLM calls. Test T-egress blocks others |
| III Person approves every fix | Pass | `propose_fix` is read-only. `apply_fix` deferred to v0.3 |
| IV Never silently hide | Pass | Dropped findings are first-class records |
| V Signed knowledge | Pass | Verifier gates every load. Signing choice open |
| VI Passive before active | Pass | No active probing in scope |
| VII Tokens last | Pass | LLM optional, survivors only, cached |
| VIII Verification | Pass | Contract tests, replay benchmark, gates in CI |

Re-check after design: no violations. Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-mvp-filter-engine/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/mcp-tools.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── engine/        # fingerprint, match, usage, exposure, findings, verifier
│   ├── src/
│   └── tests/     # unit, contract (schema), replay
├── mcp-server/    # tool registration over engine
├── cli/           # same commands as MCP tools
└── bench/         # replay runner over evals/
pipeline/          # Python: bundle builder, schema validation (minimal in v0.1)
schemas/  evals/  skills/zero-day-hat/
```

**Structure Decision**: One TypeScript workspace with four packages so the engine is reused by the
MCP server, CLI and benchmark without duplication.

## Toolchain (N-09, decided 2026-11-14)

Node runs the TypeScript sources directly: Node 22.18 and newer strip types without a flag, so
there is no build step, no bundler and no extra test framework. `npm test` is `node --test`, and
`npm run typecheck` is `tsc --noEmit`. Sources use only syntax that can be erased
(`erasableSyntaxOnly`), and imports name the `.ts` file. Bun was the alternative. It was not
chosen because the code must stay Node-compatible anyway and Node alone covers build and test.
The cost: the minimum is Node 22.18, not 22.0. A compile step to JavaScript is added when the
packages are first published.

## Design decisions

- Stage 1 asks OSV for every advisory of a package, by name only, and matches versions locally.
  A version outside the affected range becomes a dropped finding with the reason, as FR-004
  requires, and the cache does not depend on the installed version.

- Stage rules: unknown never drops (see [data-model.md](data-model.md)).
- `bundle_sha256` construction: SHA-256 over the file entries sorted by path, each as
  `path NUL sha256 LF`. Fixed here so the pipeline and engine agree.
- Verifier interface: `verify(bundle, signature) -> {ok, signer, reason}`. The first
  implementation is cosign keyless (FR-016). A project key stays possible behind the interface.
- Cache key for LLM results: `advisory_id + overlay_updated + prompt_version`.

## Complexity Tracking

None.
