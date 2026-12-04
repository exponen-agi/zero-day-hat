# harness2 spike (N-04)

Answers the five spike questions in [`intent/NEXT.md`](../intent/NEXT.md). Date: 2026-11-14.
Code read: `cloudbloqavi/harness2` at commit `6868817518876de8fd170c6a8354daca273b6191`
(the commit NEXT.md names). All `file:line` references are to that commit.

**Result: none of the three "fork instead" conditions is met. Keep the recommendation:
pinned dependency, our own adapter in `learning/`.**

## How each claim was checked

- **Read**: I read the code at the lines cited.
- **Ran**: I ran harness2's own code offline (`python3 -I`, Python 3.13.18, no install, no
  network, no model calls) with a 94-line toy adapter kept outside the clone and a scripted
  stand-in for the optimizer. The toy "agent" is a Python script, not OpenCode.
- **Not verified**: listed at the end. Nothing here was tested with a real model.

## 1. Can an adapter live outside the package? Yes, but not through the CLI

- Read: `BenchmarkAdapter` is a `typing.Protocol` (`harness2/core/spec.py:200-250`), so any
  class with the right methods qualifies. No subclassing and no registry exist.
- Read: there is nothing to "register with". The `harness2` CLI hard-codes three benchmarks
  (`harness2/cli/_common.py:30`, `45-67`), and its preflight fails for any other name
  (`harness2/preflight.py:57-58`).
- Read: harness2's own demo shows the supported route. It builds an adapter and calls the
  library function `run_domain` directly (`harness2/cli/demo.py:36-48`, `harness2/demo.py:42`).
- Ran: the toy adapter, defined outside the package, passed `isinstance(…, BenchmarkAdapter)`
  and completed 2 tasks in both modes through `harness2.core.schedule.run_domain`, 0 failed.

Consequence: we write a small driver script of our own instead of using the `harness2` command.

## 2. Is `validate_tree` called on every proposed edit? Yes, including the composer's

- Read: one call site, `harness2/core/recursion.py:134`, inside `_accept_tree` (`114-138`).
  `_run_stage` calls it at `:236`, and every proposal goes through `_run_stage`: candidates
  (`:383`, `:498`), the parallel composer (`:423`) and the sequential composer (`:552`).
- Read: a rejected edit gets one retry with our error text fed back (`:36`, `:187-196`). After
  that the stage falls back to the previous accepted tree (`:252-262`).
- Ran: 2 tasks x 2 modes x 3 stages x 2 attempts gave exactly 24 `validate_tree` calls. The
  composer stages (`agg1`, `c1`) were rejected and retried like the others.

Not covered by `validate_tree` (read): the base tree we supply (`core/schedule.py:671`), and
a saved harness re-read from disk on resume (`core/schedule.py:226`). Both are trees that we
wrote or that already passed, but a file edited on disk between runs is not re-checked.

## 3. Which part holds guardrails, and can it be locked? `guardrails.md`; yes, with limits

- Read: on the OpenCode surface the guardrails are one file, `guardrails.md`, always loaded
  (`harness2/substrate/opencode.py:44-49`). The optimizer prompt labels it "c6 always-on
  rules" (`harness2/core/prompts.py:425`); skills are also c6 (`:428`). On the Codex surface
  there is no separate file: rules live inside `AGENTS.md` (`prompts.py:475`), so a file-level
  lock is only possible on OpenCode.
- Read: `c2` is not an editable part. The only mention says context policy is "NOT
  injectable" (`third_party/jb_runner/harness_baseline_oc/harness.yaml:18`).
- Read: `validate_tree` receives only the new tree (`core/spec.py:242`), so the adapter must
  keep its own copy of the base and compare.
- Ran: a lock of the form "`guardrails.md` must be byte-identical to base, else `ValueError`"
  held. A scripted optimizer that rewrote `guardrails.md` on every attempt was rejected in all
  12 stages; all 16 harness directories written to disk kept the base file. When it reverted
  the file on retry, its other edits were accepted.

Limits that change the design (read, not tested):

- **The lock checks the returned files. It is not a sandbox.** The optimizer session runs as
  an agent with file access (`core/proposer.py:205-207`, `:261-263`), and the edited tree can
  add scripts (c7) and plugins (c8) that run code during rollouts (`prompts.py:430-431`).
