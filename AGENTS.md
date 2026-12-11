# AGENTS.md

Operating instructions for coding agents working in this repository. Read this file before
every task. It follows the [AGENTS.md](https://agents.md) open standard, and its structure
is adapted from [FerroxLabs/agents-md](https://github.com/FerroxLabs/agents-md).
`CLAUDE.md` only points here.

**Working code only. Finish the job. Plausibility is not correctness.**

What this project is, in one page, is in [`intent/INTENT.md`](intent/INTENT.md). Read it
before proposing design changes. It wins over this file on product questions.

**Resuming work? Start at [`intent/NEXT.md`](intent/NEXT.md).** It is the ordered list of next steps.

---

## 0. Non-negotiables

1. **No flattery, no filler.** Start with the answer or the action.
2. **Disagree when you disagree.** If a premise is wrong, say so before doing the work.
3. **Never fabricate.** Not file paths, commit hashes, API names, test results, library
   functions, CVE or GHSA identifiers, package versions or advisory contents. If you do not
   know, read the file, run the command, query the source, or say "I don't know".
4. **Stop when confused.** If a task has two plausible readings that change the output, ask.
5. **Touch only what you must.** Every changed line traces to the request.

## 1. How we work: spec first

This repo uses [Spec Kit](https://github.com/github/spec-kit). Features are specified before
they are built.

1. `/speckit-constitution` principles live in `.specify/memory/constitution.md`.
2. `/speckit-specify` then `/speckit-plan` then `/speckit-tasks` produce `specs/<NNN-name>/`.
3. `/speckit-implement` builds from the tasks. `/speckit-converge` checks the result.

Do not start non-trivial implementation without a spec and plan in `specs/`. State a short
plan first, with a verification check per step. Read the files you will touch and their
callers. Use subagents for exploration so the main context stays clean.

## 2. Simplicity and surgical changes

- No features, abstractions, config or hooks beyond what was asked.
- If 200 lines could be 50, rewrite before showing it. Prefer deleting code.
- Do not refactor, reformat or "improve" adjacent code. Clean up only orphans your change
  created. Mention pre-existing dead code instead of removing it.
- Match existing style exactly.

## 3. Goal-driven execution

Turn a vague ask into something verifiable, then loop until verified.

- "Fix the bug" becomes "write a failing test that reproduces it, then make it pass".
- "Add validation" becomes "write tests for invalid input, then make them pass".
- Run the verification and read the output. Never report done from a plausible diff.
- If verification fails, fix the cause, not the test.

## 4. Project rules that are specific to Zero-Day Hat

- **Relevance over coverage.** Do not copy advisory databases into this repo or the feed repo.
  Advisory facts stay upstream (OSV, GHSA, KEV). We store overlays keyed by advisory ID.
- **Local first.** The engine must never send source code, file paths or repository names off
  the machine. The allowed outbound traffic, including OSV lookups, is listed in
  [constitution principle II](.specify/memory/constitution.md).
- **LLM last.** Deterministic matching first. The LLM sees only survivors, structured fields
  not raw advisory text, and results are cached by advisory ID and overlay version.
- **A person approves every fix.** Dry run, then explicit approval, then a new branch and a
  PR. Never push to a default branch. Never auto-merge.
- **Never silently drop.** Every filtered-out advisory is logged with a reason.
- **Signed knowledge.** Verify feed signatures before use. Learned changes are proposals.
  The learning loop must not be able to edit guardrails or the approval gate.
- **Evidence for overlays.** An overlay or rule without a source link is rejected.
- **Passive before active.** No active probing (DAST-style) code without a written scope
  design and an opt-in per target.

## 5. Stack and commands

- Engine, MCP server, CLI, collector: TypeScript on Node 22.22.2 or newer, run directly by Node
  with no build step. The reason is in `specs/001-mvp-filter-engine/plan.md`.
- Feed pipeline and learning loop: Python 3.13 with `uv`.
- Schemas: JSON Schema in `schemas/`. They are the contract between the two languages.

| Task | Command |
| :-- | :-- |
| Doc coherence gate | `npm run check:docs` |
| Skill gate | `npm run check:skills` |
| Eval gate | `npm run check:evals` |
| Tracing name gate | `npm run check:semconv` |
| All gates | `npm run check` |
| Markdown lint | `npm run lint:md -- "**/*.md"` |
| Install (once) | `npm ci` |
| Generate types from schemas | `npm run types:generate` |
| Generated types up to date | `npm run types:check` |
| Type check | `npm run typecheck` |
| Unit and contract tests | `npm test` |
| Replay benchmark (calls OSV, cached) | `npm run replay` |
| Check the replay dataset against OSV | `npm run replay:verify` |
| LLM triage eval (offline, fake provider) | `npm run eval:triage` |
| Scan a repository (calls OSV, cached) | `npm run zdh -- scan <path>` |
| Feed status | `npm run zdh -- feed-status` |
| Install or update the feed (downloads a GitHub release; `--from-dir <dir>` imports one) | `npm run zdh -- feed-update` |
| Explain a finding from the last scan | `npm run zdh -- explain <finding-id> [path]` |
| Propose a fix as a dry run | `npm run zdh -- propose-fix <finding-id> [path]` |
| Run the MCP server (stdio) | `npx zdh-mcp` (or `node packages/mcp-server/src/server.ts`), started in the repository to scan |

Pipeline commands arrive with the first Python package. Add them here when they exist, not
before.

## 6. Layout

- `intent/` product intent. `specs/` Spec Kit features. `.specify/` Spec Kit config.
- `docs/` human documentation and diagrams. `schemas/` JSON Schemas.
- `skills/` skills we publish. `.claude/skills/` skills we use to build this repo.
- `packages/` TypeScript packages. `pipeline/` and `learning/` Python (when they exist).
- Do not edit `.specify/` templates or `.claude/skills/` vendored skills by hand.

## 7. Conventions

- Conventional Commits. Subject under 72 characters, body explains why.
- Docs state each fact once. Link to the owner instead of restating it. The doc-coherence
  gate enforces this through `coherence.config.json`.
- Diagrams are Mermaid in Markdown, plus theme-aware SVG in `docs/diagrams/`.
- Every user-visible change updates `CHANGELOG.md`.

## 8. When to ask, when to proceed

Ask when a request has two readings that change the output, touches something versioned or
load-bearing, needs a credential or a production resource, or conflicts with its own goal.
Proceed when the task is trivial and reversible, or the ambiguity can be settled by reading
the code or running a command.

## 9. Session hygiene

Context is the constraint. After two failed corrections on one issue, stop, summarize what
you learned, and ask for a reset with a sharper prompt.

## 10. Project learnings

Append a one-line, concrete rule here when the user corrects your approach. Tighten an
existing line instead of adding a duplicate. Prune lines that no longer prevent a mistake.
Keep this file under 200 lines.

- (empty)
