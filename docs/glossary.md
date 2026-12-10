# Glossary

Plain meanings of the words used in Zero-Day Hat docs, for developers who have not done security work.

Status words: **Works today** means it runs in this repository now. **Planned (vX.Y)** means it is
not built yet. Milestones are in [`ROADMAP.md`](../ROADMAP.md).

| Term | Plain meaning | Example or where you see it |
| :-- | :-- | :-- |
| Advisory | A public notice that a version range of a package has a security bug. Zero-Day Hat reads advisories from OSV and does not copy them | `GHSA-29mw-wpgm-hmr9` for lodash 4.17.20 |
| Agent skill | A Markdown file you install in your coding agent that teaches it how and when to call Zero-Day Hat | [`skills/zero-day-hat/SKILL.md`](../skills/zero-day-hat/SKILL.md) |
| Bundle | The packed feed: a `tar.gz` of the overlays. CI builds it and attaches it to a release with `manifest.json` and the signature file. Never committed | Assets of feed release `v0.0.1-rc1` |
| CISA KEV | The US CISA "Known Exploited Vulnerabilities" catalog. A list of bugs that attackers are known to use | All 8 overlays in the feed today are KEV entries |
| Collector | **Planned (v0.2).** A read-only program that records what is deployed and loaded at runtime | [`ROADMAP.md`](../ROADMAP.md) |
| Constitution | The project's fixed principles. Specs and code must follow them | [`.specify/memory/constitution.md`](../.specify/memory/constitution.md) |
| CVE | A public ID for one vulnerability. One bug often has both a CVE and a GHSA ID | `CVE-2021-23337` is an alias of `GHSA-35jh-r3h4-6jhm` in OSV |
| Disposition | The final verdict on a finding. `surfaced`: shown to you. `dropped`: filtered out, with a reason. `watch`: reserved in the schema, never produced today | Every finding in `zdh scan --json` |
| Dropped log | The record of every dropped finding with its reason. Today this is the saved scan file in the cache, `scans/<sha256>.json`, which holds the full result including drops | `~/.cache/zero-day-hat/scans/` on Linux |
| Dry run | Showing what a change would be without writing anything | `zdh propose-fix <id>` prints a diff and writes nothing |
| Evidence link | A URL to a source a person can open that backs a claim in an overlay. An overlay without one is rejected | `evidence` field in an overlay |
| Exposure | Stage 3. Asks whether the vulnerable code is reachable from outside, such as the internet. It never drops a finding. It passes only if the fingerprint says the service is internet-facing; the CLI has no way to say so, so today it is usually `unknown` or `skipped` | [Filtering pipeline](filtering-pipeline.md) |
| Feed | Zero-Day Hat's own signed knowledge: overlays and a manifest, published as releases of the [feed repo](https://github.com/exponen-agi/zero-day-hat-feed). Optional: without it, only stage 1 runs | `zdh feed-update`, `zdh feed-status` |
| Finding | One advisory checked against one installed package, with the result of each stage and a disposition | One line of `zdh scan` output |
| Finding ID | A stable ID for a finding: advisory ID, ecosystem, package and version, and lockfile path | `GHSA-29mw-wpgm-hmr9:npm:lodash@4.17.20:package-lock.json` |
| Fingerprint | A local list of what a repository depends on, built only from its lockfiles. Nothing is run. It never leaves your machine; only package names go to OSV | Built by `packages/engine/src/fingerprint/` |
| GHSA | A GitHub Security Advisory ID, like `GHSA-29mw-wpgm-hmr9` | Overlay file names in the feed repo |
| harness2 | An outside research codebase the project studied for a future learning loop. Internal reference only; users can ignore it | [`specs/harness2-spike.md`](../specs/harness2-spike.md) |
| Learning loop | **Planned (v0.5).** An offline process that proposes rule changes from findings people confirmed or dismissed. A person approves each one | [`ROADMAP.md`](../ROADMAP.md) |
| Lockfile | The file your package manager writes with the exact version of every installed package | `package-lock.json`, `poetry.lock`, `uv.lock`, `Pipfile.lock`, pinned `requirements*.txt` |
| Managed | **Planned (v0.4).** A hosted edition where your agent talks to a hosted MCP server | [Deployment](deployment.md) |
| Manifest | `manifest.json` in a feed release. Lists every file with its SHA-256 hash. It is the file that gets signed | Checked by `packages/engine/src/feed/load.ts` |
| Match | Stage 1. Asks whether your installed version is inside the advisory's affected range. If not, the finding is dropped | `4.17.20 is inside the affected range ...` |
| MCP | Model Context Protocol. A standard way for an AI agent to call tools in another program | Claude Code, Cursor and other agents |
| MCP server | The program that exposes Zero-Day Hat to an agent as tools: `scan`, `explain_finding`, `propose_fix`, `feed_status` | `packages/mcp-server/src/server.ts` |
| OSV | [osv.dev](https://osv.dev), a free open database of advisories. The engine sends it the ecosystem and package name, never code or paths | `POST https://api.osv.dev/v1/query`, cached 24 hours |
| Overlay | A small file in the feed, keyed by advisory ID, that adds what OSV lacks: affected function names, exploit status, fix notes and evidence links. Not reviewed by default | `overlays/ghsa-2m8v-572m-ff2v.yml` in the feed repo |
| Pass, drop, unknown, skipped | The result of one stage. `pass`: the finding may matter. `drop`: it cannot matter, with a reason. `unknown`: cannot tell, so it is kept. `skipped`: the stage did not run, usually because there is no overlay | `stages` in a finding |
| Pilot | A planned test on 5 to 10 real small-company repositories, where people label each finding. The tooling exists (`packages/bench/src/pilot.ts`); no pilot has been measured yet | [`evals/pilot/README.md`](../evals/pilot/README.md) |
| Replay benchmark | A dataset of past advisories with a vulnerable and a safe version each. It checks stage 1 only: it does not measure noise reduction | `npm run replay`, `evals/cve-replay.json` |
| Reviewed overlay | An overlay with a non-empty `reviewed_by` and a `reviewed_on` date. Only a reviewed overlay can cause a drop; a drop from an unreviewed one becomes `unknown` | None of the 8 feed overlays is reviewed yet |
| Rollback protection | The engine refuses a feed older than the one it already has, so an attacker cannot serve an old release | `packages/engine/src/feed/load.ts` |
| Rule pack | **Planned.** Reviewed relevance rules shipped in the feed. The folder exists and is empty; the engine does not read it | `rules/` in the feed repo |
| Self-hosted | Running Zero-Day Hat on your own machine or network. This is the only way it runs today | [Deployment](deployment.md) |
| Signer identity | Who is allowed to sign the feed: the feed repo's `release.yml` workflow on a `v*` tag. A signature from anyone else is refused | Override with `ZDH_FEED_IDENTITY` |
| Sigstore, cosign keyless signing | A signing method where CI proves who it is with a short-lived certificate instead of a stored private key. `cosign` is the command-line tool | Feed releases are signed this way |
| Spec Kit | The spec-first workflow this repo uses: write a spec and plan before code | [`specs/`](../specs/) |
| Stage | One step of the filter: match, usage, then exposure | [Filtering pipeline](filtering-pipeline.md) |
| Survivor | A finding that no stage dropped, so it is surfaced. Optional LLM triage exists as library code only and is not called by the CLI or MCP server | `SURFACED` lines in `zdh scan` |
| Tier (hot, warm, cold) | A label in each overlay for how active an advisory is. Today it is a label only: every release ships every overlay | [Knowledge tiers](knowledge-tiers.md) |
| Trust root | The pinned Sigstore public keys and certificates used to check feed signatures offline | `packages/engine/trust/sigstore-trusted-root.json` |
| Usage | Stage 2. Asks whether your code imports the package and names an affected function. It searches source text, with no call graph. It can drop only in narrow npm cases; otherwise it is `pass`, `unknown` or `skipped` | `systeminformation is imported in src/index.js ...` |
| Watchlist | **Planned.** Early warnings before an advisory exists. The folder exists and is empty; the engine does not read it | `watchlist/` in the feed repo |
