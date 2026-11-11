# Roadmap

Everything below is planned. Nothing is released. The scope of each milestone is owned by
[`intent/INTENT.md`](intent/INTENT.md) (see its MVP section). This file only adds exit
criteria. If the two disagree, INTENT.md wins.

Exit criteria are goals for deciding when a milestone is done, not dates.

| Milestone | Theme | Exit criteria |
| :-- | :-- | :-- |
| v0.1 | MVP: fingerprint, match, MCP and CLI, signed feed | The MVP scope in INTENT.md works end to end. The engine rejects an unsigned or tampered feed. The replay benchmark has run and its result is published, whatever it shows. |
| v0.2 | Runtime collector | The read-only collector feeds runtime facts into the fingerprint. Usage and exposure stages use them. The collector makes no inbound connections. |
| v0.3 | Fix PRs with approval | `apply_fix` opens a branch and a PR only with an approval token. No code path pushes to a default branch or merges. A test proves the gate cannot be skipped. |
| v0.4 | Managed edition | Hosted MCP server over HTTPS and OAuth. Only package names, versions and runtime facts leave the client. The GitHub App is narrowly scoped. |
| v0.5 | Learning loop | The offline loop proposes relevance-rule updates from confirmed and dismissed findings. A person approves each one. The loop cannot edit guardrails or the approval gate. |

## Go and stop decision

The success and kill criteria in INTENT.md are evaluated after v0.1. If the filter removes
little or misses replayed cases, the project stops or folds into an existing open-source
scanner.

The ordered next steps are in [`intent/NEXT.md`](intent/NEXT.md). Track progress in
[`CHANGELOG.md`](CHANGELOG.md) and the issue tracker.
