# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project intends to follow
[Semantic Versioning](https://semver.org/) once it has a first release.

## [Unreleased]

### Added

- Docs for people new to the project: a plain-language [quick start](docs/quickstart.md) for developers
  without a security background, and [Evaluate Zero-Day Hat for your team](docs/evaluate.md) for decision
  makers weighing a pilot. The README now opens with a "Start here" table of reading paths and explains how
  this repository and zero-day-hat-feed work together, before the technical detail.
- `explain_finding` and `zdh explain` now say whether the overlay behind a claim was reviewed:
  `overlay.provenance` (`drafted_by`, `reviewed`, `reviewed_by`, `reviewed_on`) and
  `exploit_status.reviewed` are new, and the CLI prints a warning line for an unreviewed draft.
  Which findings are dropped or surfaced is unchanged (T035 defect 3).
- `zdh-mcp` reads the maximum feed age from `ZDH_FEED_MAX_AGE_HOURS` (default 48, as
  `--max-feed-age-hours` in the CLI), and `feed_status` reports it as `max_age_hours`. A bad value
  stops the server with exit 2 (T035 defect 4).
- Recorded a by-hand run of the skill's scheduled prompt against the real signed feed `v0.0.1-rc1`, through `zdh-mcp` and the CLI (T035): `specs/001-mvp-filter-engine/skill-run-2026-12-10.md`. It lists five places where the skill text, the contracts and the tool output disagree.
- Constitution 1.1.0: principle II now allows OSV advisory lookups (ecosystem and package name only, cached, none with --offline) and states what is never sent.
- Engine types for finding, overlay, fingerprint, bundle-manifest and rule are now generated from `schemas/` (`npm run types:generate`); `npm run types:check` runs in CI.
- Feed signatures are now verified (T024, T044): `@sigstore/verify` against a pinned Sigstore trust root, offline, with a configurable signer identity and issuer; a stored feed is re-verified on every load; the Node minimum is 22.22.2.
- Added optional LLM triage of surfaced findings (off by default, cached, token-budgeted, fake provider and offline eval; no real provider yet).
- harness2 spike follow-up in `specs/harness2-spike.md`: its own test suite and the
  scoring path, run offline, with the toy adapter kept in `specs/harness2-spike/`.
- `zdh-mcp`: an MCP server over stdio with `scan`, `explain_finding`, `propose_fix` and
  `feed_status`. `scan` supports `include_dropped`.
- `zdh explain` and `zdh propose-fix`. `zdh scan` saves its result so findings can be looked up
  by ID. `propose-fix` only proposes: it never writes, runs a command or contacts a host.
- `zdh feed-update` downloads a feed release from GitHub, or imports one from a folder for
  air-gapped sites. A feed older than the last verified one is refused.
- The usage stage can drop a direct npm dependency that nothing requires and nothing imports,
  when a reviewed overlay says where the bug is. It never drops when the repository has no
  source files in that language.
- `evals/pilot/` and `node packages/bench/src/cli.ts pilot`: the labels format and the runner for
  the pilot measurement.

- `zdh scan [path]` and `zdh feed-status`: the full scan runs the fingerprint, match, overlay
  join, usage, exposure and disposition stages. Without a verified feed it runs match only and
  says so.
- npm and Python lockfiles (`requirements*.txt`, `poetry.lock`, `uv.lock`, `Pipfile.lock`)
  are read without executing anything. Lines that cannot be read are reported.
- Feed bundles are checked against their signed manifest and every file hash, and the last
  verified bundle is kept when a new one fails. The signature is checked too (see the
  signature entry above), and only a feed that verifies is reported as verified.
- Overlays are joined by advisory ID or alias. An unreviewed overlay, a transitive dependency or
  missing data can never cause a drop.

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

### Changed

- Docs now match the reviewed feed `v0.0.1-rc3`: all 12 overlays are reviewed, a usage drop is shown end to end (systeminformation in a repository that never imports it), the feed is downloaded with `feed-update --tag v0.0.1-rc3`, both repositories are public, and the match stage documents how it treats a listed version it cannot parse. The test count is 311.
- Documentation rewritten for developers new to the project: a README that states the value, shows real output and lists exactly what works today; a new getting-started guide (demo scan, signed feed, MCP setup, CI, troubleshooting); a technical design document with what leaves your machine and what is written to disk; new diagrams. Statements that said the code did not exist yet, or that claimed features not yet built (LLM triage in the scan flow, fix PRs), are corrected.

### Fixed

- A listed affected version that is not a valid version in its ecosystem, such as the git tag `v0.1.1d` in
  OSV's markdown-it-py records, no longer turns the match into `unknown` when a version range already puts
  the installed version outside it. The drop reason names the ignored strings. With no range, or a range
  that cannot be compared, the result stays `unknown`. On immich this removes two false positives.
- `zdh scan` exits 2, not 0, when it checked nothing: no supported lockfile, only `yarn.lock` or `pnpm-lock.yaml`, or only unreadable lockfiles. A message on stderr says so. In CI this no longer passes as clean.
- A vulnerability that OSV lists under two IDs that alias each other, such as a GHSA and a PYSEC record for a Python package, is reported once per installed copy instead of twice. A warning names each merge, and `explain` and `propose-fix` accept either ID.
- `propose-fix` proposes one version that clears every advisory surfaced on the same package copy, instead of only its own advisory's first fix. When no single version clears them all, it says which ones stay.

- The MCP contract no longer says the build cannot verify a feed, and this changelog no longer says
  signature checking is missing. Feed verification is in, and was checked against the first signed
  release (T035 defect 1).
- The monitoring skill now says the feed is installed with `zdh feed-update` (or `--from-dir`), outside
  the skill, and what to report when `feed_status` shows no verified feed or a stale one (T035 defect 2).
- The commands table in `AGENTS.md` lists every npm script and every `zdh` command, with the real
  semconv gate paths (T037).
- `intent/NEXT.md`: the known-gaps note on the skill's MCP tools and the harness2 section's
  "did not run it" sentence were out of date and now match the code and `specs/harness2-spike.md`.
- Doc comments and specs that called the feed's signing identity unconfirmed (`verify.ts`, `plan.md`, `research.md`, `tasks.md` T024, `intent/NEXT.md`) now say it was confirmed on 2026-12-10 against the first signed release, `v0.0.1-rc1`. No behaviour changed.
