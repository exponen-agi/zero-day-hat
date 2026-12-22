# Evaluate Zero-Day Hat for your team

For engineering managers, CTOs, technical product managers and other decision makers who must decide
whether to run an experiment or pilot of Zero-Day Hat on their own repositories. It is the product view.
Engineering detail lives in the linked documents.

Reading time: about 10 minutes.

## In one minute

- **The problem.** Free scanners flag every installed package version that has a known advisory, whether
  or not your code uses the vulnerable part. Alerts pile up and get ignored. New disclosures go unnoticed
  because nobody on a small team watches the feeds. Even a real alert still needs someone to work out the
  fix. The problem is stated in [INTENT.md](../intent/INTENT.md#the-problem).
- **What Zero-Day Hat does.** It reads your lockfiles, matches them against public advisories, then checks
  whether your code imports or calls the vulnerable part. It explains each finding and drafts a fix as a dry
  run. Every finding it sets aside is logged with a reason.
- **Where it runs.** On a developer machine or in CI, from a clone of the repository. Your source code never
  leaves the machine.
- **It sits beside your scanner.** It does not replace Dependabot, Trivy or similar tools.
- **Honest status.** Pre-alpha. It runs from source and is not packaged. It has **not yet been measured on
  real repositories**. A pilot like the one below is exactly the test the project is waiting for.

## What you get today, and what you do not

A business-level summary. The owner of the detail is [What works today](../README.md#what-works-today).

| Capability | Status | What it means for you |
| :-- | :-- | :-- |
| Read npm and Python lockfiles | Works today | `package-lock.json` and common Python lockfiles. yarn and pnpm are not supported |
| Match installed versions against public advisories (OSV) | Works today | The same detection input as other open-source scanners |
| Verify the signed knowledge feed | Works today | A tampered or older feed is refused |
| Explain a finding, propose a fix as a dry run | Works today | Diffs for direct npm dependencies, otherwise a test plan and mitigations |
| Use from an AI agent over MCP | Works today | Four read-only tools for any MCP client |
| Check whether your code uses the vulnerable part | Partial | Import and name search only. It can drop a finding only in narrow cases (see below) |
| Check whether the system is exposed | Partial | Can confirm a finding, never drops one |
| LLM triage | Partial | Library code only. No LLM is called |
| Noise reduction on real repositories | Not measured yet | This is what a pilot would measure |
| Fix pull request after approval, runtime inventory, hosted edition, learning loop | Planned | Milestones are in [ROADMAP.md](../ROADMAP.md) |

**What this means for a pilot today.** All 12 overlays in the feed are reviewed, and only a reviewed
overlay may drop a finding. The usage step drops a finding only for a direct npm dependency that nothing
else requires and nothing in your code imports, and only when the overlay names functions, classes or
modules. In the current feed that is 2 overlays (systeminformation and mongo-express), and Python packages
never drop at this step. So most findings a pilot would see set aside today are still those dropped at
version matching: the advisory exists for the package, but your installed version is outside the affected
range. Other scanners do not report those either, so they are not a gain over your current tool. Whether to
count them is an open question in [NEXT.md](../intent/NEXT.md) (N-07). A pilot now can show the usage
evidence ("imported in this file, called at this line") and the few usage drops, but not yet a measured
lower alert count.

## How the two repositories fit

- `zero-day-hat` is the engine: command line, MCP server, agent skill. You run it.
- `zero-day-hat-feed` is the knowledge: small signed files that say which function in a package is
  vulnerable, when it is exploitable and how to fix it. You download its signed release. You do not run it.
- The feed adds to public advisories by ID. It is not a copy of them.

Detail: [How the two repositories work together](../README.md#how-the-two-repositories-work-together).

## Is it a fit for you?

| Likely a good fit | Likely a poor fit |
| :-- | :-- |
| Many dependencies or many repositories | A few repositories, and you already read and act on Dependabot alerts |
| A large alert backlog that is mostly ignored | Alert volume is already low |
| Nobody on staff owns security | You need a mature, supported, audited product today |
| AI agents add packages faster than people review them | You want to find bugs in your own code (SAST) or unknown bugs |
| npm or Python projects | Your lockfiles are yarn, pnpm or other ecosystems |
| Your team already uses an MCP-capable agent, or can run a CLI in CI | You cannot send package names to any third party, and cannot work offline from a cache |

The reasoning, and a comparison with Dependabot, Snyk, Endor Labs and others, is in
[Why Zero-Day Hat](why-zero-day-hat.md#when-not-to-use-this) and its [comparison](why-zero-day-hat.md#comparison).

## Risk, data and security questions your security team will ask

| Question | Short answer | Owner of the detail |
| :-- | :-- | :-- |
| What leaves our network? | Ecosystem and package name to `api.osv.dev`, including private package names. Never versions, file paths, source or repository names. The feed is a download. `zdh scan --offline` sends nothing | [What leaves your machine](../README.md#what-leaves-your-machine) |
| What does our AI agent see? | When used over MCP, tool results (package names, versions, advisory IDs, file paths and line numbers) go to your agent and its model. That is your agent's data path | [What leaves your machine](../README.md#what-leaves-your-machine) |
| Does it change our code? | No. No code path writes to a scanned repository or touches git. Fixes are dry-run diffs. Pull requests after approval are planned for v0.3 | [Approval-gate bypass](threat-model.md#approval-gate-bypass) |
| Does it run our code? | No. It reads lockfiles. When an overlay applies, it searches source files as text and stores no content | [What the engine does with your code](architecture.md#what-the-engine-does-with-your-code) |
| Does it use an LLM? | Not today. The engine makes no LLM calls, has no telemetry and needs no account | [What leaves your machine](../README.md#what-leaves-your-machine) |
| Can the knowledge feed be poisoned? | The feed is used only after its signature and every file hash verify. Unreviewed overlays cannot hide a finding. Every drop is logged | [Feed poisoning](threat-model.md#feed-poisoning) |
| What do we still have to trust? | OSV data, overlay reviewers, Sigstore and GitHub, and the Node supply chain | [What you still have to trust](threat-model.md#what-you-still-have-to-trust) |
| How mature is it, and who supports it? | Pre-alpha, no stable release. Support is best-effort and community-based, with no commercial support and no response-time commitment. The engine is MIT licensed | [SUPPORT.md](../SUPPORT.md), [LICENSE](../LICENSE) |

## Effort and cost

- **Licence and accounts.** The engine is open source under MIT. There is no account and no telemetry. The
  licence for the feed's data is still an open decision (N-06 in [NEXT.md](../intent/NEXT.md)).
- **Where it runs.** From a clone, on a developer machine or in CI. It needs Node.js 22.22.2 or newer and git.
  Nothing to buy or host. See [Before you start](getting-started.md#1-before-you-start).
- **Access.** Both repositories are public. Every feed release so far is a pre-release, so you name the
  release when you download it. See [Add the signed feed](getting-started.md#6-add-the-signed-feed).
- **People time is the main cost.** The getting-started guide takes about 15 minutes. A pilot adds the time
  to label findings, two people per finding. The CI example is a sketch that has not been run on GitHub
  Actions. See [Run it in CI](getting-started.md#8-run-it-in-ci).

## A suggested pilot

This is a suggestion, not a process the project prescribes. Adapt it.

**Scope.** Pick repositories with their owners' permission. [INTENT.md](../intent/INTENT.md#success-and-kill-criteria)
names 5 to 10 real small-company repositories as the test that decides the project's future. Choose npm or
Python projects with a `package-lock.json` or a supported Python lockfile.

**Roles.**

| Role | Does what |
| :-- | :-- |
| Sponsor | Approves the pilot, owns the go or stop decision for your team |
| One engineer | Installs, runs scans, records results |
| Repository owners | Label findings. Two different people label each one |

**Steps** (time boxes are suggestions):

1. **Install and scan (day 1).** Follow [Getting started](getting-started.md), import the signed feed, and scan
   each repository. Save the scan with `--json`, as described in
   [Recording labels](../evals/pilot/README.md#recording-labels).
2. **Record a baseline (week 1).** Run your current scanner (Dependabot, Trivy, Grype or OSV-Scanner) on the
   same commit and keep the alert counts with tool versions. This is N-08 in [NEXT.md](../intent/NEXT.md).
3. **Label findings (weeks 1 to 2).** For each finding, two people mark it `relevant`, `safe_to_drop` or
   `unsure`, with a short reason. Write down your rule for "safe to drop" first. Then run the pilot runner
   in [evals/pilot/README.md](../evals/pilot/README.md#running). It reports the drop rate per repository,
   lists disagreements as `unsure`, and exits with code 1 if any finding labelled relevant was dropped.
4. **Try it from an agent (week 2).** Connect the MCP server to your team's agent and ask it to scan and
   explain findings. See [Use it from your AI agent](getting-started.md#7-use-it-from-your-ai-agent-mcp).
5. **Review fixes (week 2).** Run `propose-fix` on the findings labelled relevant and judge whether the dry-run
   diff and test plan would save time.

**What to measure.**

- Alerts removed that your people confirm were safe to drop, compared with the baseline.
- Any finding labelled relevant that was dropped. One is a serious result.
- Time to triage a finding with the explanation, compared with your current process.

The project's own go and stop criteria are in
[INTENT.md](../intent/INTENT.md#success-and-kill-criteria). Measure against them, not against a number in this
page.

**What to send back.** Open an issue on the repository, as listed in [SUPPORT.md](../SUPPORT.md): the
baseline counts, the runner report, disagreements, and anything that was wrong or unclear. Report a
vulnerability in Zero-Day Hat privately, as described in [SECURITY.md](../SECURITY.md). Do not put private
package names or code in a public issue.

## Decision checklist

Answer yes or no.

1. Do your repositories use npm `package-lock.json` or a supported Python lockfile?
2. Is your current alert volume high enough that removing some would matter?
3. Is sending package names (not code) to `api.osv.dev` acceptable, or can you run offline from a cache?
4. Is a pre-alpha tool with best-effort community support acceptable for an experiment?
5. Can you give one engineer a few days, and repository owners time to label findings?
6. Will repository owners give permission to scan their repositories?
7. Do you accept that today's pilot mostly measures version matching, because no overlay is reviewed yet?
8. Is there a sponsor who will act on the result, whether it is go or stop?

Mostly yes: run the pilot. Mostly no: wait for a later milestone in [ROADMAP.md](../ROADMAP.md).

## Next steps

- [Quickstart](quickstart.md): the shortest path to a first scan.
- [Getting started](getting-started.md): the full guide, including the feed, MCP and CI.
- [Technical design](architecture.md): components, data flow and trust boundaries.
- [Threat model](threat-model.md): what can go wrong and what is in place.
- [Deployment](deployment.md): where each part runs.
- [Roadmap](../ROADMAP.md): milestones and status.
