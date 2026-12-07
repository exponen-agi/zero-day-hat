# Next steps

> **Resume here.** This is the ordered list of what to do next, with the reasoning.
> Last updated 2026-12-07. It owns "what is next". Milestones and exit criteria are in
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
2. ~~Setup and foundational tasks: T001 to T005, T007.~~ Still open: T006 (generated types).
3. ~~User story 1, scan and filter: T008 to T022.~~ Done 2026-11-18. `zdh scan` works.
4. User story 2, feed trust: ~~T023, T025, T026, T028~~ done 2026-11-18, ~~T027, T040, T043~~
   done 2026-11-19 (`zdh feed-update` downloads or imports a release). Still open: T024. Signature
   checking
   waits on **your choice of Sigstore library (T044)**: `@sigstore/verify` with a pinned trust
   root (about 4 packages, works offline, recommended) or `sigstore` (about 43 packages, fetches
   its trust root from a new host). Either raises the Node minimum to 22.22.2.
5. User story 4, MCP server and skill: ~~T033, T034, T036~~ done 2026-11-19 (`zdh-mcp`). Still
   open: T035, the scheduled prompt run by hand. **Decide first:** the skill stops when the feed
   is not verified, and this build never verifies one, so the run always stops at step 1. Keep
   that rule, or report the failure and continue with a match-only scan?
6. User story 3, explain and propose fix: ~~T029 to T031, T039~~ done 2026-11-19 (`zdh explain`,
   `zdh propose-fix`). Still open: T032, the optional LLM triage.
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
| 3 | feed repo | First release dry run, then verify the signature as documented |
| 4 | this repo | `pipeline/` that opens overlay PRs on the feed repo (the bundle builder already exists in the feed repo) |
| 5 | feed repo | First 5 to 10 hand-checked overlays |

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
  `propose_fix`, and all four exist in `zdh-mcp`. Its scheduled run has never been run by hand
  (T035). The engine never verifies a feed signature until T044 lands, so the skill's "stop when
  the feed is not verified" step always stops.
- The feed's `schemas/` is a copy. Nothing yet detects drift from this repo.
- The signed-release workflow in the feed repo has never run.
- The link check in CI runs offline, so remote links are not checked.
- Maven replay cases are in the dataset and checked against OSV, but the engine does not evaluate
  them until Maven version rules exist.
- Stage 1 makes one OSV request per package on a first scan. Speed and OSV rate limits on a large
  repository are unmeasured.
- **Decision needed: OSV lookups and the constitution.** Principle II allows only the feed
  download and LLM calls, but the engine sends package names (never versions or paths) to
  api.osv.dev. Either amend principle II to allow it, or find another advisory source.
- **Decision needed: the feed repo is private.** CI cannot check it out, so the feed contract
  test (T027) skips there, and `zdh feed-update` cannot download a release for anyone not signed
  in to GitHub. The feed is meant to be published data: make the repo public, or give CI a read
  token and accept that downloads need credentials.
- The usage stage can drop only a direct npm dependency that no other installed package requires
  and that no source file imports, from a reviewed overlay. No overlay is reviewed yet, and Python
  dependencies never drop at usage. Exposure never drops.
- Scanning a repository also scans its test fixtures, so fake package names reach OSV.
- Engine types are hand-written to mirror the schemas (T006 will generate them).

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
