---
name: zero-day-hat
description: Sets up scheduled monitoring for newly disclosed vulnerabilities in a repository. It polls the Zero-Day Hat feed version through the Zero-Day Hat MCP server, runs scans, reports relevant findings and proposes fixes for approval. Use when the user asks to watch a codebase for new CVEs, schedule dependency vulnerability scans, or set up a recurring security check that reports only what matters for their system.
license: MIT
compatibility: Pre-alpha, not released. Requires the Zero-Day Hat MCP server (zdh-mcp, stdio, run from a checkout of the repository) and an environment that can run a scheduled job (cron, a CI schedule, or the agent's own scheduled routine).
metadata:
  status: pre-alpha
  source: https://github.com/exponen-agi/zero-day-hat
---

# Zero-Day Hat monitoring setup

Status: pre-alpha. The Zero-Day Hat MCP server this skill depends on (`zdh-mcp`, in
`packages/mcp-server`) exists in the repository and has not been released. Product intent is in [`intent/INTENT.md`](../../intent/INTENT.md) and the tool
contracts are in [`specs/001-mvp-filter-engine/contracts/`](../../specs/001-mvp-filter-engine/contracts/).

## What this skill does

It sets up a recurring check. It does not run a perpetual subagent. Each run is a short,
stateless job:

1. Call `feed_status`. Stop and report if the signature is not verified or the feed is stale
   (see "Installing the feed" below for what to tell the user).
2. If the feed version is unchanged since the last run and no lockfile changed, record "no change"
   and stop.
3. Call `scan` on the repository. Report surfaced and watch findings. Mention how many were
   dropped: `scan` returns them with their reasons, and `explain_finding` works on them too. Never
   hide a drop.
4. For each surfaced finding the user wants to act on, call `propose_fix`. It returns a dry-run diff
   and a test plan, or `kind: none` with mitigations, and writes nothing.

## Hard rules

- The server is required. If the MCP server is not connected, say so and stop. Do not substitute
  other scanners or guess advisory data.
- Fixes need explicit user approval. The order is: dry run, user approval, new branch, pull request
  only. Never push to a default branch. Never merge. `apply_fix` is planned for v0.3 and is not
  available before then.
- Source code never leaves the machine. Do not paste file contents into a tool call, an issue or
  a message. Pass paths, package names and versions.
- Do not invent advisory IDs, versions or fix commands. Report only what the tools return.

## Setup steps

1. Confirm the MCP server is connected and `feed_status` works. The server runs over stdio as
   `node packages/mcp-server/src/server.ts` from a checkout, started in the repository to watch.
   It uses the same cache as the `zdh` CLI (`ZDH_CACHE_DIR`, else the OS cache directory).
   The longest feed age it accepts is set when it starts, with `ZDH_FEED_MAX_AGE_HOURS` (default
   48); `feed_status` reports it as `max_age_hours`. A feed older than that is "stale".
2. Ask the user which scheduler to use: cron on a host, a CI schedule, or the agent's scheduled
   routine. Ask how often. Daily is a sensible default for the feed check.
3. Create the job with the scheduler's own mechanism. The job prompt is in
   [`references/scheduled-run.md`](references/scheduled-run.md).
4. Run it once by hand and show the output to the user before leaving it on.
5. Tell the user how to turn it off.

## Installing the feed

The skill never installs or updates the feed. The MCP server has no tool for it, on purpose: the
agent channel makes no network request for a feed. The user installs it with the CLI, outside the
skill, from a checkout of the repository: `npm run zdh -- feed-update` downloads the latest
release (`--tag <vX.Y.Z>` picks one), and `npm run zdh -- feed-update --from-dir <folder>`
imports a release downloaded by other means, for sites with no access to GitHub. The skill only
calls `feed_status`.

When `feed_status` says `signature_verified` is false (for example `failure` says no feed is
stored), or its warnings say the feed is older than the maximum age, report the `failure` or
warning text as it is, say that the feed is installed or refreshed with `zdh feed-update`
(or `--from-dir <folder>`), and stop. Do not run the update yourself and do not scan without a
verified feed.

## Overlay claims

Overlay claims are only as good as their review. `explain_finding` returns `overlay.provenance`
and `exploit_status.reviewed`. When `reviewed` is false the exploit status comes from an unreviewed
draft: say so in the report, next to the status, and never state it as a plain fact.

## When something is unclear

If ecosystems beyond npm and PyPI are present, say they are not covered yet. If exposure is
unknown, say so in the report instead of dropping the finding.
