<div align="center">

# Zero-Day Hat

**An open-source MCP server and agent skill that filters new vulnerability advisories down to what matters for your system, then proposes fixes as pull requests only after you approve.**

Pre-alpha: design stage, nothing is released yet.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Status: pre-alpha](https://img.shields.io/badge/status-pre--alpha-orange)
[![CI](https://github.com/exponen-agi/zero-day-hat/actions/workflows/ci.yml/badge.svg)](https://github.com/exponen-agi/zero-day-hat/actions/workflows/ci.yml)

</div>

## Why Zero-Day Hat

Detecting known vulnerabilities is a solved, free commodity. Dependabot, Trivy, Grype and OSV-Scanner all do it. What small and mid-size teams still lack is the step after detection:

- **Noise.** Scanners report every matching CVE without checking whether the vulnerable code is loaded, reachable or exposed. Alerts get ignored.
- **Latency.** The gap between a disclosure and a verified fix in your system is where damage happens, and nobody on a small team watches the feeds.
- **Fix friction.** Even a relevant alert needs someone to work out the upgrade, test it and open the PR.

## What makes it different

Zero-Day Hat sits beside your scanner. It does not replace one. Short version (details, sources and the cases where you should not use it are in [Why Zero-Day Hat](docs/why-zero-day-hat.md)):

| | Report every match | Relevance filter (usage, exposure) | Agent-native (MCP) | Fix PR after approval | Source stays local |
| :-- | :--: | :--: | :--: | :--: | :--: |
| Dependabot, Trivy, Grype, OSV-Scanner | Yes | Limited | Varies | Varies | Varies |
| Commercial SCA with reachability | Yes | Yes | Some | Some | Varies |
| Free vulnerability-lookup MCP servers | Lookup only | No | Yes | No | Varies |
| **Zero-Day Hat (planned)** | Yes, then filtered | Yes | Yes | Yes | Yes |

The table is a summary of design intent, not a measured result. Incumbents are moving into this area, and the filter is unproven. See [Status and roadmap](#status-and-roadmap).

## How it works

<img src="docs/diagrams/high-level.svg" alt="A signed feed flows into a local engine that builds a repo fingerprint and narrows advisories through match, usage, exposure and LLM triage stages, logging everything it drops." width="100%">

1. **Fingerprint.** The engine builds a local description of your repo and, later, its running workloads: dependencies, versions, stack and exposure.
2. **Filter.** Advisories are matched against the fingerprint in stages (match, usage, exposure). Every advisory that is dropped is logged with a reason.
3. **Triage.** An LLM sees only the survivors, as structured fields, and explains the finding and the likely fix. Results are cached.
4. **Fix with approval.** A dry-run diff and test plan are shown. Only after a person approves does it open a branch and a PR. It never pushes to a default branch and never auto-merges.

Details: [Architecture](docs/architecture.md) and [Filtering pipeline](docs/filtering-pipeline.md).

## Planned usage

Design intent only. None of this exists yet, and there is nothing to install.

```text
# MCP tools (v0.1 contract, planned)
scan(path?, fingerprint?)      -> findings[]
explain_finding(id)            -> structured explanation
propose_fix(id)                -> dry-run diff + test plan (never writes)
feed_status()                  -> feed version, signature verified, age, tier counts
apply_fix(id, approval_token)  -> branch + PR (v0.3, requires approval)
```

The same commands are planned for a CLI and a CI action.

## Deployment modes

| | Self-hosted | Managed (planned, v0.4) |
| :-- | :-- | :-- |
| Where it runs | Your network | Hosted MCP server over HTTPS and OAuth |
| What leaves your side | Only the download of the signed feed | Package names, versions, runtime facts |
| Fits | Regulated or air-gapped teams | Small teams that want to start fast |

Full comparison and diagrams: [Deployment](docs/deployment.md).

## Status and roadmap

Pre-alpha. The design is written down, the code is not. The project exists to answer one question: does the filter remove a large share of alerts without hiding a real one? Success and kill criteria are in [intent/INTENT.md](intent/INTENT.md#success-and-kill-criteria). Milestones are in [ROADMAP.md](ROADMAP.md).

## Repositories

| Repository | Holds |
| :-- | :-- |
| [zero-day-hat](https://github.com/exponen-agi/zero-day-hat) (this one) | Engine, MCP server, CLI, skill, collector, pipeline code, schemas, docs |
| [zero-day-hat-feed](https://github.com/exponen-agi/zero-day-hat-feed) | Reviewed overlays, rule packs, a pre-CVE watchlist and signed releases. It is not a copy of any advisory database |

## Documentation

Start at the [documentation index](docs/README.md). Product intent is in [intent/INTENT.md](intent/INTENT.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Coding agents working in this repo should read [AGENTS.md](AGENTS.md) first.

## Security

See [SECURITY.md](SECURITY.md) for how to report a vulnerability. The design-level risks are in the [threat model](docs/threat-model.md).

## License

[MIT](LICENSE)
