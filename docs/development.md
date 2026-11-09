# Development

The project is pre-alpha. There are no packages yet, so development today means docs,
specs, schemas, skills and evals. Product scope is owned by
[`intent/INTENT.md`](../intent/INTENT.md) and working rules by [`AGENTS.md`](../AGENTS.md).

## Prerequisites

- Node.js 22 or newer.
- Python 3.13 and [uv](https://docs.astral.sh/uv/), for the feed pipeline and schema
  validation when those exist.
- [Spec Kit](https://github.com/github/spec-kit): `uv tool install specify-cli`. The
  repository was already initialised with `specify init --here --integration claude`, so
  you do not need to run that again.
- An agent that reads `AGENTS.md`. The skills below are written for Claude Code.

There are no runtime dependencies to install. `package.json` is private and has none.

## Skills used to build this repo

Located in `.claude/skills/`. Do not edit them by hand.

| Skill | Use it to |
| :-- | :-- |
| `doc-coherence` | Keep each fact in one place and detect drift between docs |
| `skill-review` | Review a skill folder before trusting or publishing it |
| `eval-harness` | Build and run evals for agent behaviour |
| `agent-tracing` | Add and check OpenTelemetry GenAI tracing |
| `prompt-optimizer` | Improve prompts against an eval set |
| `speckit-*` | Spec-first workflow: constitution, specify, clarify, plan, tasks, analyze, checklist, implement, converge |

## Gates

Run from the repository root:

```sh
npm run check
```

This runs the four gates below in order. Each can be run alone.

| Script | Command |
| :-- | :-- |
| `check:docs` | `node scripts/check-doc-coherence.js --strict` |
| `check:skills` | `node scripts/check-skills.js skills --strict`, skipped while `skills/` does not exist |
| `check:evals` | `node scripts/check-evals.js evals --strict` |
| `check:semconv` | `node scripts/check-semconv.js templates/tracing --strict` |

Markdown lint: `npm run lint:md` (markdownlint-cli2, config in `.markdownlint-cli2.jsonc`).

CI additionally checks links and, when `schemas/*.json` exist, validates them against the
JSON Schema 2020-12 metaschema with `uvx check-jsonschema --check-metaschema`.

## Layout

See section 6 of [`AGENTS.md`](../AGENTS.md) for the directory map. The contribution
process is in [`CONTRIBUTING.md`](../CONTRIBUTING.md).
