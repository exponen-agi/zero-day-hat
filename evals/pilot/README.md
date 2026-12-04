# Pilot repo labels

Input for the real-repo half of FR-011: the drop-rate numbers behind SC-002 and SC-003 in
[`spec.md`](../../specs/001-mvp-filter-engine/spec.md#measurable-outcomes). The go or stop
decision they feed is in [`INTENT.md`](../../intent/INTENT.md#success-and-kill-criteria).

No pilot data is here yet. Picking the repos and writing the labelling rule is
[`NEXT.md`](../../intent/NEXT.md) N-07; baseline scanner counts are N-08.

## Files

- `labels.schema.json`: the format. One labels file per pilot repo, named `<repo>.labels.json`.
- `example.labels.json` and `example.scan.json`: a fake repo with fake IDs (`EXAMPLE-0001` and
  so on), used by `packages/bench/tests/pilot.test.ts`. Not pilot data.

This folder is not an eval dataset for `scripts/check-evals.js`: the gate reads only the
top level of `evals/`, so files here are not checked by it.

## Recording labels

1. Scan the repo at the commit you label, and save the output:
   `node packages/cli/src/cli.ts scan <path> --json > <repo>.scan.json`.
2. For each finding, copy its `id` into `finding_id`, unchanged.
3. Two different people label each finding `relevant`, `safe_to_drop` or `unsure`, each with
   a short reason. What counts as safe to drop is the labelling rule of N-07.
4. Record the commit, the lockfile paths and, if you have them, the baseline alert counts
   with tool versions.

## Running

```sh
node packages/bench/src/cli.ts pilot evals/pilot/example.labels.json --scan evals/pilot/example.scan.json
```

`--repo <path>` scans live instead of reading a saved scan; it runs match only, with no feed.
`--json` prints the full report. Exit codes: 0 no finding labelled relevant was dropped,
1 at least one was (each is listed), 2 bad input.

How it counts:

- If the two labellers disagree, the finding counts as `unsure` and is listed.
- Only disposition `dropped` counts as dropped. `watch` does not.
- Findings without a label, and labels whose finding is not in the scan, are counted and
  listed apart. Neither enters the rates.
- The rate for one repo is printed, not judged. SC-002 is judged on all pilot repos together.
