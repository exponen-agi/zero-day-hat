<div align="center">

# Zero-Day Hat

**Find the new vulnerabilities that actually affect your code. See why the others were set aside.**

Zero-Day Hat checks your lockfiles against public vulnerability advisories, then asks a second question
that most scanners skip: *does your code actually use the vulnerable part?*
It runs on your machine, from the command line or from any MCP-capable AI agent.
Every finding it sets aside is kept with the reason, so you can check its work.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: pre-alpha](https://img.shields.io/badge/status-pre--alpha-orange)
[![CI](https://github.com/exponen-agi/zero-day-hat/actions/workflows/ci.yml/badge.svg)](https://github.com/exponen-agi/zero-day-hat/actions/workflows/ci.yml)
![Node 22.22.2+](https://img.shields.io/badge/node-%E2%89%A522.22.2-339933)

[Start here](#start-here) · [Two repositories](#how-the-two-repositories-work-together) · [Quick start](#quick-start) · [Use it from your AI agent](#use-it-from-your-ai-agent) · [What works today](#what-works-today) · [What leaves your machine](#what-leaves-your-machine) · [How it works](#how-it-works) · [Docs](#documentation)

</div>

<img src="docs/diagrams/hero-funnel.svg" alt="Your lockfiles go into a local engine. It checks each advisory in three steps: is this version affected, does your code use the vulnerable part, can an attacker reach it. Matches come out as findings you can explain and fix. Everything set aside is logged with a reason. Source code never leaves your machine." width="100%">

> **Status: pre-alpha.** The engine, CLI and MCP server work today and run from source (311 tests pass).
> Nothing is packaged on npm yet. Some parts are still planned. The [status table](#what-works-today)
> says exactly which.

## Start here

Pick the path that matches why you are here. You do not need a security background for any of them.

| I am | I want to | Start with |
| :-- | :-- | :-- |
| A decision maker, engineering manager or product manager | Decide whether to run a pilot on our own repositories | [Evaluate Zero-Day Hat for your team](docs/evaluate.md) (10 minutes) |
| A developer, new to security tools | Scan one of my projects and connect my AI agent | [Quick start](docs/quickstart.md) (10 minutes) |
| An engineer setting it up properly | Add the signed feed, use it over MCP, run it in CI | [Getting started](docs/getting-started.md) (15 minutes) |
| A security reviewer | Check what it sends, stores and trusts | [Technical design](docs/architecture.md) and [threat model](docs/threat-model.md) |
| A contributor | Fix, extend or review something | [CONTRIBUTING.md](CONTRIBUTING.md) |

Zero-Day Hat is **two repositories that work together**: this one is the tool, and
[zero-day-hat-feed](https://github.com/exponen-agi/zero-day-hat-feed) is the knowledge it downloads.
You only install this one. See [how they work together](#how-the-two-repositories-work-together).

## Why this exists

New vulnerability advisories are published every day. AI tools make it cheaper for attackers to turn a fresh
advisory into a working exploit, and AI coding agents add dependencies faster than people can review them.
Finding known-vulnerable packages is no longer the hard part: Dependabot, Trivy, Grype and OSV-Scanner do it
well, for free. What still hurts is what comes after:

| The problem | What usually happens | What Zero-Day Hat does |
| :-- | :-- | :-- |
| **Too many alerts** | The scanner flags every vulnerable version, whether or not your code touches the buggy function. People stop reading alerts. | Checks whether your code imports or calls the vulnerable part, and sets aside what it can prove you do not use. Every drop is logged with its reason. |
| **Slow reaction** | Nobody on a small team watches advisory feeds, so a new disclosure sits unnoticed. | A scheduled check from your AI agent or CI. It reports only what matters for this repository. |
| **Fixing takes work** | Someone still has to work out the safe version, the diff and the test plan. | Proposes the exact version bump as a diff, plus a test plan. It never changes anything until you approve. |

It sits **beside** your scanner. It does not replace it. A fair comparison with other tools, and when *not* to
use this, is in [Why Zero-Day Hat](docs/why-zero-day-hat.md).

## See it work

The same vulnerable package (`systeminformation@5.3.0`, CVE-2021-21315, exploited in the wild) in two small
repositories. One calls the vulnerable function. The other only lists the package in `package.json`.

```text
# Repository A: src/index.js calls si.inetLatency()
SURFACED GHSA-2m8v-572m-ff2v npm systeminformation@5.3.0
  match: 5.3.0 is inside the affected range (introduced 0, fixed 5.3.1)
  usage: systeminformation is imported in src/index.js and inetLatency is referenced at src/index.js:1

# Repository B: the package is installed but never imported (zdh explain on the dropped finding)
GHSA-2m8v-572m-ff2v npm systeminformation@5.3.0 (package-lock.json): dropped
  reason: dropped at usage: systeminformation is a direct dependency that no other installed package
          requires, and none of the 3 files in the repository imports systeminformation, names it,
          or references inetLatency, inetChecksite, services, processLoad, getDynamicData, getAllData ...
  overlay review: reviewed by cloudbloqavi on 2026-12-17, drafted by llm
```

For repository A it shows you the exact line that uses the vulnerable function. For repository B it worked
out that nothing uses the package, so it set the finding aside: the scan counts it as dropped, and the
saved result keeps the reason. A drop needs knowledge that a person has reviewed. A drop based on an
unreviewed draft is turned into "don't know", and the finding stays surfaced. **The tool would rather show
you one alert too many than hide a real one.**

This drop is narrow today. It can happen only for an npm package that is a direct dependency nothing else
needs, when the overlay names functions, classes or modules. In the current feed that is systeminformation
and mongo-express. A Python package never drops at this step, because Python lockfiles do not say which
dependencies are direct.

The extra knowledge ("the bug is in these six functions") comes from a small, signed file in the
[zero-day-hat-feed](https://github.com/exponen-agi/zero-day-hat-feed) repository.
[How an overlay works](https://github.com/exponen-agi/zero-day-hat-feed#what-an-overlay-adds).
Output above is trimmed from real runs.

## How the two repositories work together

Zero-Day Hat is split into a tool and the knowledge the tool uses. They live in separate repositories so the
knowledge can be reviewed, signed and released on its own schedule.

```text
 zero-day-hat (this repo)                        zero-day-hat-feed
 the tool you install and run                    data only: nothing to install or run
 ──────────────────────────────                  ───────────────────────────────────────
 CLI (zdh) and MCP server (zdh-mcp)   reads ◄──  overlays: small reviewed files that add
 engine, agent skill, schemas, docs   signed     "which function, when exploitable, how to
                                      releases   fix" to an existing advisory ID
```

How they coordinate, step by step:

1. **You install only this repository** and run `zdh scan` on your project, or let your AI agent call it.
2. **The engine reads your lockfiles** (the files that pin your dependency versions) and asks
   [OSV](https://osv.dev), a public advisory database, which known vulnerabilities exist for those packages.
3. **Maintainers of the feed repository write overlays.** An overlay is a small file keyed by an advisory ID
   that says which functions are affected and how to fix it, with an evidence link for every claim. Each one
   arrives as a pull request and is reviewed.
4. **A release of the feed is built and signed** by that repository's CI.
5. **`zdh feed-update` downloads the release** and checks its signature and every file hash on your machine
   before using it.
6. **The engine uses the overlays** to check whether your code actually uses the vulnerable part.

**Without the feed, the tool still works:** it matches your versions against OSV, like other scanners. The
feed is what lets it go further. Only an overlay a person has reviewed can set a finding aside.

The feed is **not a copy** of any advisory database. Advisory facts stay upstream in OSV, GitHub Advisories and
CISA KEV. The feed adds only what they lack. [Read the feed README](https://github.com/exponen-agi/zero-day-hat-feed).

## Quick start

New to this? The [quick start guide](docs/quickstart.md) walks through the same steps in plain words.

You need Node.js 22.22.2 or newer and git. Packages are not on npm yet, so you run it from a clone.

```bash
git clone https://github.com/exponen-agi/zero-day-hat.git
```

```bash
cd zero-day-hat && npm ci
```

```bash
node packages/cli/src/cli.ts scan /absolute/path/to/your/project
```

Use an absolute path. `npm run zdh -- scan .` scans the Zero-Day Hat checkout itself, because npm runs scripts
from the package root. Then dig into any finding:

```bash
node packages/cli/src/cli.ts explain '<finding-id>' /absolute/path/to/your/project
```

```bash
node packages/cli/src/cli.ts propose-fix '<finding-id>' /absolute/path/to/your/project
```

`scan` exits with `0` when nothing is surfaced, `1` when something is, and `2` when nothing was checked or on
error, so it fits into CI.
Supported today: npm (`package-lock.json`) and Python (`requirements*.txt` with exact pins, `poetry.lock`,
`uv.lock`, `Pipfile.lock`).

**[Getting started guide](docs/getting-started.md)**: a demo project with real findings, adding the signed
feed, CI, and troubleshooting.

## Use it from your AI agent

`zdh-mcp` is an [MCP](https://modelcontextprotocol.io) server over stdio. Any MCP client can use it, for
example Claude Code, Cursor or Claude Desktop. Add it to your client's MCP config:

```json
{
  "mcpServers": {
    "zero-day-hat": {
      "command": "node",
      "args": ["/absolute/path/to/zero-day-hat/packages/mcp-server/src/server.ts"]
    }
  }
}
```

You do not start the server or keep it running yourself. Your agent launches it in the background when the
agent starts, talks to it over standard input and output, and stops it when the agent exits. You register it
once.

Then ask your agent something like *"Scan /path/to/my-app for vulnerabilities that matter and explain the most
serious one."* Per-client setup steps are in the [getting started guide](docs/getting-started.md).

| Tool | What it does | Changes anything? |
| :-- | :-- | :-- |
| `scan` `{path?, fingerprint?, include_dropped?}` | Scans a repository and returns every finding, dropped ones included with their reasons | No |
| `explain_finding` `{id, path?}` | Advisory details, the result and reason of each step, the evidence links | No |
| `propose_fix` `{id, path?}` | A dry-run diff and test plan, or mitigations when no safe version exists | No |
| `feed_status` `{}` | Which feed is installed, whether its signature verified, how old it is | No |

None of the tools write to your repository. Opening a branch and a pull request after your approval is
planned for v0.3. For scheduled checks, there is an [agent skill](skills/zero-day-hat/SKILL.md).

## What works today

| Capability | Status | Notes |
| :-- | :-- | :-- |
| Read npm and Python lockfiles | **Works today** | `package-lock.json` v2/v3, `requirements*.txt` (exact pins), `poetry.lock`, `uv.lock`, `Pipfile.lock`. yarn and pnpm are reported as unsupported |
| Match versions against OSV | **Works today** | npm semver and Python PEP 440 ranges, cached, offline mode |
| Verify the signed feed | **Works today** | Sigstore signature checked offline against a pinned trust root, then every file hash. Rollback refused |
| Usage check from overlays | **Partial** | Import and symbol-name check, no call graph. Can drop only a direct npm dependency that nothing imports, from a reviewed overlay that names functions, classes or modules. All 12 overlays in the feed are reviewed; 2 of them (systeminformation, mongo-express) can drop today. A PyPI package never drops at this step |
| Exposure check | **Partial** | Reads `internet_facing` from a fingerprint passed over MCP. Never drops. The CLI has no input for it yet |
| `explain` and `propose-fix` (dry run) | **Works today** | Diffs for direct npm dependencies pinned to a plain version. Otherwise a test plan and mitigations |
| MCP server (`zdh-mcp`) | **Works today** | 4 tools over stdio. No offline option, and it cannot download a feed (use the CLI) |
| LLM triage | **Partial** | A library with a test-only provider. Not called by the CLI or MCP server, so no LLM is used |
| Replay benchmark | **Works today** | 26 past advisories, 52 cases: 22 of 22 vulnerable versions surfaced, 22 of 22 fixed versions dropped. This tests the match step only |
| Noise reduction on real repositories | **Not measured yet** | A usage drop works on the signed feed (see [See it work](#see-it-work)), but how much noise it removes on real repositories is unknown. The pilot on 5 to 10 real repositories is the test that decides whether the project continues |
| Fix branch and PR after approval | Planned (v0.3) | |
| Runtime collector (what is actually deployed) | Planned (v0.2) | |
| Hosted (managed) edition | Planned (v0.4) | |
| Learning loop that proposes rule changes | Planned (v0.5) | A person approves each one |

Milestones are in [ROADMAP.md](ROADMAP.md), and the ordered next steps are in [intent/NEXT.md](intent/NEXT.md).
What the project is for, and when it should stop, is in [intent/INTENT.md](intent/INTENT.md).

## What leaves your machine

| What is sent | To | When | How to stop it |
| :-- | :-- | :-- | :-- |
| Ecosystem and package name, for example `npm` and `lodash`. Never versions, paths, file contents or the repository name | `api.osv.dev` | `scan`, with answers cached for 24 hours | `zdh scan --offline` uses only the cache |
| Nothing. A download only | `github.com` releases of the feed repository | `zdh feed-update` | Copy the feed in and use `zdh feed-update --from-dir` |
| Tool results: package names, versions, advisory IDs, reasons with file paths and line numbers | Your AI agent, and the model behind it | When you use the MCP server | Use the CLI. This is your agent's data path, not the engine's |

That is the full list today. The engine itself makes no LLM calls, no telemetry and no account. Private package names are
sent to OSV, because a lookup needs the name. The rule behind this list is
[principle II of the constitution](.specify/memory/constitution.md), and the full table, with what is written
to disk, is in the [technical design](docs/architecture.md).

## How it works

This section and the next ones are for engineers who want the detail. You do not need them to get started.

```text
 YOUR MACHINE ──────────────────────────────────────────────────────────────────────────────────
                                                                              ┌──► explain
 lockfiles ─► fingerprint ─► 1 MATCH ─► 2 USAGE ─────► 3 EXPOSURE ─► findings ┤
 (read only,   (name,         is this    does your code   can an attacker      └──► propose fix
  nothing      version,       version    import or call   reach it?                 (dry run)
  executed)    direct?)       affected?  the bug?
                    │              │           │                │
                    │              ▼           ▼                ▼
                    │         ┌──────────────────────────────────────────────┐
                    │         │ dropped log: every drop, with stage + reason │
                    │         └──────────────────────────────────────────────┘
 ───────────────────┼──────────────────────▲────────────────────────────────────────────────────
                    ▼                      │
     api.osv.dev: which advisories     signed feed: which function is vulnerable,
     exist for this package name?      when it is exploitable, how to fix it
     (ecosystem + name only)           (verified with Sigstore before use)
```

1. **Fingerprint.** Reads your lockfiles and lists every dependency: name, version, direct or transitive.
   Nothing in your project is executed.
2. **Match.** Asks [OSV](https://osv.dev) which advisories exist for each package, then keeps only the ones
   whose affected range includes your exact version.
3. **Usage.** Uses a reviewed *overlay* from the signed feed, which names the vulnerable functions or modules,
   to check whether your code imports or calls them.
4. **Exposure.** Checks what you told it about the system, such as whether it faces the internet. Today
   this step can confirm a finding but never drops one.
5. **Findings.** Each finding records the result of every step and one verdict: *surfaced* (shown to you) or
   *dropped* (set aside, reason kept).

Four rules hold everywhere:

- **"Don't know" never hides a finding.** If any step is unsure, the finding stays surfaced.
- **Unreviewed knowledge never hides a finding.** Only an overlay a person has reviewed can cause a drop.
- **Nothing is dropped silently.** Dropped findings are saved with their stage and reason, and `scan` returns
  them by default.
- **Nothing is written to your repository.** Results go to a local cache. Fixes are proposals until you
  approve.

Full detail for engineers: [Technical design](docs/architecture.md), with file-level references, and the exact
[filtering rules](docs/filtering-pipeline.md).

## Documentation

| If you want to | Read |
| :-- | :-- |
| Try it in 10 minutes, no security background needed | [Quick start](docs/quickstart.md) |
| Set it up fully: feed, MCP, CI, troubleshooting | [Getting started](docs/getting-started.md) |
| Decide whether to run a pilot | [Evaluate Zero-Day Hat for your team](docs/evaluate.md), [Why Zero-Day Hat](docs/why-zero-day-hat.md), then [What works today](#what-works-today) |
| Review it for your organisation (security, CTO) | [Technical design](docs/architecture.md), [Threat model](docs/threat-model.md), [Deployment](docs/deployment.md) |
| Understand every filtering rule | [Filtering pipeline](docs/filtering-pipeline.md) |
| Look up a term | [Glossary](docs/glossary.md) |
| Contribute | [CONTRIBUTING.md](CONTRIBUTING.md), [Development](docs/development.md). Coding agents start at [AGENTS.md](AGENTS.md) |

All documents: [docs/README.md](docs/README.md).

## Contributing

Contributions are welcome. Good first ones are a parser for another lockfile format, more replay cases checked
against OSV, or reviewing one of the draft overlays in the feed repository. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md). The risks we design against,
and which protections are in place today, are in the [threat model](docs/threat-model.md).

## License

[MIT](LICENSE)
