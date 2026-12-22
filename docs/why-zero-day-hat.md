# Why Zero-Day Hat

Why this project exists, how it compares with existing tools, and when you should not use it.

## The short version

- Free scanners already find known vulnerable packages. They also report many that cannot affect your code.
- Zero-Day Hat filters those reports down, logs every drop with a reason, and lets your agent explain a finding and draft a fix.
- It is early: it runs from source, is not packaged, and has not yet been measured on real repositories.

**Status.** The engine, CLI and MCP server run from a source checkout. Nothing is published to
npm. The feed has three signed pre-releases; the newest, `v0.0.1-rc3`, has 12 reviewed overlays. What works and what is planned is in
[`ROADMAP.md`](../ROADMAP.md). Competitor facts below are from vendor and community pages as
of 2026-11 and will age. Check the linked sources.

## The problem

Finding known vulnerabilities is free and good. The gaps that remain for small and mid-size
teams are listed in [intent/INTENT.md](../intent/INTENT.md#the-problem): noise, slow reaction
and the work of fixing.

## What we add

1. **Relevance.** Drop advisories that cannot affect this system, using a local fingerprint
   of your lockfiles. **Works today** for version matching; the usage check is **Partial**; a
   runtime inventory is **Planned (v0.2)**. See [Filtering pipeline](filtering-pipeline.md).
2. **Speed.** An agent skill sets up a scheduled scan with a scheduler you choose (cron, a CI
   schedule or your agent's own), so a new disclosure reaches your agent without someone
   reading advisories. **Partial**: the skill exists; you provide the scheduler. See
   [`skills/zero-day-hat/SKILL.md`](../skills/zero-day-hat/SKILL.md).
3. **Approved fixes.** Turn a relevant finding into a dry-run diff (**Works today** for a
   direct npm dependency), and after your approval a pull request (**Planned (v0.3)**).

This is unproven. It holds only if the filter removes noise without hiding real issues. The
replay benchmark checks only version matching, so it cannot show that. A pilot on real
repositories must. The go and stop criteria are in
[intent/INTENT.md](../intent/INTENT.md#success-and-kill-criteria).

## Comparison

| Tool | What it does well today | How Zero-Day Hat differs |
| :-- | :-- | :-- |
| Dependabot (GitHub) | Alerts and update PRs. Dependabot alerts, CodeQL and Copilot Autofix are free on public repos. On private repos, Code Security is $30 and Secret Protection $19 per active committer per month on Team and Enterprise plans ([GitHub plans](https://github.com/security/plans)) | Adds a relevance filter and a fix flow driven from your agent. Does not replace it |
| Trivy, Grype, OSV-Scanner | Free, open source scanners. They report every matching CVE with no reachability check. OSV-Scanner offers guided remediation for npm and Maven ([overview](https://appsecsanta.com/sca-tools/open-source-sca-tools)) | Same detection input (OSV), plus filtering on top. We expect to run beside them |
| Snyk | Free plan with monthly test caps (open source 400, code 100, IaC 300, container 100). Team plan about $25 per contributing developer per month with 5 to 10 seats ([plans](https://snyk.io/plans/), [usage limits](https://docs.snyk.io/platform-administration/snyk-hierarchy/usage-settings)). Reachability is a commercial Snyk Open Source feature | Open source and local first. Less mature, and unproven |
| Endor Labs | Reachability-based analysis, and one MCP server for Cursor, Claude Code, Codex, VS Code, Copilot and Gemini CLI ([Endor Labs](https://www.endorlabs.com/solutions/ai-code-security)) | Closest in approach. Commercial and broader. Ours is open and narrower |
| GitHub Advanced Security | GitHub's paid Code Security and Secret Protection products for private repos (pricing in the Dependabot row) | Works across Git hosts and agents, and keeps analysis local |
| Google Big Sleep and CodeMender | Research and early agents that find and patch vulnerabilities, offered as CodeMender on Google Cloud ([announcement](https://deepmind.google/blog/introducing-codemender-an-ai-agent-for-code-security/)) | They look for unknown bugs. We do not. We shrink the time from public disclosure to a verified fix |
| Free MCP vulnerability-lookup servers | Wrap NVD, CISA KEV and OSV lookups ([list](https://mcpservers.org/topics/security-mcp)) | A lookup answers "is this CVE real". We aim to answer "does it matter here" |

Reachability analysis is also sold by Contrast ([overview](https://appsecsanta.com/sca-tools/open-source-sca-tools)). Established vendors are moving into the same area, so the gap may close.

## When NOT to use this

- You have a few repos and already read and act on Dependabot alerts. The extra filter adds little.
- You need a mature, supported, audited product today. This runs from source, is not
  packaged, and has no stable release.
- You want to find bugs in your own code (SAST) or hunt unknown bugs. This is not that.
- Your alert volume is already low. There is no noise to remove.
- You cannot send package names to a third party. `zdh scan` asks OSV about each package
  name unless you pass `--offline`, and the MCP server has no offline option.
- You need guaranteed coverage. A filter can be wrong. Every drop is logged so you can
  check it, but dropped does not mean safe.

No LLM is called today. LLM triage exists only as library code, is off by default, and never
changes a verdict.

## Is it useful for small companies

Likely yes, if most of these hold:

- You have many dependencies or many repos.
- Nobody on staff owns security.
- AI agents add packages to your code faster than a person reviews them.
- Your alert backlog is large and mostly ignored.

Likely no for a team with a few repos that already reads Dependabot alerts. These are
guesses. The test on 5 to 10 real small-company repos in
[intent/INTENT.md](../intent/INTENT.md#success-and-kill-criteria) decides.
