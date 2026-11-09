# Next steps

> **Resume here.** This is the ordered list of what to do next, with the reasoning.
> Last updated 2026-11-09. It owns "what is next". Milestones and exit criteria are in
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

- [ ] **N-01 Answer the three open spec questions.** Recommended defaults for v0.1:
  - Ecosystems: npm and PyPI only, then Maven right after, because the replay cases include it.
  - Usage stage: import and symbol-reference check only. Defer call graphs.
  - Signing: cosign keyless through GitHub Actions OIDC. No key to store or rotate.

  Record the answers in `specs/001-mvp-filter-engine/spec.md` and `research.md` (task T004).
- [ ] **N-02 Confirm the maintainer handle.** `cloudbloqavi` appears in `GOVERNANCE.md` and
  `CODEOWNERS` in both repos. It was an inference.
- [ ] **N-03 Verify the CVE-replay dataset against OSV,** then grow it to 20 to 30 cases
  (task T022). Every case is marked `unverified_against_osv` today and the event-stream entry
  has a placeholder ID.
- [ ] **N-04 Run the harness2 spike** (half a day, questions below).
- [ ] **N-05 Do the repo settings checklist** (below). Only you can do these.

## Phase A: decide and de-risk (before writing the engine)

| ID | Task | Why | Done when |
| :-- | :-- | :-- | :-- |
| N-06 | Decide the license and attribution for overlays derived from OSV and GHSA data. Check each source's terms | The feed is published data, and attribution duties differ by source | `NOTICE` in the feed repo names each source and its terms, and the decision is in `GOVERNANCE.md` |
| N-07 | Pick 5 to 10 pilot repos with the owners' permission and define the labelling protocol | The go or stop decision needs real repos, and "safe to drop" must be defined before measuring | A table of repos, and a written rule for what counts as a correct drop, checked by two people |
| N-08 | Record baseline output of Dependabot, Trivy, Grype and OSV-Scanner on each pilot repo | Noise reduction means nothing without a baseline | Baseline alert counts per repo are stored with the tool versions used |
| N-09 | Choose the TypeScript toolchain (Node 22 with a test runner, or Bun for build and test) and record it in `plan.md` | Task T001 needs it, and AGENTS.md says to keep code Node-compatible | The choice and the reason are in `plan.md` |

## Phase B: prove the value cheaply

Build only the smallest slice that can produce numbers. Do not build MCP, the skill or fix
proposals yet.

| ID | Task | Spec tasks |
| :-- | :-- | :-- |
| N-10 | npm lockfile parser, OSV client with cache, stage-1 match, and the replay benchmark runner | T011, T014, T015, T021 |
| N-11 | Run the replay set and the pilot repos through stage 1 and the import-level usage check. Record counts as measurements, not claims | T017 (usage only) |
| N-12 | **Early read, not the formal decision.** If stages 1 and 2 remove little on the pilot repos, rethink the approach before building more | none |

The formal go or stop decision stays in `INTENT.md` and happens after v0.1.

## Phase C: build v0.1 through Spec Kit

Work in this order. Each step is one fresh session or subagent, and one small PR.

1. `/speckit-clarify` on the spec, then `/speckit-analyze` for cross-artifact consistency.
2. Setup and foundational tasks: T001 to T007.
3. User story 1, scan and filter: T008 to T022. Tests first, as the constitution requires.
4. User story 2, feed trust: T023 to T028. This needs the signing answer from N-01.
5. User story 4, MCP server and skill: T033 to T036. Do this before user story 3 because the
   server is what users touch. The spec's priority order allows it, and `explain_finding`
   can follow.
6. User story 3, explain and propose fix: T029 to T032. `propose_fix` must leave the working
   tree byte-identical.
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
| 4 | this repo | `pipeline/` that opens overlay PRs on the feed repo (T027 covers the bundle builder) |
| 5 | feed repo | First 5 to 10 hand-checked overlays |

## Later

v0.2 to v0.5 and their exit criteria are in [`ROADMAP.md`](../ROADMAP.md). Do not start them
before the v0.1 decision.

## harness2: recommendation

harness2 is the research code behind the learning loop (v0.5). I read its code on
2026-11-09 and did not run it, so treat the points below as reading, not testing.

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

Spike questions (answer in a short note under `specs/`):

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

- The feed's rule format has no schema (`rule-format.md` is draft v0).
- The skill in `skills/zero-day-hat/` refers to MCP tools that do not exist yet.
- The feed's `schemas/` is a copy. Nothing yet detects drift from this repo.
- The signed-release workflow in the feed repo has never run.
- The link check in CI runs offline, so remote links are not checked.
- The replay dataset is unverified (N-03).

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
4. Before pushing, run `npm run check` and `npx markdownlint-cli2 "**/*.md"`.
