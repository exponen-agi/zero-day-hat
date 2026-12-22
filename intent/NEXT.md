# Next steps

> **Resume here.** This is the ordered list of what to do next, with the reasoning.
> Last updated 2026-12-22. It owns "what is next". Milestones and exit criteria are in
> [`ROADMAP.md`](../ROADMAP.md), implementation tasks are in
> [`specs/001-mvp-filter-engine/tasks.md`](../specs/001-mvp-filter-engine/tasks.md), and
> product intent is in [`INTENT.md`](INTENT.md). Feed repo steps are in
> [`zero-day-hat-feed/intent/NEXT.md`](https://github.com/exponen-agi/zero-day-hat-feed/blob/main/intent/NEXT.md).

## The recommendation

1. **Prove the value before building the engine.** The biggest risk is not engineering, it is
   whether the filter removes noise without hiding a real issue. Get an early read cheaply.
2. **Use harness2 as a pinned dependency, not a fork.** Details in the harness2 section below.
3. **Build v0.1 through Spec Kit, tests first,** one user story per pull request.
4. **Stop and decide after v0.1** against the criteria in `INTENT.md`.

## Start here (first session back)

- [x] **N-01 Answer the three open spec questions.** Done 2026-11-14 by recording the
  recommended defaults below in `spec.md` (FR-013, FR-014, FR-016). **They were recorded by the
  coding agent, not chosen by you.** Change them in the spec if you disagree. `INTENT.md` still
  lists them under "Open questions", because only you edit intent:
  - Ecosystems: npm and PyPI only, then Maven right after, because the replay cases include it.
  - Usage stage: import and symbol-reference check only. Defer call graphs.
  - Signing: cosign keyless through GitHub Actions OIDC. No key to store or rotate.

- [x] **N-02 Confirm the maintainer handle.** `cloudbloqavi` is the GitHub login of the account
  the 2026-11-14 session ran under, so the inference holds.
- [x] **N-03 Verify the CVE-replay dataset against OSV.** `evals/cve-replay.json` now holds 26
  advisories (52 cases: a vulnerable version and a control each), all passing
  `npm run replay:verify` on 2026-11-14. The event-stream case has its real OSV ID.
- [x] **N-04 Run the harness2 spike.** Answers are in
  [`specs/harness2-spike.md`](../specs/harness2-spike.md). No fork condition is met. One
  correction to the section below: a locked file is not enough to protect the approval gate.
  Nothing was run with a real model, so cost is still unknown. A follow-up on 2026-12-04
  ran harness2's own 70 tests and the scoring path offline. Both passed.
- [ ] **N-05 Do the repo settings checklist** (below). Only you can do these.

## Wave 1: merged PRs (2026-12-07)

You decided on 2026-12-07: one branch and one draft PR per task; `@sigstore/verify` for feed
signatures; amend principle II for OSV lookups; push a pre-release tag for the F-03 dry run.
All four PRs below were merged on 2026-12-07, and so was PR #16 (the `intent/INTENT.md`
outbound-traffic sentence, corrected to match principle II).

