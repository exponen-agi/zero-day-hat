# Technical design

How Zero-Day Hat works today, what it does with your code, and what it sends out. Every behaviour below links to the code that does it.

## Summary

Zero-Day Hat is a local engine with two front ends: the `zdh` command line and the `zdh-mcp` server for AI agents. A scan reads your lockfiles, asks [OSV](https://osv.dev) which advisories exist for each package name, and keeps the ones whose affected range contains your installed version. If a signed feed is installed and its signature checks out, the engine joins each advisory to an *overlay* (a small reviewed file that names the vulnerable functions or modules) and checks whether your own code imports them. Every finding gets a status and a reason per stage, and one verdict: surfaced or dropped. Dropped findings are kept in a file in your cache, never deleted. Nothing runs your code, nothing writes to your repository, and no LLM is called. Product intent is in [../intent/INTENT.md](../intent/INTENT.md).

## Status of each component

| Component | Status | What exists |
| :-- | :-- | :-- |
| Engine | **Works today** | [packages/engine/src](../packages/engine/src): fingerprint, OSV client, three stages, disposition, feed verification. TypeScript run directly by Node 22.22.2 or newer, no build step |
| CLI `zdh` | **Works today** | [cli.ts](../packages/cli/src/cli.ts): `scan`, `feed-status`, `feed-update`, `explain`, `propose-fix`. Not on npm: run from a clone |
| MCP server `zdh-mcp` | **Works today** | [create-server.ts](../packages/mcp-server/src/create-server.ts): `scan`, `explain_finding`, `propose_fix`, `feed_status` over stdio. No offline option and no feed download tool |
| Feed verifier | **Works today** | [feed/load.ts](../packages/engine/src/feed/load.ts), [feed/verify.ts](../packages/engine/src/feed/verify.ts). The feed release `v0.0.1-rc3` verifies with `signature_verified: true` |
| `explain` | **Works today** | [explain.ts](../packages/engine/src/explain.ts). Reads the saved scan and the local caches only |
| `propose-fix` (dry run) | **Works today** | [fix/propose.ts](../packages/engine/src/fix/propose.ts). Picks the lowest version that clears every advisory surfaced on the same package copy. A real diff only for a direct npm dependency declared with a plain version on one line of `package.json`. Otherwise `kind: none` with a test plan and mitigations |
| LLM triage | **Partial** | [llm/](../packages/engine/src/llm) is a library with a fake, deterministic provider for tests. Off by default. Not called by the CLI or the MCP server |
| Agent skill | **Partial** | [skills/zero-day-hat/SKILL.md](../skills/zero-day-hat/SKILL.md) tells an agent how to set up a scheduled scan through the MCP server. The schedule itself is the agent's or your CI's |
| Runtime collector | **Planned (v0.2)** | No code |
| Apply fix, branch and pull request | **Planned (v0.3)** | No code. Nothing in the repository writes to a repository you scan |
| Managed (hosted) edition | **Planned (v0.4)** | No code. See [Deployment](deployment.md) |
| Feed pipeline (scheduled drafting of overlays) | **Planned** | No `pipeline/` directory. The 12 overlays in the feed were drafted by an LLM in agent sessions and reviewed by a maintainer |
| Learning loop | **Planned (v0.5)** | No code |

Milestones are in [../ROADMAP.md](../ROADMAP.md). How to call the MCP tools is in the [README](../README.md#use-it-from-your-ai-agent).

## Components and request flow

<img src="diagrams/how-it-works.svg" alt="Components of Zero-Day Hat: the CLI and MCP server call one local engine that reads lockfiles, queries OSV, verifies the signed feed and filters findings; planned parts are dashed." width="100%">

The same flow as a Mermaid diagram. It shows only what exists today.

```mermaid
flowchart LR
  CLI[zdh CLI] --> FP
  MCP[zdh-mcp server, stdio] --> FP
  subgraph Engine on your machine
    FP[Fingerprint: read lockfiles] --> MATCH[Stage 1: match versions]
    OSVC[OSV client and 24 h cache] --> MATCH
    LOAD[Feed loader: verify signature, then hashes] --> JOIN[Join overlay by advisory ID]
    MATCH --> JOIN --> USAGE[Stage 2: usage] --> EXP[Stage 3: exposure]
    EXP --> GATE[Review gate] --> DISP[Disposition: surfaced or dropped]
    DISP --> SAVED[(Saved scan in your cache)]
  end
  OSVC <-->|ecosystem and package name| OSV[api.osv.dev]
  REL[Feed release on github.com] -->|zdh feed-update only| LOAD
  SAVED --> EXPLAIN[explain and propose-fix, offline]
```

The exact rule of each stage is owned by [Filtering pipeline](filtering-pipeline.md). Schemas in [../schemas/](../schemas/) are the contract between this repository and the feed.

## One scan, step by step

What `zdh scan /path/to/repo` does, in order. The MCP `scan` tool runs the same function.

1. **Load the feed.** If a feed is stored in the cache, it is verified again from scratch: signature, then hashes ([cli.ts:59](../packages/cli/src/cli.ts#L59), [load.ts:88](../packages/engine/src/feed/load.ts#L88)). Overlay files are parsed and checked against [overlay.schema.json](../schemas/overlay.schema.json). A file that fails is refused with a warning ([overlays.ts:41](../packages/engine/src/feed/overlays.ts#L41)).
2. **Build the fingerprint.** The engine walks the repository and opens only lockfiles: `package-lock.json` (v2 or v3), `requirements*.txt`, `poetry.lock`, `uv.lock`, `Pipfile.lock`. It skips `node_modules`, `.git`, `.venv`, `venv`, `dist` and `build`, and does not follow symlinks. Nothing is executed. Unsupported lockfiles (`yarn.lock`, `pnpm-lock.yaml`, `pdm.lock`) and manifests without a lockfile become warnings ([fingerprint/index.ts:69](../packages/engine/src/fingerprint/index.ts#L69)).
3. **Decide whether the feed may be used.** Overlays are used only when the feed's signature verified and the engine meets the feed's `min_engine_version`. Otherwise the scan runs match only and says so in a warning ([scan.ts:66](../packages/engine/src/scan.ts#L66)). Overlays without an evidence link, or two overlays with one primary ID, are refused ([overlay.ts:22](../packages/engine/src/overlay.ts#L22)).
4. **Group packages.** Dependencies are grouped by ecosystem and name, so one package is one OSV lookup. Python names are normalised as PEP 503 says. Ecosystems other than npm and PyPI are counted in a warning, not checked ([scan.ts:81](../packages/engine/src/scan.ts#L81)).
5. **Ask OSV.** One `POST /v1/query` per package with the ecosystem and name only, following pages. The answer is cached for 24 hours. If a refresh fails, the old copy is used and the scan warns that it is stale. With no copy at all, the scan fails rather than report "no advisories" ([osv/client.ts:86](../packages/engine/src/osv/client.ts#L86), [scan.ts:98](../packages/engine/src/scan.ts#L98)).
6. **Stage 1, match.** Each advisory is compared with each installed copy using npm semver or PEP 440 ordering ([match.ts:37](../packages/engine/src/stages/match.ts#L37)).
7. **Join the overlay.** By advisory ID or alias, in both directions, ignoring case ([overlay.ts:57](../packages/engine/src/overlay.ts#L57)). If match dropped the advisory, or no overlay joins, usage and exposure are `skipped`.
8. **Stage 2, usage.** Only when an overlay joined: the engine reads the repository's files into memory once ([usage.ts:31](../packages/engine/src/stages/usage.ts#L31)) and looks for imports of the package and the names of the affected symbols ([usage.ts:114](../packages/engine/src/stages/usage.ts#L114)).
9. **Stage 3, exposure.** Compares the overlay with what the fingerprint says about exposure. It never drops ([exposure.ts:8](../packages/engine/src/stages/exposure.ts#L8)).
10. **Review gate and disposition.** A drop that comes from an overlay nobody has reviewed is turned into `unknown` ([disposition.ts:27](../packages/engine/src/disposition.ts#L27)). Then one disposition is chosen ([disposition.ts:44](../packages/engine/src/disposition.ts#L44)).
11. **Save and report.** The full result, dropped findings included, is written to the cache ([cli.ts:152](../packages/cli/src/cli.ts#L152), [store.ts:32](../packages/engine/src/store.ts#L32)). The CLI prints the surfaced findings and warnings, or the whole result with `--json`. Exit code: `0` nothing surfaced, `1` something surfaced, `2` when no package was looked up (nothing was checked) or on error ([cli.ts](../packages/cli/src/cli.ts)).

`explain` and `propose-fix` then work from the saved scan and the OSV cache, with no network call ([explain.ts:45](../packages/engine/src/explain.ts#L45)).

## What the engine does with your code

- **Lockfiles** are read on every scan. Only package names, versions, dev markers and dependency links are kept.
- **Other files** are read only when a verified overlay joins a finding. Then every file under 1 MiB in the repository is read into memory, except under `node_modules`, `.git`, `__pycache__` and Python virtual environments ([usage.ts:10](../packages/engine/src/stages/usage.ts#L10)). That includes config files. Source files are searched with regular expressions for imports and symbol names. Before a drop, other files are also searched for the package name. Nothing is executed and the file contents are not stored or sent.
- **Stage reasons** can name a file path and a line number, for example `src/index.js:1`. They never quote source lines. Reasons are stored in the saved scan in your cache, and returned to whoever called the CLI or the MCP tool.
- **`propose-fix`** reads the `package.json` next to the lockfile to build a diff. It writes nothing.

## What leaves your machine

This is the canonical list. The rule it implements is [constitution principle II](../.specify/memory/constitution.md).

| Destination | When | Exact fields sent | How to turn it off |
| :-- | :-- | :-- | :-- |
| `api.osv.dev`, `POST /v1/query` | `zdh scan` and the MCP `scan` tool, for each package whose cached answer is older than 24 hours | JSON body `{"package": {"ecosystem": "npm", "name": "lodash"}}`, plus OSV's `page_token` when paging. No version, path, file content or repository name. Private package names are sent too. Like any HTTPS request, it also reveals your IP address and the time | `zdh scan --offline` uses only the cache and fails if an answer is missing. The MCP server has no offline option |
| `github.com`, then GitHub's asset hosts (`release-assets.githubusercontent.com`, `objects.githubusercontent.com`) | Only `zdh feed-update`. A plain HTTPS download of three release files. Every redirect is checked against this host list ([download.ts:19](../packages/engine/src/feed/download.ts#L19)) | Nothing but the request for the release files | Do not run `feed-update`, or copy the files in with `zdh feed-update --from-dir <dir>` |
| Your AI agent, through MCP | Every MCP tool call | The tool result: package names, versions, advisory IDs, stage reasons with file paths and line numbers, diffs of `package.json` | This is your agent's data path, not the engine's. If the agent uses a hosted model, the result goes to that model's provider. Use the CLI instead |

There is no other traffic. Sigstore verification is offline against a trusted root committed in [packages/engine/trust/](../packages/engine/trust/README.md). `explain`, `propose-fix` and `feed-status` make no network call. There are no LLM calls, no telemetry and no account. The test [egress.test.ts](../packages/engine/tests/integration/egress.test.ts) checks that a scan contacts only `api.osv.dev` and sends only ecosystem and name. The benchmark command `npm run replay:verify` also sends versions from the checked-in dataset, never from a scanned repository.

## What is written to disk

Everything goes to one cache directory, chosen by [cache-dir.ts:9](../packages/engine/src/cache-dir.ts#L9):

| Platform | Cache directory |
| :-- | :-- |
| Any, if set | `$ZDH_CACHE_DIR` |
| Linux | `$XDG_CACHE_HOME/zero-day-hat` if that is an absolute path, else `~/.cache/zero-day-hat` |
| macOS | `~/Library/Caches/zero-day-hat` |
| Windows | `%LOCALAPPDATA%\zero-day-hat` |

| Path inside the cache | Holds | Written by |
| :-- | :-- | :-- |
| `osv/packages/<ecosystem>/<name>.json` | The OSV answer for one package and when it was fetched | `scan` |
| `scans/<sha256 of the absolute repo path>.json` | The full last scan of that repository, dropped findings included. This is the dropped log | `scan`, CLI and MCP ([store.ts:24](../packages/engine/src/store.ts#L24)) |
| `feed/verified/` | `manifest.json`, `bundle.tar.gz`, `manifest.json.sigstore.json`, and `verified.json`, a record for people that is never read back | `feed-update`, only after the release verifies |
| `feed/download-*`, `feed/verified.incoming` | Temporary. Removed when `feed-update` ends or the new feed is swapped in | `feed-update` |

The CLI and the MCP server share this cache. Nothing is written into the scanned repository. The test [propose-fix.test.ts](../packages/engine/tests/integration/propose-fix.test.ts) checks that `scan`, `explain` and `propose-fix` leave the working tree byte-identical. The LLM triage library can write an `llm/` folder, but nothing calls it today.

## How the feed is trusted

A feed release is three files: `manifest.json`, its Sigstore signature `manifest.json.sigstore.json`, and a `.tar.gz` bundle. Only the manifest is signed. It lists the SHA-256 of the bundle and of every file inside.

Verification order for a new release ([load.ts:55](../packages/engine/src/feed/load.ts#L55)):

1. The signature over the exact manifest bytes is checked first. A release with no signature file is refused without further work.
2. Exactly one `.tar.gz` must be present.
3. The bundle's SHA-256 must equal `bundle_sha256` in the manifest.
4. The bundle is unpacked in memory, never on disk, with a 64 MiB limit. Only regular files listed in the manifest are accepted. Absolute paths, `..`, links and duplicates are refused. Every file must match its listed size and SHA-256 ([verify.ts:139](../packages/engine/src/feed/verify.ts#L139)).
5. The engine version must be at least `min_engine_version`.
6. Rollback check: a release generated before the feed in use is refused. The same release again is a no-op ([load.ts:116](../packages/engine/src/feed/load.ts#L116)).

What the signature check requires ([verify.ts:194](../packages/engine/src/feed/verify.ts#L194)):

- The certificate chains to the Sigstore public-good trusted root pinned in [sigstore-trusted-root.json](../packages/engine/trust/README.md). Its source and refresh steps are in that README. No network is needed.
- The transparency log entry is valid.
- The bundle signs the manifest bytes directly. A DSSE envelope is refused.
- The certificate identity matches `^https://github\.com/exponen-agi/zero-day-hat-feed/\.github/workflows/release\.yml@refs/tags/v.*$`: the feed repository's release workflow, run for a `v` tag.
- The OIDC issuer is exactly GitHub Actions, `https://token.actions.githubusercontent.com`.

After that:

- **Re-verified on every load.** The stored feed is checked again, signature and hashes, each time the CLI or an MCP tool reads it. Nothing recorded at storing time is trusted ([load.ts:88](../packages/engine/src/feed/load.ts#L88)).
- **A failed update keeps the last good feed.** The new release is refused, the stored one stays in use, and `feed-status` reports the reason ([load.ts:161](../packages/engine/src/feed/load.ts#L161)). A new feed is written beside the old one and swapped in, so a crash leaves no half-written feed.
- **Age is a warning, not a block.** A feed older than `--max-feed-age-hours` (default 48) is still used, with a warning.
- **Overrides.** `ZDH_FEED_IDENTITY` (must be anchored with `^` and `$`), `ZDH_FEED_ISSUER` and `ZDH_FEED_TRUSTED_ROOT` (a file, for a private Sigstore) replace the defaults. A bad value means no feed is verified, never a fallback ([verify.ts:241](../packages/engine/src/feed/verify.ts#L241)).

## Safety guarantees and where they are enforced

| Guarantee | Enforced in | Tested by |
| :-- | :-- | :-- |
| A scan sends only ecosystem and package name, only to `api.osv.dev` | [osv/client.ts](../packages/engine/src/osv/client.ts#L86) | [egress.test.ts](../packages/engine/tests/integration/egress.test.ts), [osv-client.test.ts](../packages/engine/tests/unit/osv-client.test.ts), [server.test.ts](../packages/mcp-server/tests/server.test.ts) |
| A failed OSV lookup never reads as "no advisories" | [osv/client.ts](../packages/engine/src/osv/client.ts#L57) | [osv-client.test.ts](../packages/engine/tests/unit/osv-client.test.ts) |
| Nothing is written to the scanned repository | [store.ts](../packages/engine/src/store.ts#L24), [fix/propose.ts](../packages/engine/src/fix/propose.ts#L74) | [propose-fix.test.ts](../packages/engine/tests/integration/propose-fix.test.ts), [server.test.ts](../packages/mcp-server/tests/server.test.ts) |
| An unknown never drops a finding | [disposition.ts](../packages/engine/src/disposition.ts#L44) | [disposition.test.ts](../packages/engine/tests/unit/disposition.test.ts), [drops.test.ts](../packages/engine/tests/unit/drops.test.ts) |
| An unreviewed overlay cannot drop a finding | [disposition.ts](../packages/engine/src/disposition.ts#L27), applied in [findings.ts](../packages/engine/src/findings.ts#L33) | [disposition.test.ts](../packages/engine/tests/unit/disposition.test.ts), [drops.test.ts](../packages/engine/tests/unit/drops.test.ts) |
| Every stage has a reason, and every drop is kept | [findings.ts](../packages/engine/src/findings.ts), [store.ts](../packages/engine/src/store.ts#L32) | [drops.test.ts](../packages/engine/tests/unit/drops.test.ts), [store.test.ts](../packages/engine/tests/unit/store.test.ts), [cli.test.ts](../packages/cli/tests/cli.test.ts) |
| An unsigned, tampered, wrongly signed or older feed is never used | [feed/load.ts](../packages/engine/src/feed/load.ts#L131), [feed/verify.ts](../packages/engine/src/feed/verify.ts#L194) | [feed-load.test.ts](../packages/engine/tests/unit/feed-load.test.ts), [verify.test.ts](../packages/engine/tests/unit/verify.test.ts), [cli.test.ts](../packages/cli/tests/cli.test.ts) |
| A feed download touches only the allowed hosts and size limits | [feed/download.ts](../packages/engine/src/feed/download.ts#L87) | [feed-download.test.ts](../packages/engine/tests/unit/feed-download.test.ts) |
| `propose-fix` is a dry run | [fix/propose.ts](../packages/engine/src/fix/propose.ts#L74) | [propose.test.ts](../packages/engine/tests/unit/propose.test.ts), [propose-fix.test.ts](../packages/engine/tests/integration/propose-fix.test.ts) |
| LLM triage, when used as a library, sees only structured fields of surfaced findings and cannot change a disposition | [llm/triage.ts](../packages/engine/src/llm/triage.ts#L17), [llm/types.ts](../packages/engine/src/llm/types.ts#L24) | [triage.test.ts](../packages/engine/tests/unit/triage.test.ts) |

## Known limits today

- **No call graph.** Usage is a text search for imports and symbol names. A package that is imported but used only through another path gives `unknown`, not a drop.
- **Usage can drop only a direct npm dependency** that no other installed package requires and that nothing in the repository imports or names. Usage never drops a PyPI package, because the Python lockfiles do not say which packages are direct.
- **Few overlays can drop a finding.** All 12 overlays in the feed are reviewed, but only those that name functions, classes or modules for an npm package can drop at usage: today systeminformation and mongo-express. Overlays with only config or endpoint symbols give `unknown`, and overlays with no symbols skip the usage step. Most drops still come from stage 1.
- **Exposure never drops**, and the CLI has no way to say that a system is internet-facing. Only a fingerprint passed to the MCP `scan` tool can set it.
- **npm means `package-lock.json` only.** `yarn.lock` and `pnpm-lock.yaml` are reported as unsupported. `requirements*.txt` lines without an exact `==` pin are skipped with a warning.
- **The MCP server has no offline mode** and cannot download a feed. Use the CLI for both. Both share one cache.
- **OSV answers are cached for 24 hours**, so an advisory published in that window can be missed until the next refresh.
- **No LLM is wired in.** The triage library exists but nothing calls it.
- **The replay benchmark measures stage 1 only**, not noise reduction on real repositories.

## Planned

In short: a runtime collector (v0.2), applying an approved fix as a branch and pull request (v0.3), a managed edition (v0.4) and a learning loop that proposes rule changes (v0.5). Exit criteria are in [../ROADMAP.md](../ROADMAP.md). Open design questions are tracked in [../intent/INTENT.md](../intent/INTENT.md#open-questions).

Risks and mitigations: [Threat model](threat-model.md). Where each part runs: [Deployment](deployment.md).
