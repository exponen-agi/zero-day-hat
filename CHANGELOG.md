# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project intends to follow
[Semantic Versioning](https://semver.org/) once it has a first release.

## [Unreleased]

### Added

- `packages/engine`: npm lockfile reader, OSV client with an on-disk cache, the stage-1 match
  with npm and PyPI version rules, and finding records that keep every drop with its reason.
- `packages/bench`: the replay benchmark runner (`npm run replay`) and a check of the dataset
  against OSV (`npm run replay:verify`).
- `evals/cve-replay.json`: 26 past advisories, each with a vulnerable case and a control,
  all checked against OSV. It replaces the unverified example dataset.
- `schemas/rule.schema.json`: draft v0 schema for feed rule packs.
- `specs/harness2-spike.md`: answers to the harness2 spike questions.
- v0.1 defaults recorded in the spec: npm and PyPI, import-level usage checks, cosign keyless.
- CI job that runs the type check and tests.
- `intent/NEXT.md`: the ordered next steps, recommendations and repo settings checklist.
- Repository initialised at the design stage: product intent, agent operating rules,
  Spec Kit configuration, vendored build-time skills, and the doc coherence, skill, eval
  and tracing-name gate scripts.
- Open-source project files: contributing guide, code of conduct, security policy, support,
  governance and roadmap.
- GitHub issue and pull request templates, CODEOWNERS, Dependabot configuration and a CI
  workflow for the gates, markdown lint, link check and schema validation.