| PR | What it builds | State |
| :-- | :-- | :-- |
| [#12](https://github.com/exponen-agi/zero-day-hat/pull/12) | Constitution 1.0.0 to 1.1.0: principle II allows OSV package lookups. The engine sends only the ecosystem and package name to `POST api.osv.dev/v1/query`; `replay:verify` also sends a dataset version. Responses are cached locally and `zdh scan --offline` sends nothing. The MCP server has no offline option. Test-fixture and private package names are sent | Merged 2026-12-07 after you reviewed the amendment wording |
| [#13](https://github.com/exponen-agi/zero-day-hat/pull/13) | T006: engine types generated from `schemas/`; `npm run types:check` runs in the CI test job; only the OSV record types stay hand-written. Overlay `packages` and `evidence` are now non-empty tuples, and `proposed_fix` is null or an object | Merged 2026-12-07 |
| [#14](https://github.com/exponen-agi/zero-day-hat/pull/14) | T032: optional LLM triage, off by default, structured fields only, cached, token budget, a fake provider and a 16-case offline eval (`npm run eval:triage`) | Merged 2026-12-07. Nothing has run against a real model |
| [#15](https://github.com/exponen-agi/zero-day-hat/pull/15) | T024 and T044: offline verification with `@sigstore/verify` and a pinned trust root, configurable identity and issuer, the stored feed re-verified on every load, Node minimum 22.22.2, and the MCP server passes overlays from a verified feed | Merged 2026-12-07. T044 is verified against a real signed bundle (feed `v0.0.1-rc1`, 2026-12-10); the failure-case tests still use `@sigstore/mock` |

### Waiting on you

- Decide on a real triage provider and an API key for T032, and whether to add a `--triage` flag
  and MCP wiring. The wiring would change `contracts/mcp-tools.md`, so it was left out of PR #14.
- **F-03 is done (2026-12-10).** The feed repo's signed-release workflow ran on tag `v0.0.1-rc1`
  (run 48481417273) and published a signed pre-release of 8 unreviewed LLM-drafted overlays. The
  engine verifies it under its default identity (see [`plan.md`](../specs/001-mvp-filter-engine/plan.md)).
  The same workflow has since published `v0.0.1-rc2` (2026-12-21, the 8 overlays reviewed) and
  `v0.0.1-rc3` (2026-12-22, 12 reviewed overlays); the engine verifies `v0.0.1-rc3`. Feed side:
  [`zero-day-hat-feed/intent/NEXT.md`](https://github.com/exponen-agi/zero-day-hat-feed/blob/main/intent/NEXT.md).
- **A stray tag `v0.0.1-rc1` was created in this repo by mistake on 2026-12-10, pointing at
  `487164a`.** When checked with `gh api repos/exponen-agi/zero-day-hat/git/matching-refs/tags` while
  preparing the T035 pull request, no tag existed, so it is already gone (this session did not
  delete it, and does not know who did). If it comes back, deleting it is your decision: it would
  otherwise count as the first tag that F-06 waits for.

## Phase A: decide and de-risk (before writing the engine)

| ID | Task | Why | Done when |
| :-- | :-- | :-- | :-- |
| N-06 | **Waiting on you.** Decide the license for overlays. The terms of each source were read on 2026-11-14 and are in the feed repo's `NOTICE`. Recommendation: CC BY 4.0 for the data (`overlays/`, `rules/`, `watchlist/`), MIT for scripts, because the main inputs (GHSA, PyPA) are CC BY 4.0. Keeping MIT for everything is the simpler alternative. This is not legal advice | The feed is published data, and attribution duties differ by source | The decision is in the feed repo's `GOVERNANCE.md`, and `LICENSE`, `NOTICE` and the README agree with it |
| N-07 | Pick 5 to 10 pilot repos with the owners' permission and define the labelling protocol. The labels format and the runner exist (`evals/pilot/README.md`). Decide in the protocol: do findings dropped at the version match count toward the safe-to-drop rate? Other scanners do not report them either, so counting them inflates the number that decides go or stop. Also decide whether every finding needs two labellers or only the written rule | The go or stop decision needs real repos, and "safe to drop" must be defined before measuring | A table of repos, and a written rule for what counts as a correct drop, checked by two people |
| N-08 | Record baseline output of Dependabot, Trivy, Grype and OSV-Scanner on each pilot repo | Noise reduction means nothing without a baseline | Baseline alert counts per repo are stored with the tool versions used |
| N-09 | **Done 2026-11-14.** Node 22.18 or newer runs the TypeScript sources directly, with the Node test runner and `tsc` for type checks | Task T001 needs it | The choice and the reason are in `plan.md` |

## Phase B: prove the value cheaply

Build only the smallest slice that can produce numbers. Do not build MCP, the skill or fix
proposals yet.

| ID | Task | Spec tasks |
| :-- | :-- | :-- |
| N-10 | **Done 2026-11-14.** npm lockfile parser, OSV client with cache, stage-1 match, and the replay benchmark runner | T011, T014, T015, T021 |
| N-11 | **Replay half done.** Measured 2026-11-14 with `npm run replay`: 22 of 22 vulnerable npm and PyPI cases surfaced, 22 of 22 controls dropped at match, 8 Maven cases not evaluated. This shows stage 1 agrees with OSV on these cases. It says nothing yet about noise reduction. Still to do: the pilot repos (`node packages/bench/src/cli.ts stage1 <package-lock.json>` gives the stage-1 counts; waits on N-07) and the usage check (T017, which needs overlays joined, T016) | T017 (usage only) |
| N-12 | **Early read, not the formal decision.** If stages 1 and 2 remove little on the pilot repos, rethink the approach before building more | none |

The formal go or stop decision stays in `INTENT.md` and happens after v0.1.

## Phase C: build v0.1 through Spec Kit

Work in this order. Each step is one fresh session or subagent, and one small PR.

1. ~~`/speckit-clarify` and `/speckit-analyze` on the spec.~~ Done 2026-11-18: a read-only
   review whose fixes are in the spec, plan, data model and contract.
2. ~~Setup and foundational tasks: T001 to T005, T007.~~ T006 (generated types) is merged 2026-12-07 in
   #13.
3. ~~User story 1, scan and filter: T008 to T022.~~ Done 2026-11-18. `zdh scan` works.
4. User story 2, feed trust: ~~T023, T025, T026, T028~~ done 2026-11-18, ~~T027, T040, T043~~
   done 2026-11-19 (`zdh feed-update` downloads or imports a release). T024 and T044 are merged
   2026-12-07 in #15 after you chose `@sigstore/verify` with a pinned trust root on 2026-12-07.
   They are not verified against a real feed (see "Wave 1" below).
5. User story 4, MCP server and skill: ~~T033, T034, T036~~ done 2026-11-19 (`zdh-mcp`),
   ~~T035~~ done 2026-12-10: the scheduled prompt was run by hand against the real signed feed
   `v0.0.1-rc1`, through `zdh-mcp` and the CLI. It worked, with five disagreements listed (none
   fixed yet) in [`skill-run-2026-12-10.md`](../specs/001-mvp-filter-engine/skill-run-2026-12-10.md).
6. User story 3, explain and propose fix: ~~T029 to T031, T039~~ done 2026-11-19 (`zdh explain`,
   `zdh propose-fix`). T032, the optional LLM triage, is merged 2026-12-07 in #14 without a real
   provider.
7. Polish and validation: T037 and T038. T037 updates the commands table in `AGENTS.md`.

Quality gates to use while building:

- **LLM triage (T032):** use the `eval-harness` skill to build its evals, the `agent-tracing`
  skill to measure tokens and cost, and the `prompt-optimizer` skill for its prompt.
- **Published skill:** the `skill-review` gate must pass before any release.
- **Docs:** the doc-coherence gate. New facts go in one owner file.

## Phase D: feed operations

Tracked in the feed repo's `intent/NEXT.md`. The order across both repos:

| Order | Where | What |
| :-- | :-- | :-- |
| 1 | this repo | N-01 signing decision |
| 2 | this repo | Rule schema (the feed has a draft rule format and no schema yet) |
| 3 | feed repo | ~~First release dry run, then verify the signature as documented~~ Done 2026-12-10 (F-03) |
| 4 | this repo | `pipeline/` that opens overlay PRs on the feed repo (the bundle builder already exists in the feed repo) |
| 5 | feed repo | ~~First 5 to 10 hand-checked overlays~~ Done: 12 overlays, drafted by an LLM and reviewed by a maintainer, in `v0.0.1-rc3` (2026-12-22) |

## Later

v0.2 to v0.5 and their exit criteria are in [`ROADMAP.md`](../ROADMAP.md). Do not start them
before the v0.1 decision.

## harness2: recommendation

harness2 is the research code behind the learning loop (v0.5). The spike on
2026-11-14 read its code and ran a toy adapter offline, and a follow-up on 2026-12-04 ran its own
70 tests and the scoring path offline (see [`specs/harness2-spike.md`](../specs/harness2-spike.md)).
Nothing was run with a real model, so treat the points below as reading and offline runs, not
model testing.

What it exposes (commit `6868817`):

- A harness is an editable tree of eight parts, `c1` to `c8`. The optimizer proposes edits
  to it.
- A `Substrate` protocol runs an agent. Only OpenCode and Codex substrates exist.
- A `BenchmarkAdapter` protocol supplies tasks, runs them, and scores them. It includes
  `validate_tree`, which rejects invalid harness edits with feedback to the optimizer.
- Python `>=3.12,<3.14`, Apache 2.0.

**Recommendation: depend on it, pinned to a commit, and write our own adapter in `learning/`.**

- Our adapter turns CVE-replay and labelled findings into tasks. Our triage prompts, rules
  and skill files are the editable tree.
- `validate_tree` is the likely place to enforce "the optimizer cannot touch guardrails or
  the approval gate". Confirm this in the spike.
- A fork turns every upstream change into merge work. The extension points exist, so
  forking is not needed yet.
- Sync policy: pin the commit, and run a scheduled workflow that opens a bump PR for a
  person to review. Never track upstream's default branch automatically.

Fork instead only if one of these is true after the spike:

- An adapter cannot live outside the harness2 package.
- `validate_tree` cannot enforce the guardrail lock.
- There is no usable path to a model we are allowed to use (only OpenCode and Codex
  substrates ship).

Spike questions (answered in [`specs/harness2-spike.md`](../specs/harness2-spike.md)):

1. Can an adapter be defined outside the package and registered with it?
2. Is `validate_tree` called on every proposed edit, including the composer's final one?
3. Which of `c1` to `c8` holds guardrails, and can it be made read-only?
4. Can OpenCode run with an Anthropic model, and what does one small run cost?
5. How much code would a toy CVE-triage adapter take?

Risks: it is research code, and its own README does not present it as an official product.
The learning loop is the last milestone, so none of this blocks v0.1.

## Repo settings checklist (only you can do these)

- [ ] Branch protection on `main` in both repos: require a pull request and the CI checks
  (`gates`, `markdown`, `schema-validate` here, `validate` in the feed repo).
- [ ] Turn on private vulnerability reporting. `SECURITY.md` relies on it.
- [ ] Turn on GitHub Discussions. `SUPPORT.md` says "if enabled".
- [ ] Turn on secret scanning with push protection and Dependabot alerts. Dependabot version
  updates are already opening pull requests.
- [ ] Set the repository description and topics.

## Known gaps

- The feed's rule format is still draft v0. It now has a schema (`schemas/rule.schema.json`), also draft.
- The skill in `skills/zero-day-hat/` calls `feed_status`, `scan`, `explain_finding` and
  `propose_fix`, and all four exist in `zdh-mcp`. Its scheduled run was run by hand on 2026-12-10
  against the real signed feed (T035, [record](../specs/001-mvp-filter-engine/skill-run-2026-12-10.md)).
  Not tested: a real scheduler, the "no change since last run" step, and a model (not a script) following
  the prompt. Defects found and not yet fixed: `contracts/mcp-tools.md` still says the build cannot
  verify a feed, the skill never says how a feed gets into the cache (`zdh feed-update`, which MCP lacks),
  and an unreviewed draft's exploit status is shown without a marker.
- The feed's `schemas/` is a copy. Nothing yet detects drift from this repo.
- The link check in CI runs offline, so remote links are not checked.
- Maven replay cases are in the dataset and checked against OSV, but the engine does not evaluate
  them until Maven version rules exist.
- Stage 1 makes one OSV request per package on a first scan. Speed and OSV rate limits on a large
  repository are unmeasured.
- **OSV lookups and the constitution.** Constitution 1.1.0 (#12, merged 2026-12-07) amends
  principle II to allow them, and `intent/INTENT.md` now matches (#16, merged).
- ~~**Decision needed: the feed repo is private.**~~ Both repositories are public (checked
  2026-12-22), and `zdh feed-update --tag v0.0.1-rc3` downloads and verifies the release. Still
  open: CI does not check out the feed repo, so the feed contract test (T027) skips there, and
  every feed release is a pre-release, so plain `zdh feed-update` (`latest`) gets HTTP 404.
- The usage stage can drop only a direct npm dependency that no other installed package requires
  and that no source file imports, from a reviewed overlay. All 12 overlays are reviewed; only
  systeminformation and mongo-express name symbols that can drop. Python dependencies never drop at
  usage. Exposure never drops.
- Scanning a repository also scans its test fixtures, so fake package names reach OSV.
- `npm audit` reports three linked Windows-only `cross-spawn` advisories: GHSA-ghv9-86vm-4v8m
  (critical), GHSA-m6qr-m48x-3xhh and GHSA-w3gc-668g-rf8f (high). They are reached only through the
  dev dependency `@modelcontextprotocol/client` via `@zero-day-hat/mcp-server`; the production audit
  shows 0 findings. The only use is one test that spawns the MCP entry point with fixed arguments,
  so it is not reachable. Installed 7.0.6, fixed in 7.1.1 or later. `npm audit fix` changes only
  `package-lock.json` (to 7.1.2) and the tests pass (238 pass, 1 skipped). Recommendation: fix it
  with the next dependency bump, as a one-file lockfile PR. Windows behaviour and `overrides` were
  not tried.
- One test is skipped in `npm test`. It has not been investigated.
- `min_engine_version` in the feed bundle builder is still the placeholder `0.0.0`.
- Triage (#14, merged) has no real provider, no `--triage` flag and no MCP wiring, and has never
  run against a real model.

## Tooling provenance

- Spec Kit: `specify-cli` 1.3.2, initialised with the Claude integration.
- Cookbook skills: installed from `exponen-agi/ai-engineering-cookbook` commit
  `613b7fdb55cf807ddf80443061219cae2c6bfe25`. The npm release (0.1.1) lacked skill-review,
  eval-harness and agent-tracing, so those three came from the repository.
- The prompt-optimizer session-gate hook is intentionally not installed.

## How to resume

1. Open the repo in your coding agent. It reads `AGENTS.md`, which points here.
2. Work the "Start here" list in order. Tick items off in this file in the same pull request
   as the work.
3. For code, follow Phase C: clarify, analyze, then implement one story at a time.
4. Before pushing, run `npm run check`, `npm run typecheck`, `npm test` and
   `npx markdownlint-cli2 "**/*.md"`.