- **So the approval gate must not be a file in the tree.** I disagree with NEXT.md on this
  point: `validate_tree` can lock guardrail *text*, but the approval gate has to be code in
  our engine that harness2 never sees. Lock every path that the gate reads, not one file.
- harness2 itself appends "load this skill" lines to `guardrails.md` before validation
  (`recursion.py:122`, `opencode.py:59`, `core/tree.py:192-213`). A byte-exact lock therefore
  rejects any new skill not already named in `systemprompt.md`. The retry message can say so.
- The retry workspace still contains the rejected edit (`recursion.py:232-238`); the optimizer
  must undo it. Ran: an optimizer that did not undo it fell back on every stage.

## 4. Can OpenCode run with an Anthropic model, and what does a small run cost?

- Read: models are OpenCode `provider/model` strings from `HARNESS2_SOLVER_MODEL` and
  `HARNESS2_IMPROVER_MODEL` (`harness2/config.py:100-102`, `.env.example:11-16`), passed as
  `--model` (`core/proposer.py:278-279`).
- Read: there is an explicit `anthropic` provider entry that passes `ANTHROPIC_API_KEY` and
  `ANTHROPIC_BASE_URL` through to OpenCode (`config.py:232-234`, `substrate/opencode.py:284`).
  A Google project is required only for `google-vertex` models (`config.py:186-188`).
- Read: the documented, presumably exercised setup is different: Gemini on Vertex as the
  agent, Claude on Vertex or Gemini as the optimizer (`docs/SETUP.md:55-56`). The separate
  `claude_cli` channel is Vertex-only (`core/proposer.py:98-106`).
- Cost: **not measured; I made no model calls and the repo contains no prices.** What the
  code fixes is the call count per task and mode at budget `k`: `4k` agent runs and `3k`
  optimizer sessions (`core/ledger.py:26-33`), each session retried up to 2 x 2 times
  (`recursion.py:36`, `config.py:178`), plus one selection and one experience call
  (`core/selection.py:333`, `:482`). Each session may take 120 steps (`core/spec.py:43`).
  Smallest run: 1 task, `k=1`, one mode. harness2 sums the cost OpenCode reports
  (`core/proposer.py:479-493`), so the first real run prints its own figure.

So a path to an Anthropic model exists in code. Whether it works is not verified.

## 5. How much code would a toy CVE-triage adapter take?

| Adapter | Lines | Agent it runs |
| :-- | --: | :-- |
| `harness2/demo.py` `DemoAdapter` (`:42-119`) | 78 | local Python script |
| Spike toy adapter with guardrail lock (ran) | 94 | local Python script |
| `benchmarks/lab.py` | 1025 | OpenCode and Codex |
| `benchmarks/workbuddy.py` (+ `wb_render.py`) | 1029 (+577) | OpenCode and Codex |
| `benchmarks/jobbench.py` (+ `jb_opencode_runner.py`) | 1184 (+347) | OpenCode and Codex |

- A deterministic toy (labelled findings in, verdict out, exact-match score) is about 100
  lines. Methods needed: `tasks`, `domain_of`, `task_prompt`, `task_files`, `execute`,
  `delivered`, `trajectory`, `deliverable_text`, `deliverable_files`, `base_harness`,
  `validate_tree`, `score`, plus a `BenchSpec`.
- An adapter that runs a real OpenCode agent must also supply the launcher
  (`substrate/opencode.py:292-297`). The shipped ones lean on about 1,000 further lines in
  `third_party/lab_runner/opencode/`. **My estimate, not measured: 300 to 500 lines** for one
  substrate, one install mode and a deterministic scorer.
- The first toy adapter and driver were throwaway files in a session scratchpad and are gone.
  The follow-up's toy adapter is kept in [`harness2-spike/`](harness2-spike/) so its result
  can be reproduced. It is spike code: rewrite it under a spec, do not copy it.

## Fork conditions

| Condition in NEXT.md | Met? | Basis |
| :-- | :-- | :-- |
| Adapter cannot live outside the package | No | Ran (question 1) |
| `validate_tree` cannot enforce the guardrail lock | No, for files in the tree | Ran (2, 3) |
| No usable path to a model we may use | No, by reading only | Read (question 4) |

## Not verified

