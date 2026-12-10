# Tasks: MVP Filter Engine (v0.1)

**Input**: Design documents from `/specs/001-mvp-filter-engine/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Included. The constitution requires test first for engine logic.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: US1 scan, US2 feed trust, US3 explain and fix, US4 skill and schedule

## Phase 1: Setup

- [x] T001 Create workspace and packages per plan in `packages/` and `package.json`
- [x] T002 [P] ~~Add CI jobs for existing gates (skills, evals, doc coherence, schema validation)~~
- [x] T003 [P] ~~Add schema validation helper and fixtures with fake IDs in `packages/engine/tests/fixtures/`~~

## Phase 2: Foundational

- [x] T004 Resolve [NEEDS CLARIFICATION] items FR-013, FR-014, FR-016 or record the v0.1 defaults in spec.md
- [x] T005 Verify OSV access method, library choices and MCP SDK per research.md, update research.md
- [x] T006 [P] Define TypeScript types generated from `schemas/*.schema.json` in `packages/engine/src/types/` (merged in #13)
- [x] T007 ~~Implement finding and stage model with mandatory drop reasons in `packages/engine/src/findings.ts`~~

**Checkpoint**: Types and finding model ready.

## Phase 3: User Story 1 - Scan and filter (P1) MVP

**Goal**: `scan` returns validated findings with reasons for every drop.

**Independent Test**: Fixture repos and the replay benchmark.

- [x] T008 [P] [US1] ~~Contract test: scan output validates against finding schema in `packages/engine/tests/contract/finding.test.ts`~~
- [x] T009 [P] [US1] ~~Test: every dropped finding has a stage and reason in `packages/engine/tests/unit/drops.test.ts`~~
- [x] T010 [P] [US1] ~~Test: scan makes no network call besides feed and OSV in `packages/engine/tests/integration/egress.test.ts`~~
- [x] T011 [P] [US1] npm lockfile parser in `packages/engine/src/fingerprint/npm.ts`
- [x] T012 [P] [US1] ~~PyPI lockfile parser in `packages/engine/src/fingerprint/pypi.ts`~~
- [x] T013 [US1] ~~Fingerprint builder in `packages/engine/src/fingerprint/index.ts` (depends on T011, T012)~~
- [x] T014 [P] [US1] OSV client with cache in `packages/engine/src/osv/`
- [x] T015 [US1] Match stage with ecosystem version rules in `packages/engine/src/stages/match.ts` (depends on T013, T014)
- [x] T016 [US1] ~~Overlay join by ID and alias in `packages/engine/src/overlay.ts`~~
- [x] T017 [US1] ~~Usage stage (import and symbol check) in `packages/engine/src/stages/usage.ts`~~
- [x] T018 [US1] ~~Exposure stage from user context in `packages/engine/src/stages/exposure.ts`~~
- [x] T019 [US1] ~~Disposition rules per data-model.md in `packages/engine/src/disposition.ts`~~
- [x] T020 [US1] ~~`scan` in engine and CLI in `packages/engine/src/scan.ts`, `packages/cli/`~~
- [x] T021 [P] [US1] Replay benchmark runner over `evals/` in `packages/bench/`
- [x] T022 [US1] Verify benchmark cases against OSV and replace unverified cases with 20 to 30 checked ones in `evals/`

Built early for the Phase B slice in `intent/NEXT.md` (N-10): T011, T014, T015, T021, T022, and a
first part of T008, T009 and T007 (stage-1 findings only, hand-written types). T005 is partly
done, see research.md. `packages/engine/src/scan.ts` is stage 1 only and is not T020.

**Checkpoint**: Replay benchmark runs. Surfaced rate on replayed cases is measured.

## Phase 4: User Story 2 - Feed trust (P1)

**Goal**: Only verified feeds influence results.

- [x] T023 [P] [US2] ~~Tests with good, tampered and unsigned bundle fixtures in `packages/engine/tests/unit/verify.test.ts`~~
- [x] T024 [US2] Verifier interface and first implementation in `packages/engine/src/feed/verify.ts`. The interface
  and the cosign keyless adapter exist, with the Sigstore call injected and tested with stubs. Merged in #15 (with
  T044). Verified against a real signed release (feed `v0.0.1-rc1`) on 2026-12-10
- [x] T025 [US2] ~~Bundle loader with last-good fallback in `packages/engine/src/feed/load.ts`~~
- [x] T026 [US2] ~~`feed_status` in engine and CLI~~
- [x] T027 [P] [US2] Contract test: a manifest built by the feed repo's `scripts/build_bundle.py` validates against `schemas/bundle-manifest.schema.json` and passes `checkBundle`. It skips in CI
  while the feed repo is private, because CI cannot check it out
- [x] T028 [US2] ~~Staleness warning in scan output~~
- [x] T040 [US2] Feed download from GitHub release assets, with an offline copy-in path for air-gapped sites. Test first
- [x] T041 [US2] ~~Overlay validation against `schemas/overlay.schema.json` at load; invalid overlays are refused and logged. Test first~~
- [x] T043 [US2] Refuse a feed older than the last verified one (rollback protection). Test first
- [x] T044 [US2] Decide and add the Sigstore verification dependency (options in research.md). Test first. `@sigstore/verify` chosen 2026-12-07; merged in #15

## Phase 5: User Story 3 - Explain and propose fix (P2)

- [x] T029 [P] [US3] Test: `propose_fix` leaves working tree byte-identical in `packages/engine/tests/integration/propose-fix.test.ts`
- [x] T030 [P] [US3] `explain_finding` in `packages/engine/src/explain.ts`
- [x] T031 [US3] `propose_fix` for dependency bumps in `packages/engine/src/fix/propose.ts`
- [x] T032 [US3] Optional LLM triage of survivors with cache in `packages/engine/src/llm/` (works when disabled). Merged in #14; the real provider and the CLI and MCP wiring are NOT done
- [x] T039 [US3] CLI commands for `explain_finding` and `propose_fix` in `packages/cli/`. Test first

## Phase 6: User Story 4 - MCP server and skill (P3)

- [x] T033 [P] [US4] Contract tests for the four tools against `contracts/mcp-tools.md` in `packages/mcp-server/tests/`
- [x] T034 [US4] MCP server registering the four tools in `packages/mcp-server/src/`
- [x] T035 [US4] Run the skill's scheduled prompt by hand against a fixture and record the output. Done 2026-12-10 against the real signed feed `v0.0.1-rc1`; record in [skill-run-2026-12-10.md](skill-run-2026-12-10.md). Not tested: a scheduler, state between runs, a download from the private feed repo
- [x] T036 [P] [US4] Keep `skills/zero-day-hat/` passing `node scripts/check-skills.js skills --strict`

## Phase 7: Polish and validation

- [ ] T037 [P] Update `AGENTS.md` build and test commands, `CHANGELOG.md`. Checked 2026-12-10, not complete: the commands table has no `npm run lint:md`, its tracing gate runs `templates/tracing` only while `npm run check:semconv` also checks `packages/engine/src/llm`, and it lists only `zdh scan` of the CLI commands (not `feed-status`, `feed-update`, `explain`, `propose-fix`)
- [x] T042 Define the real-repo drop-rate dataset format for FR-011 in `evals/`. Test first
- [ ] T038 Run the quickstart validation and 5 to 10 real-repo labelling run, record the go or stop decision against INTENT.md criteria

## Dependencies and Order

- Setup, then Foundational, then stories. US1 and US2 are both P1 and can run in parallel after Phase 2.
- US3 needs findings from US1. US4 needs the tools from US1 to US3.
- Tests are written first and must fail before their implementation.
- T022 gates any claim about benchmark results.
