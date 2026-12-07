# Contributing

Zero-Day Hat is pre-alpha and at the design stage. Nothing is released. The most useful
contributions today are review of the intent, specs and schemas, and sharp bug reports
against the existing docs, skills and gate scripts.

Read [`intent/INTENT.md`](intent/INTENT.md) first. It owns what the project is for and
what is in scope. [`AGENTS.md`](AGENTS.md) owns the working rules for coding agents, and
those rules apply to human contributors too. Conduct is covered by
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## Ways to contribute

- Report a bug or propose a feature through the issue templates.
- Report a vulnerability privately, never in a public issue. See [`SECURITY.md`](SECURITY.md).
- Improve docs, specs, schemas, skills and evals.
- Ask questions through the channels in [`SUPPORT.md`](SUPPORT.md).

For anything larger than a typo, open an issue first so the direction is agreed before you
write the change.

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
3. Run the gates (below) and fix what fails.
4. Update [`CHANGELOG.md`](CHANGELOG.md) for any user-visible change.
5. Open a pull request using the template.

### Commits

Use [Conventional Commits](https://www.conventionalcommits.org). Keep the subject under 72
characters and use the body to say why. There is no CLA and no DCO sign-off. By
contributing you agree that your contribution is licensed under the repository
[LICENSE](LICENSE).

### Gates

Requires Node 22.22.2 or newer.

```sh
npm run check      # all gates
npm run lint:md    # markdown lint
```

`npm run check` runs the doc coherence, skill, eval and tracing-name gates. The individual
scripts are listed in [`docs/development.md`](docs/development.md). CI runs the same
commands on every pull request, plus a link check and JSON Schema validation.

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
