# Roadmap

Milestones, their exit criteria, and how far each one is built.

The scope of each milestone is owned by [`intent/INTENT.md`](intent/INTENT.md) (see its MVP
section). This file only adds exit criteria and status. If the two disagree, INTENT.md wins.
Exit criteria are goals for deciding when a milestone is done, not dates.

| Milestone | Theme | Exit criteria | Status |
| :-- | :-- | :-- | :-- |
| v0.1 | MVP: fingerprint, match, MCP and CLI, signed feed | The MVP scope in INTENT.md works end to end. The engine rejects an unsigned or tampered feed. The replay benchmark has run and its result is published, whatever it shows. | **Partial**, mostly built. See [v0.1 status](#v01-status) |
| v0.2 | Runtime collector | The read-only collector feeds runtime facts into the fingerprint. Usage and exposure stages use them. The collector makes no inbound connections. | **Planned (v0.2)** |
| v0.3 | Fix PRs with approval | `apply_fix` opens a branch and a PR only with an approval token. No code path pushes to a default branch or merges. A test proves the gate cannot be skipped. | **Planned (v0.3)** |
| v0.4 | Managed edition | Hosted MCP server over HTTPS and OAuth. Only package names, versions and runtime facts leave the client. The GitHub App is narrowly scoped. | **Planned (v0.4)** |
| v0.5 | Learning loop | The offline loop proposes relevance-rule updates from confirmed and dismissed findings. A person approves each one. The loop cannot edit guardrails or the approval gate. | **Planned (v0.5)** |

## v0.1 status

Built, and covered by `npm test`:

- Fingerprint from lockfiles: npm (`package-lock.json`) and PyPI (`requirements*.txt` exact
  pins, `poetry.lock`, `uv.lock`, `Pipfile.lock`).
- Stage 1 match against OSV, joined to feed overlays by advisory ID and alias.
- Stage 2 usage (import and symbol-name search) and stage 3 exposure, both narrow.
- CLI `zdh` and the stdio MCP server with `scan`, `explain_finding`, `propose_fix` (dry run)
  and `feed_status`.
- The agent skill in [`skills/zero-day-hat/`](skills/zero-day-hat/SKILL.md) that sets up a
  scheduled scan.
- Feed verification: Sigstore signature checked offline, file hashes, rollback refused. The
  engine verifies the feed's signed pre-releases, the newest being `v0.0.1-rc3`.
- Reviewed overlays: all 12 overlays in the feed are reviewed by a maintainer, so their usage
  drops are honoured. The first usage drop on a signed release is shown in the
  [README](README.md#see-it-work).
- Replay benchmark: `npm run replay` runs 52 cases, 44 evaluated (8 Maven not supported),
  22/22 vulnerable surfaced and 22/22 controls dropped. It measures stage 1 only.

Left before v0.1 is done:

- Publish the replay result in a release or doc, with what it does and does not measure.
- Publish a full feed release. Both repositories are public, but every feed release is a
  pre-release, so `zdh feed-update` needs `--tag`.
- Run the pilot on real repositories and measure the drop rate with people's labels
  (tooling: `packages/bench/src/pilot.ts`).

## Go and stop decision

After v0.1, the project is judged against the
[success and kill criteria](intent/INTENT.md#success-and-kill-criteria) in INTENT.md.

The ordered next steps are in [`intent/NEXT.md`](intent/NEXT.md). Track progress in
[`CHANGELOG.md`](CHANGELOG.md) and the issue tracker.
