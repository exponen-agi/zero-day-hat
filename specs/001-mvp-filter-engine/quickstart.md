# Quickstart: MVP Filter Engine

Status: pre-alpha, design stage. None of these commands exist yet. This describes the intended
check once the P1 stories are built. Do not run them today.

## Planned validation

1. Fingerprint and scan a fixture repo:
   `zdh scan --path fixtures/example-repo --json` (planned CLI name, to be confirmed in the plan).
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
