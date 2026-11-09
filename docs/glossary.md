# Glossary

| Term | Meaning |
| :-- | :-- |
| Advisory | A published vulnerability record from an upstream source such as OSV, GHSA, NVD or CISA KEV. Advisory facts stay upstream |
| Overlay | A reviewed file in the feed repo, keyed by upstream advisory ID, that adds relevance data: affected symbols, exploit conditions, runtime indicators, fix notes and evidence. See [Knowledge tiers](knowledge-tiers.md) |
| Rule pack | A set of relevance rules shipped in the feed |
| Watchlist | Pre-CVE signals worth watching, such as a vendor note or a public PoC, before an advisory exists |
| Feed | The signed release of overlays, rule packs, watchlist and manifest that the engine downloads |
| Manifest | The file built by CI that lists every file in a feed release with its checksum and tier. Attached to the release, never committed |
| Fingerprint | A local description of a repo and its workloads: dependencies, runtime, exposure and user context. It is never sent off the machine in self-hosted mode. See [Filtering pipeline](filtering-pipeline.md) |
| Finding | The engine's output for one advisory against one subject, with the result of each stage and a disposition |
| Disposition | `surfaced`, `dropped` or `watch` |
| Stage | One step of the filter: match, usage or exposure |
| Survivor | An advisory that passed every deterministic stage and goes to LLM triage |
| Watch tier | Near misses that are kept visible instead of dropped |
| Dropped log | The record of every filtered-out advisory with its reason |
| Tier (hot, warm, cold) | How much of an overlay is kept readily available, by activity. See [Knowledge tiers](knowledge-tiers.md) |
| Engine | The TypeScript core that fingerprints, filters and triages |
| MCP server | The front end that exposes the engine to MCP-capable agents |
| Skill | Markdown installed in the user's agent that sets up a schedule and runs scans |
| Collector | A read-only, outbound-only inventory of what is deployed and loaded |
| Learning loop | An offline process that proposes relevance-rule updates from confirmed and dismissed findings. A person approves each |
| Replay benchmark | A test that replays 20 to 30 past high-profile CVEs to check the filter surfaces them |
| Self-hosted, managed | The two deployment shapes. See [Deployment](deployment.md) |
| harness2-style | Shorthand for the loop design borrowed from the [harness2](https://github.com/cloudbloqavi/harness2) research code: propose edits, probe them on the same task, compose a better result. Here it only ever produces proposals for a person to approve |
