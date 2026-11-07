# Research: MVP Filter Engine

Decisions for Phase 0. Open items are in [spec.md](spec.md) as [NEEDS CLARIFICATION].

## Decisions

| Topic | Decision | Reason | Alternative |
| :-- | :-- | :-- | :-- |
| Advisory source | OSV as the match source, joined to overlays by ID or alias | Free, public, ecosystem-aware ranges, no copy needed | Fold into an existing scanner if the kill criteria hit |
| Fingerprint input | Lockfiles only in v0.1 | Deterministic, no execution of project code | Manifests (unpinned, ambiguous) |
| Usage depth | Import and symbol reference checks | Cheapest check that can remove noise | Call graph, input tracing (later, [NEEDS CLARIFICATION]) |
| Version comparison | Per-ecosystem libraries or rules (semver, PEP 440) | Wrong ordering hides real findings | One generic comparator |
| LLM role | Optional triage of survivors only | Constitution VII | LLM per advisory |
| Signing | Verifier behind an interface | Choice open | Pick one now ([NEEDS CLARIFICATION]) |
| Languages | TypeScript engine, Python pipeline | AGENTS.md | Single language |

## To verify before implementation

- OSV query method (API versus local data dump) and its rate limits and licence terms. Not yet read.
- Library choices for lockfile parsing and version ranges. Not yet evaluated.
- MCP TypeScript SDK version and transport support. Not yet checked.
- Signature tooling behaviour, whichever option is chosen.
- Existing tools to compare against in the replay (OSV-Scanner guided remediation, Dependabot):
  see the competitive facts in the project docs once written. No numbers are claimed here.