- Any run with a real model, OpenCode, Bun, or the `harness2-setup` install. Cost is unknown.
- That `anthropic/<model>` works end to end with the pinned OpenCode checkout.
- ~~The scoring path.~~ Run on 2026-12-04, see the follow-up below.
- Whether a real optimizer obeys the lock message on retry, or just burns both attempts.
- The Codex surface, the experience library with real entries, and resume after a crash.
- ~~harness2's own test suite.~~ Run on 2026-12-04, see the follow-up below.

## Follow-up: tests and the scoring path (2026-12-04)

Closes two items from "Not verified". Same commit (`6868817518876de8fd170c6a8354daca273b6191`),
Python 3.13.18, no install, no network, no model calls.

### harness2's own tests

Ran `PYTHONPATH=$PWD python3 -m unittest discover -s tests` from the clone root:
**70 tests, OK, 32 seconds.** No install was needed: `pyproject.toml` declares
`dependencies = []` (the `render` and `bridge` extras are optional) and the tests use only
`unittest`. `tests/` is not a package, so `discover -t .` fails.

These tests drive harness2's own demo adapter through failure, retry and resume paths. They
say nothing about an adapter of ours.

### Scoring path, with a toy adapter

The toy adapter (`harness2-spike/toy_triage.py`, fake `EXAMPLE-n` findings, a local script as
the "agent") adds a `score` method. The driver runs the real workflow, then the real judge
functions: `core.judge.judge_selections` and, from `cli/judge.py`, `collect_selections`
(`:98`), `_load_rows` and `_merge` (`:67`). It cannot use the `harness2-judge` command itself:
that resolves only built-in benchmark names through `make_adapter` (`cli/judge.py:174`).

| Check | Result |
| :-- | :-- |
| `score()` is called during the workflow | No: 0 calls across 42 rollouts |
| `score()` is called once per selection, on `chosen_run_dir` only | Yes: 6 calls for 3 tasks x 2 modes |
| `score()` returns `None` | Ungraded (`n_passed` is `None`, error "judge returned nothing"), not a zero |
| `score()` raises | Ungraded, error recorded |
| A failed re-judge of an already graded selection | The graded row is kept by `_merge` |
| Rows that failed before, judged again by a healthy judge | Graded |
| The adopted harness is what gets scored | Yes: the task the base harness gets wrong scores 1/1 |

Two negative controls (`harness2-spike/negative_control.py`):

- **Optimizer edit disabled:** the two wrong tasks score a graded **0/1**, so a real zero is
  distinct from an ungraded row and the checks above can fail.
- **Selector raises:** the selection is marked failed and the row is ungraded with "selection
  did not complete successfully". It is not a zero.

### What this changes

1. **We write our own judge driver.** The CLI cannot be pointed at our adapter. `_merge` and
   `_load_rows` are underscore names, so either pin the commit and test them, or copy the
   roughly 20 lines of merge logic.
2. **Ungraded rows leave the denominator** (module docstring of `core/judge.py`). A failing
   selector or judge removes tasks from the mean instead of lowering it. Our driver must print
   the ungraded count next to every mean.
3. **Running both modes costs 7k rollouts per task, not 8k.** The ledger budgets `R = 4k` per
   mode: `k` shared base, `2k` candidates, `k` finals (`core/ledger.py`, `expected_rollouts`).
   The base rollouts are shared, so at `k=2` the toy run executed 8 (parallel) + 6 (sequential)
   = 14 per task. This refines question 4 above.
4. **`score()` contract.** Return a dict with `n_passed`, `n_criteria` (must be above zero to
   count as graded) and optionally `all_pass`. Zero passes is a valid grade. `None` or an
   exception is a judge failure.

### Still not verified

- Anything with a real model or OpenCode, so cost is still unknown. The rollout counts above
  fix how many calls a run makes, not what they cost.
- That `anthropic/<model>` works end to end, the Codex surface, and the experience library
  with real entries.
- Whether a real optimizer obeys the lock message on retry.
- Resume after a crash with our adapter. harness2's own tests cover resume with its demo
  adapter only.

### Reproduce

From a clone of `cloudbloqavi/harness2` at the commit above, with `S` set to the path of
`specs/harness2-spike` in this repo:

```bash
H=$PWD
PYTHONPATH=$H python3 -m unittest discover -s tests
PYTHONPATH=$H:$S python3 $S/drive.py /tmp/triage-run
PYTHONPATH=$H:$S python3 $S/negative_control.py /tmp/neg-run
```
