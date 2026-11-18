# Quickstart: MVP Filter Engine

Status: pre-alpha. The stage-1 slice exists, and so do `npm test`, `npm run typecheck`,
`npm run replay` and `npm run replay:verify`. What each does is in the commands table of
[AGENTS.md](../../AGENTS.md#5-stack-and-commands).

A `zdh` CLI is being added, with `zdh scan [path]` and `zdh feed-status`. Its output is not
described here until it exists. The full validation below needs the P1 stories.

## Planned validation

1. Fingerprint and scan a fixture repo: `zdh scan <fixture repo>`.
2. Confirm output validates against `schemas/finding.schema.json`.
3. Confirm every dropped finding has a reason.
4. Load a good, a tampered and an unsigned bundle fixture. Confirm `feed_status` and refusal behaviour.
5. Run the replay benchmark against `evals/` and confirm every `surfaced` case is surfaced.
6. Run `propose_fix` on a fixture and confirm the working tree is unchanged.

## Gates that exist today

```sh
node scripts/check-skills.js skills --strict
node scripts/check-evals.js evals --strict
uvx check-jsonschema --check-metaschema schemas/*.schema.json
```
