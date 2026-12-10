# Contributing

How to contribute to Zero-Day Hat: what is useful, the process, and the checks your change
must pass.

**Status.** The engine, CLI, MCP server and benchmark code exist and run from a source
checkout. Nothing is published yet; see [`ROADMAP.md`](ROADMAP.md). Code contributions are
welcome under the spec-first process below.

Read [`intent/INTENT.md`](intent/INTENT.md) first. It owns what the project is for and
what is in scope. [`AGENTS.md`](AGENTS.md) owns the working rules for coding agents, and
those rules apply to human contributors too. Conduct is covered by
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Setup and the package map are in
[`docs/development.md`](docs/development.md).

## Ways to contribute

- Report a bug or propose a feature through the issue templates.
- Report a vulnerability privately, never in a public issue. See [`SECURITY.md`](SECURITY.md).
- Improve code, docs, specs, schemas, skills and evals.
- Ask questions through the channels in [`SUPPORT.md`](SUPPORT.md).

For anything larger than a typo, open an issue first so the direction is agreed before you
write the change.

## Good first contributions

| Contribution | Where to start |
| :-- | :-- |
| Add a lockfile parser (for example `yarn.lock` or `pnpm-lock.yaml`, reported as unsupported today) | [Add support for a new lockfile or ecosystem](docs/development.md#add-support-for-a-new-lockfile-or-ecosystem) |
| Add replay cases, each with a vulnerable and a safe version, verified against OSV | `evals/cve-replay.json`, then `npm run replay:verify` |
| Fix or simplify docs that are wrong or unclear | `docs/`, then `npm run lint:md` and `npm run check` |
| Review an overlay: check its evidence links and affected symbols | `overlays/` in the [feed repo](https://github.com/exponen-agi/zero-day-hat-feed) |

## Workflow: spec first

The project uses [Spec Kit](https://github.com/github/spec-kit). Non-trivial features are
specified before they are built:

1. `/speckit-specify` writes the feature spec in `specs/<NNN-name>/`.
2. `/speckit-plan` and `/speckit-tasks` produce the plan and task list.
3. `/speckit-implement` builds from the tasks, and `/speckit-converge` checks the result.

Principles live in `.specify/memory/constitution.md`. Setup and the full skill list are in
[`docs/development.md`](docs/development.md). A pull request for a feature without a spec
and plan will be asked to add them.

## Making a change

1. Fork the repository and branch from `main`.
2. Keep the change small and tied to one purpose.
3. Run the checks (below) and fix what fails.
4. Update [`CHANGELOG.md`](CHANGELOG.md) for any user-visible change.
5. Open a pull request using the template.

### Commits

Use [Conventional Commits](https://www.conventionalcommits.org). Keep the subject under 72
characters and use the body to say why. There is no CLA and no DCO sign-off. By
contributing you agree that your contribution is licensed under the repository
[LICENSE](LICENSE).

### Checks

Requires Node 22.22.2 or newer. Run these from the repository root before you open a pull
request. They match the CI workflow in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

```sh
npm ci
npm run check         # doc coherence, skill, eval and tracing-name gates
npm run types:check   # generated types match schemas/
npm run typecheck     # tsc --noEmit
npm test              # all package tests
npm run lint:md       # markdownlint
```

CI also runs two checks you may skip locally:

- A link check with [lychee](https://github.com/lycheeverse/lychee), offline, including
  `#anchor` targets, over all Markdown outside `.claude` and `.specify`.
- JSON Schema validation: `uvx check-jsonschema --check-metaschema schemas/*.json` (needs
  [uv](https://docs.astral.sh/uv/)).

The individual gate scripts are listed in [`docs/development.md`](docs/development.md#gates).

## Review expectations

- A maintainer aims to give a first response within a week. This is a goal, not a promise.
- Every change needs one maintainer approval and passing CI. See
  [`GOVERNANCE.md`](GOVERNANCE.md).
- Reviewers will ask for evidence. Claims about advisories, packages or behaviour need a
  source link or a test. Overlays and rules without a source link are rejected.
- Fix-related changes must preserve the approval gate: a person approves every fix, and
  nothing is pushed to a default branch or auto-merged.

## AI-assisted contributions

AI assistance is allowed. The human who opens the pull request is accountable for every
line, whoever or whatever wrote it. In practice:

- Disclose AI assistance in the pull request description, with the tool used and what it
  produced.
- Read and understand the change before you submit it. Reviewers may ask you to explain it.
- Verify facts. Fabricated identifiers, versions, URLs or test results are grounds for
  closing the pull request. See the non-negotiables in [`AGENTS.md`](AGENTS.md).
- Do not submit bulk or unreviewed generated changes.
