# Why Zero-Day Hat

Zero-Day Hat is pre-alpha. This page states the problem, our position against existing tools, and where it should not be used. Competitive facts are from vendor and community pages as of 2026-11 and will age. Check the linked sources.

## The problem

Detecting known vulnerabilities is free and good. The gaps that remain for small and mid-size teams are listed in [intent/INTENT.md](../intent/INTENT.md#the-problem): noise, latency and fix friction.

## The wedge

1. **Relevance.** Remove advisories that cannot affect this system, using a local fingerprint and, later, a runtime inventory. See [Filtering pipeline](filtering-pipeline.md).
2. **Speed.** Watch the feed version on a schedule so a disclosure reaches your agent without someone reading advisories.
3. **Approved fixes.** Turn a relevant finding into a dry-run diff and, after approval, a PR.

This wedge is unproven. It holds only if the filter removes noise without hiding real issues, which the replay benchmark must show. The pass and stop criteria are in [intent/INTENT.md](../intent/INTENT.md#success-and-kill-criteria).

## Comparison

| Tool | What it does well today | Where Zero-Day Hat differs (design intent) |
| :-- | :-- | :-- |
| Dependabot (GitHub) | Alerts and update PRs. Dependabot alerts, CodeQL and Copilot Autofix are free on public repos. On private repos, Code Security is $30 and Secret Protection $19 per active committer per month on Team and Enterprise plans ([GitHub plans](https://github.com/security/plans)) | Adds a relevance filter and a fix flow driven from your agent. Does not replace it |
| Trivy, Grype, OSV-Scanner | Free, open source scanners. They report every matching CVE with no reachability check. OSV-Scanner offers guided remediation for npm and Maven ([overview](https://appsecsanta.com/sca-tools/open-source-sca-tools)) | Same detection input (OSV), plus filtering on top. We expect to run beside them |
| Snyk | Free plan with monthly test caps (open source 400, code 100, IaC 300, container 100). Team plan about $25 per contributing developer per month with 5 to 10 seats ([plans](https://snyk.io/plans/), [usage limits](https://docs.snyk.io/platform-administration/snyk-hierarchy/usage-settings)). Reachability is a commercial Snyk Open Source feature | Open source and local first. Less mature, and unproven |
| Endor Labs | Reachability-based analysis, and one MCP server for Cursor, Claude Code, Codex, VS Code, Copilot and Gemini CLI ([Endor Labs](https://www.endorlabs.com/solutions/ai-code-security)) | Closest in approach. Commercial and broader. Ours is open and narrower |
| GitHub Advanced Security | GitHub's paid Code Security and Secret Protection products for private repos (pricing in the Dependabot row) | Works across Git hosts and agents, and keeps analysis local |
| Google Big Sleep and CodeMender | Research and early agents that find and patch vulnerabilities, offered as CodeMender on Google Cloud ([announcement](https://deepmind.google/blog/introducing-codemender-an-ai-agent-for-code-security/)) | They look for unknown bugs. We do not. We shrink the time from public disclosure to a verified fix |
| Free MCP vulnerability-lookup servers | Wrap NVD, CISA KEV and OSV lookups ([list](https://mcpservers.org/topics/security-mcp)) | A lookup answers "is this CVE real". We aim to answer "does it matter here" |

Reachability analysis is also sold by Contrast ([overview](https://appsecsanta.com/sca-tools/open-source-sca-tools)). Incumbents are moving into the same area, so the gap may narrow before we ship.

## When NOT to use this

- You have a few repos and already read and act on Dependabot alerts. The extra filter buys little.
- You need a mature, supported, audited product today. This is pre-alpha and has no releases.
- You want vulnerability discovery in your own code (SAST) or unknown-bug hunting. This is not that.
- Your alert volume is already low. There is no noise to remove.
- You cannot accept an LLM in the loop at all. Triage uses one, on survivors only, as an option you would have to disable.
- You need guaranteed coverage. A filter can be wrong. Every drop is logged so you can audit it, but dropped does not mean safe.

## Is it useful for SMEs

Likely yes, if most of these hold:

- You have many dependencies or many repos.
- Nobody on staff is responsible for security.
- AI agents add packages to your code faster than a person reviews them.
- Your alert backlog is large and mostly ignored.

Likely no for a team with a few repos where Dependabot is already read. These are hypotheses. The test on 5 to 10 real small-company repos in [intent/INTENT.md](../intent/INTENT.md#success-and-kill-criteria) decides.
