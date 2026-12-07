# Deployment

Pre-alpha design. Nothing here is released. Managed mode is planned for v0.4.

## Who owns which repository

| Repository | Owner | Contains | What a client does with it |
| :-- | :-- | :-- | :-- |
| zero-day-hat | Project, open source | Engine, MCP server, CLI, skill, schemas, feed pipeline code | Installs a released build once there is one. May read the source |
| zero-day-hat-feed | Project | Reviewed overlays, rule packs, a pre-CVE watchlist. Not an advisory mirror | Nothing directly. Downloads the signed release or mirrors it internally |
| Client app repos | Client | The code being scanned and fixed | Receives PRs, only after someone approves a fix |

## 1. Publisher side

Identical in both modes. A cron job runs the pipeline, which ingests public sources and drafts overlays and rules. Changes land in the feed repo by PR. A maintainer reviews them, and a merge produces a signed release on a public, read-only host.

<img src="diagrams/publisher-side.svg" alt="Publisher side: a cron schedule runs the pipeline, which opens a PR on the feed repo. A maintainer approves, a merge produces a signed release, and clients pull from a read-only release host." width="100%">

```mermaid
flowchart LR
  SRC[Public sources] --> PIPE[Pipeline]
  CRON[Cron] --> PIPE
  PIPE -->|opens PR| FEED[(zero-day-hat-feed)]
  REV{{Maintainer review}} -->|approves| FEED
  FEED -->|on merge| REL[Signed release]
  REL --> HOST[Release host, read-only]
```

## 2. Self-hosted or on-prem

The MCP server, scheduler, collector and Git all run inside the client network. Allowed outbound traffic is listed in [constitution principle II](../.specify/memory/constitution.md): the signed feed download, OSV lookups by package name, and LLM calls. Air-gapped sites copy the feed release in.

<img src="diagrams/self-hosted.svg" alt="Self-hosted: an agent and scheduler call a local MCP server. A read-only collector reports workloads. The server verifies a cached feed release pulled from the release host. After a person approves the diff, the client's own Git and CI open the PR." width="100%">

```mermaid
flowchart LR
  subgraph Client network
    AG[Agent and skill] --> MCP[MCP server]
    SCH[Scheduler] --> MCP
    WL[Workloads] --> COL[Read-only collector] --> MCP
    MCP -->|verify signature| CACHE[Feed cache or mirror]
    MCP -->|fix proposal| APP{{Person approves diff}}
    APP --> GIT[Own Git and CI opens PR]
  end
  HOST[Release host] -->|pull over HTTPS| CACHE
```

## 3. Managed

The client connects an agent to a hosted MCP server over HTTPS and OAuth. An optional outbound-only collector sends names and versions. Approval happens in the client's own agent. A narrowly scoped GitHub App then opens the PR, so it cannot open one on its own.

<img src="diagrams/managed.svg" alt="Managed: the client's agent connects over HTTPS and OAuth to a hosted MCP server. An optional collector sends names and versions. Workers match against a feed store. After approval a scoped GitHub App opens the PR on the client's Git host." width="100%">

```mermaid
flowchart LR
  subgraph Client
    AG[Agent and skill]
    COL[Optional collector]
    GITH[Git host]
  end
  subgraph Our cloud
    MCP[Managed MCP server] --> W[Scan and triage workers] --> STORE[(Feed store)]
    CRON[Cron pipeline] --> STORE
    MCP -->|after approval| GA[Scoped GitHub App]
  end
  AG -->|tool calls, approvals| MCP
  COL -->|names and versions| MCP
  GA -->|opens PR| GITH
```

## Self-hosted versus managed

| | Self-hosted | Managed |
| :-- | :-- | :-- |
| MCP server runs | In the client network | In our cloud, over HTTPS with OAuth |
| Leaves the client | Nothing, apart from downloading the feed | Package names, versions and runtime facts. Source only if the client opts in |
| Feed updates | Client checks the feed version and verifies the signature | We keep it current |
| Who opens the PR | The client's own Git credentials and CI | Our GitHub App with narrow permissions, after approval |
| Client effort | Install, schedule, run the collector | Add the server URL and sign in |
| Trust asked of the client | Low. They run and can read the code | Higher. They rely on our tenant isolation and security practices |
| Fits | Regulated or air-gapped teams | Small teams that want to start fast |

Managed-mode risks are in the [Threat model](threat-model.md#tenant-isolation-in-managed-mode).
