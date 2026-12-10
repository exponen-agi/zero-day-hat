# Development

How to set up this repository, run its checks and find your way around the code.

Product scope is owned by [`intent/INTENT.md`](../intent/INTENT.md). Working rules are in
[`AGENTS.md`](../AGENTS.md), and the contribution process is in
[`CONTRIBUTING.md`](../CONTRIBUTING.md).

## Prerequisites

| Tool | Needed for |
| :-- | :-- |
| Node.js 22.22.2 or newer | Everything. TypeScript runs directly in Node; there is no build step |
| Python 3.13 and [uv](https://docs.astral.sh/uv/) | Optional. Only to validate `schemas/*.json` the way CI does |
| [Spec Kit](https://github.com/github/spec-kit) (`uv tool install specify-cli`) | Optional. Only for spec work. The repo is already initialised; do not run `specify init` again |
| An agent that reads `AGENTS.md` | Optional. The skills below are written for Claude Code |

## Setup

```sh
npm ci
```

This installs the workspace packages, their runtime dependencies (Sigstore verification,
semver and PEP 440 version handling, YAML and JSON Schema parsing, the MCP server SDK) and
the dev tools (TypeScript, the type generator). Nothing is published to npm; every package is private.

## Commands

Run from the repository root. Each command matches a script in [`package.json`](../package.json).
The last column is what the command printed when these docs were refreshed on 2026-12-10.

| Command | What it does | Network | Last result |
| :-- | :-- | :-- | :-- |
| `npm test` | Unit, contract and integration tests of every package | None | 281 pass, 0 fail |
| `npm run typecheck` | `tsc --noEmit` over the whole repo | None | Pass |
| `npm run types:check` | Fails if `packages/engine/src/types/` is out of date with `schemas/` | None | `types:check ok (5 schemas)` |
| `npm run types:generate` | Regenerates those types after you change a schema | None | Not run |
| `npm run check` | The four gates below | None | Pass |
| `npm run lint:md` | markdownlint-cli2, config in `.markdownlint-cli2.jsonc` | Downloads the linter once | Pass |
| `npm run eval:triage` | Scores the LLM triage library on 16 cases with the offline fake provider | None | `16/16 pass, threshold 1` |
| `npm run replay` | Replay benchmark: stage 1 (match) only, on `evals/cve-replay.json` | OSV, cached 24 hours | 52 cases, 44 evaluated (8 Maven not supported), 22/22 surfaced, 22/22 dropped at match |
| `npm run replay:verify` | Checks the replay dataset itself against OSV | OSV | Not run |
| `npm run zdh -- <command>` | The CLI. Prints usage when run with no command | OSV on `scan`; GitHub on `feed-update` | Usage printed |

`npm run zdh -- scan .` scans this checkout, because npm runs scripts from the package root.
Pass an absolute path to scan another repository.

## Gates

`npm run check` runs these in order. Each can be run alone.

| Script | Command |
| :-- | :-- |
| `check:docs` | `node scripts/check-doc-coherence.js --strict` |
| `check:skills` | `node scripts/check-skills.js skills --strict` |
| `check:evals` | `node scripts/check-evals.js evals --strict` |
| `check:semconv` | `node scripts/check-semconv.js templates/tracing packages/engine/src/llm --strict` |

CI also runs a link check (lychee, offline, with `#anchor` checks) and validates
`schemas/*.json` against the JSON Schema 2020-12 metaschema with
`uvx check-jsonschema --check-metaschema schemas/*.json`. The full CI list is in
[`CONTRIBUTING.md`](../CONTRIBUTING.md#checks).

## Package map

| Package | What it contains |
| :-- | :-- |
| `packages/engine` | The core library: lockfile fingerprint, OSV client and cache, the three stages, dispositions, feed download and Sigstore verification, `explain`, `propose-fix`, and the optional LLM triage library |
| `packages/cli` | The `zdh` command (`src/cli.ts`): `scan`, `feed-status`, `feed-update`, `explain`, `propose-fix` |
| `packages/mcp-server` | The stdio MCP server (`src/server.ts`) with the tools `scan`, `explain_finding`, `propose_fix`, `feed_status` |
| `packages/bench` | Measurement tools (`src/cli.ts`): replay benchmark, replay dataset check, LLM triage eval, and the pilot label runner |

## Add support for a new lockfile or ecosystem

Read these files first. Each one has a single place to extend.

1. `packages/engine/src/fingerprint/index.ts`: `lockfileKind`, `SUPPORTED`, `UNSUPPORTED` and
   `MANIFESTS` decide which files are read and which are reported as not covered.
2. A parser next to `fingerprint/npm.ts` and `fingerprint/pypi.ts`. It reads the lockfile and
   returns dependencies. It must not execute anything.
3. `packages/engine/src/versions.ts`: `RULES` holds one version comparator per ecosystem.
   Without one, stage 1 cannot decide and the ecosystem is unsupported.
4. `packages/engine/src/stages/usage.ts`: `SOURCE` maps an ecosystem to the source file
   extensions the usage stage searches.
5. Tests and fixtures in `packages/engine/tests/unit/` (for example `pypi.test.ts`) and
   `packages/engine/tests/fixtures/`. Add replay cases to `evals/cve-replay.json` and check
   them with `npm run replay:verify`.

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

## Layout

See section 6 of [`AGENTS.md`](../AGENTS.md) for the directory map.
