# Architecture

Pre-alpha design. Product intent is in [../intent/INTENT.md](../intent/INTENT.md). This page describes components and data flow.

<img src="diagrams/high-level.svg" alt="High-level architecture: a feed publisher signs releases, a local engine filters advisories in stages and logs drops, and an offline learning loop proposes rule changes that a person approves." width="100%">

## Components

| Component | Role | Language |
| :-- | :-- | :-- |
| Engine | Builds the fingerprint, runs the staged filter, triages survivors | TypeScript |
| MCP server | Exposes the engine to agents, IDEs and apps | TypeScript |
| CLI and CI action | Same engine on a schedule or PR hook | TypeScript |
| Skill | Installed in the user's agent. Sets up a schedule that polls the feed version and runs scans. It does not depend on a long-lived subagent | Markdown |
| Runtime collector | Read-only, outbound-only inventory of deployed workloads (planned, v0.2) | TypeScript |
| Feed pipeline | Cron job that ingests public sources, drafts overlays and rules, opens PRs on the feed repo | Python |
| Learning loop | Offline proposals for relevance-rule updates (planned, v0.5) | Python |

One engine has two front ends. The MCP server answers agents on demand. The CLI and action serve schedules and PR hooks.

Schemas in `schemas/` are the contract between the TypeScript and Python sides. The planned MCP tools are listed in the [README](../README.md#planned-usage).

## Data flow

```mermaid
flowchart LR
  subgraph Publisher
    SRC[OSV, GHSA, NVD, KEV, vendor notes] --> PIPE[Pipeline]
    PIPE -->|opens PR| FEED[(zero-day-hat-feed)]
    REV{{Maintainer review}} --> FEED
    FEED -->|on merge| REL[Signed release]
  end
  subgraph Local
    REL -->|download, verify| ENG[Engine]
    REPO[Repo files and user notes] --> FP[Fingerprint]
    FP --> ENG
    ENG --> F[Findings]
    ENG --> LOG[Dropped log]
  end
  F --> AGENT[Agent or CLI]
  AGENT -->|approval| PR[Branch and PR]
```

## The staged filter

```mermaid
flowchart TD
  A[Advisories from feed and OSV] --> M[1 Match: package and version range]
  M -->|drop| D[Dropped log with reason]
  M --> U[2 Usage: is the vulnerable code used]
  U -->|drop| D
  U --> E[3 Exposure: reachable from input]
  E -->|drop| D
  E --> L[4 LLM triage: explain and propose fix]
  L --> S[Surfaced findings]
```

Each stage is specified in [Filtering pipeline](filtering-pipeline.md). How much of the feed is kept readily available is in [Knowledge tiers](knowledge-tiers.md).

## Trust boundaries

- The feed publisher never sees your code. In self-hosted mode the only inbound data is the signed feed. What the engine sends out, which is package names to OSV and structured fields to an LLM, is listed in [constitution principle II](../.specify/memory/constitution.md).
- Feed content is untrusted until its signature is verified.
- The learning loop can only propose. It cannot edit guardrails or the approval gate.
- A person approves every fix. Fixes land on a new branch as a PR, never on a default branch.

Risks and mitigations: [Threat model](threat-model.md). Where each component runs: [Deployment](deployment.md).

## Open design questions

Stage 2 and stage 3 depth (call graph, input tracing) is the least settled part. Signing method and ecosystems beyond npm and PyPI are also open. They are tracked in [../intent/INTENT.md](../intent/INTENT.md#open-questions).
