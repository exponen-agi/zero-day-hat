# Deployment

Where each part of Zero-Day Hat runs, in the self-hosted shape that works today and the managed shape that is planned.

**Status.** Self-hosted from source **works today**: clone the repository, run `npm ci`, then run the CLI or the MCP server on your machine. Nothing is published on npm. The managed edition is **Planned (v0.4)**. Both GitHub repositories are public. Every feed release so far is a pre-release, so plain `zdh feed-update` gets HTTP 404; use `zdh feed-update --tag v0.0.1-rc3`, or load the three release files with `zdh feed-update --from-dir <dir>`.

## Who owns which repository

| Repository | Owner | Contains | What a client does with it |
| :-- | :-- | :-- | :-- |
| zero-day-hat | Project, open source | Engine, MCP server, CLI, skill, schemas | Runs it from a clone today. Reads the source |
| zero-day-hat-feed | Project | Overlays, and empty folders for rule packs and a watchlist | Nothing directly. Downloads the signed release, or copies it in |
| Client app repos | Client | The code being scanned | Read by the engine, never written. Fix PRs are planned (v0.3) |

## 1. Publisher side

Identical in both modes.

Today: overlays are added to the feed repository by pull request. A maintainer pushes a `v*` tag by hand. The feed's `release.yml` workflow checks evidence links, runs the tests, builds the bundle, signs `manifest.json` with cosign keyless, and publishes a GitHub release. Three pre-releases exist: `v0.0.1-rc1` (2026-12-10, 8 unreviewed drafts), `v0.0.1-rc2` (2026-12-21, the same 8 reviewed) and `v0.0.1-rc3` (2026-12-22, 12 reviewed). There is no full release yet.

Planned: a scheduled pipeline that ingests public sources, drafts overlays and opens pull requests. The diagram below shows that planned shape. In the Mermaid version, planned parts are dashed.

<img src="diagrams/publisher-side.svg" alt="Publisher side: a cron schedule runs the pipeline, which opens a PR on the feed repo. A maintainer approves, a merge produces a signed release, and clients pull from a read-only release host." width="100%">

```mermaid
flowchart LR
  SRC[Public sources] -.-> PIPE[Pipeline, planned]
  CRON[Cron, planned] -.-> PIPE
  PIPE -.->|opens PR| FEED[(zero-day-hat-feed)]
  PR[Pull request by a person] --> FEED
  REV{{Maintainer review}} -->|approves| FEED
  FEED -->|maintainer pushes a v tag| REL[Signed GitHub release]
  REL --> HOST[Release host, read-only]
```

## 2. Self-hosted

Works today, from source. The CLI and the MCP server run on your machine or inside your network. They share one cache. Air-gapped sites can copy the three feed release files in and run `zdh feed-update --from-dir <dir>`. Matching still needs OSV answers: `zdh scan --offline` uses only answers already in the cache. Copying an OSV cache from a connected machine has not been tested.

What leaves the machine, field by field, is in the [egress table](architecture.md#what-leaves-your-machine). The rule is [constitution principle II](../.specify/memory/constitution.md).

The diagram includes parts that are planned: the read-only collector (v0.2) and opening a PR after approval (v0.3). In the Mermaid version they are dashed.

<img src="diagrams/self-hosted.svg" alt="Self-hosted: an agent and scheduler call a local MCP server. A read-only collector reports workloads. The server verifies a cached feed release pulled from the release host. After a person approves the diff, the client's own Git and CI open the PR." width="100%">

```mermaid
flowchart LR
  subgraph Client network
    AG[Agent and skill] --> MCP[MCP server]
    SCH[Scheduler or CI] --> CLI[zdh CLI]
    WL[Workloads] -.-> COL[Read-only collector, planned v0.2] -.-> MCP
    MCP -->|verify signature| CACHE[Feed in the local cache]
    CLI -->|verify signature| CACHE
    MCP -->|dry-run diff| APP{{Person approves diff}}
    APP -.-> GIT[Own Git and CI opens PR, planned v0.3]
  end
  HOST[Release host] -->|zdh feed-update, HTTPS| CACHE
  MCP -->|package names| OSV[api.osv.dev]
  CLI -->|package names| OSV
```

## 3. Managed

**Planned (v0.4). Nothing below exists.** The client would connect an agent to a hosted MCP server over HTTPS and OAuth. An optional outbound-only collector would send names and versions. Approval would happen in the client's own agent. A narrowly scoped GitHub App would then open the PR, so it could not open one on its own.

<img src="diagrams/managed.svg" alt="Managed: the client's agent connects over HTTPS and OAuth to a hosted MCP server. An optional collector sends names and versions. Workers match against a feed store. After approval a scoped GitHub App opens the PR on the client's Git host." width="100%">

```mermaid
flowchart LR
  subgraph Client
    AG[Agent and skill]
    COL[Optional collector]
    GITH[Git host]
  end
  subgraph Our cloud, planned v0.4
    MCP[Managed MCP server] -.-> W[Scan workers] -.-> STORE[(Feed store)]
    CRON[Cron pipeline] -.-> STORE
    MCP -.->|after approval| GA[Scoped GitHub App]
  end
  AG -.->|tool calls, approvals| MCP
  COL -.->|names and versions| MCP
  GA -.->|opens PR| GITH
```

## Self-hosted versus managed

| | Self-hosted (works today) | Managed (planned v0.4) |
| :-- | :-- | :-- |
| MCP server runs | On your machine or in your network | In our cloud, over HTTPS with OAuth |
| Leaves the client | Package ecosystem and name to OSV, unless `--offline`. See the [egress table](architecture.md#what-leaves-your-machine) | Package names, versions and runtime facts. Source only if the client opts in |
| Feed updates | You run `zdh feed-update`. The engine verifies the signature | We keep it current |
| Who opens the PR | Nobody yet. Planned: your own Git credentials and CI | Our GitHub App with narrow permissions, after approval |
| Client effort | Clone, `npm ci`, configure the MCP client or a CI job | Add the server URL and sign in |
| Trust asked of the client | Low. You run it and can read the code | Higher. You rely on our tenant isolation and security practices |
| Fits | Regulated or air-gapped teams | Small teams that want to start fast |

Managed-mode risks are in the [Threat model](threat-model.md#tenant-isolation-in-managed-mode).
