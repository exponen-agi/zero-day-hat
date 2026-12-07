# Intent

> The canonical, condensed statement of what Zero-Day Hat is for. Every other document
> in this repository defers to this one. If something here is wrong, fix it here first.

## One sentence

Zero-Day Hat is an open-source MCP server and agent skill that keeps a codebase and its
running workloads safe from newly disclosed vulnerabilities by filtering the advisory
firehose down to what matters for *this* system, and by proposing fixes as pull requests
only after a person approves them.

## The problem

Detecting known vulnerabilities is a solved, free commodity: Dependabot, Trivy, Grype and
OSV-Scanner all do it. What small and mid-size teams lack is the next step.

1. **Noise.** Scanners report every matching CVE with no check on whether the vulnerable
   code is loaded, reachable or exposed. Alerts get ignored.
2. **Latency.** The window between a disclosure and a verified fix in *your* system is where
   damage happens, and nobody on a small team watches the feeds.
3. **Fix friction.** Even a relevant alert still needs someone to work out the upgrade,
   test it and open the PR.

## What we build

| Part | What it is | Language |
| :-- | :-- | :-- |
| **Engine** | Builds a *fingerprint* of a repo and its running workloads (dependencies, stack, exposure), filters advisories against it in stages (match, usage, exposure), then triages survivors with an LLM | TypeScript |
| **MCP server** | Exposes the engine to any MCP-capable agent, IDE, CLI or app | TypeScript |
| **CLI / CI action** | Same engine on a schedule or PR hook | TypeScript |
| **Skill** | Installed into the user's agent. Sets up a schedule that watches the feed version and runs scans. It does not rely on a perpetual subagent | Markdown |
| **Runtime collector** | Read-only, outbound-only inventory of what is actually deployed and loaded (containers, Kubernetes, hosts) | TypeScript |
| **Feed pipeline** | Cron-driven job that ingests public sources, drafts overlays and rules, and opens PRs on the feed repo | Python |
| **Learning loop** | Offline, harness2-style loop that proposes relevance-rule updates from confirmed and dismissed findings. A person approves each one | Python |

Two repositories, both ours:

- `zero-day-hat`: engine, MCP server, CLI, skill, collector, pipeline code, schemas, docs.
- `zero-day-hat-feed`: reviewed overlays, rule packs, a pre-CVE watchlist and signed releases.
  It is **not** a copy of GitHub Advisory or OSV. Advisory facts stay upstream.

## Principles

1. **Relevance over coverage.** The product is the filter, not the database.
2. **Local first.** Scanning and analysis run where the code runs. Source never leaves.
3. **A person approves every fix.** Dry run first, new branch only, PR only, CI must pass.
4. **Never silently hide.** Every dropped advisory is logged with the reason.
5. **Signed knowledge.** Feed releases are signed and verified before use. Learned changes are
   proposals, never automatic edits. Guardrails are outside what the optimizer can edit.
6. **Passive before active.** Runtime inventory and reachability first. Active probing
   (DAST-style) is later, staging only, opt-in per target.
7. **Spend tokens last.** Deterministic matching first, LLM only on survivors, results cached.

## What it is not

- Not a SAST tool and not a general scanner replacement. It sits beside Dependabot or Trivy.
- Not a zero-day *discovery* engine. We do not find unknown bugs. We shrink the time between
  a public disclosure and a verified fix in your system, and we hunt variants.
- Not a mirror of any advisory database.

## Deployment shapes

- **Self-hosted:** MCP server, scheduler, collector and Git all inside the client network.
  Outbound traffic is limited to the signed feed download, OSV advisory lookups (ecosystem and
  package name only, cached), and optional LLM calls with structured fields. Air-gapped sites
  copy the feed in, and `zdh scan --offline` makes no OSV request and uses only the local cache.
- **Managed:** the client connects an agent to a hosted MCP server over HTTPS and OAuth.
  Only package names, versions and runtime facts leave the client. A narrowly scoped GitHub App
  opens the PR after the user approves in their own agent.

## Knowledge tiers

Tier by activity, not age. **Hot:** exploited, recently changed, or matched by a client.
**Warm:** compact index, full overlay fetched on demand. **Cold:** signed archive packs,
retrieved by ID. Never delete. Demote and promote by rules, and log every change.

## MVP (v0.1) scope

- Fingerprint from lockfiles for the first ecosystems (npm and PyPI, to be confirmed).
- Stage-1 match against OSV, joined to feed overlays by advisory ID.
- MCP tools: `scan`, `explain_finding`, `propose_fix` (dry run), `feed_status`.
- CLI with the same commands. The skill that installs a schedule.
- Signed feed release consumed and verified by the engine.
- A replay benchmark of 20 to 30 past high-profile CVEs.

Later: runtime collector (v0.2), fix PRs with approval (v0.3), managed edition (v0.4),
learning loop (v0.5).

## Success and kill criteria

We are building to answer one question: does the filter remove a large share of alerts
without hiding a real one?

- **Go on** if, on 5 to 10 real small-company repos, the filter removes most alerts that a
  person confirms were safe to drop, and surfaces the replayed CVEs fast.
- **Stop or fold the filter into an existing open-source scanner** if it removes little, or
  misses even a few replayed cases.

## Open questions

- Which ecosystems first beyond npm and PyPI?
- How deep should usage and exposure checks go (call graph, input tracing)?
- Signing: cosign keyless via GitHub Actions or a project key?
- Open-source license and contribution model for the feed overlays.
