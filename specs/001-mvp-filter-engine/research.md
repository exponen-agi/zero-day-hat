# Research: MVP Filter Engine

Decisions for Phase 0. The v0.1 defaults for ecosystems, usage depth and signing are in
[spec.md](spec.md) (FR-013, FR-014, FR-016).

## Decisions

| Topic | Decision | Reason | Alternative |
| :-- | :-- | :-- | :-- |
| Advisory source | OSV as the match source, joined to overlays by ID or alias | Free, public, ecosystem-aware ranges, no copy needed | Fold into an existing scanner if the kill criteria hit |
| Fingerprint input | Lockfiles only in v0.1 | Deterministic, no execution of project code | Manifests (unpinned, ambiguous) |
| Usage depth | Import and symbol reference checks | Cheapest check that can remove noise | Call graph, input tracing (deferred) |
| Version comparison | Per-ecosystem libraries or rules (semver, PEP 440) | Wrong ordering hides real findings | One generic comparator |
| LLM role | Optional triage of survivors only | Constitution VII | LLM per advisory |
| Signing | cosign keyless through GitHub Actions OIDC, behind a verifier interface | No key to store or rotate | A project key |
| Languages | TypeScript engine, Python pipeline | AGENTS.md | Single language |

## To verify before implementation

- OSV rate limits and bulk-download option. Not yet read. Licence terms per source are listed in
  the feed repo's `NOTICE`.
- PyPI lockfile formats to support (T012). Not yet evaluated.
- MCP TypeScript SDK version and transport support. Not yet checked.
- Signature tooling behaviour, whichever option is chosen.
- Existing tools to compare against in the replay (OSV-Scanner guided remediation, Dependabot):
  see the competitive facts in the project docs once written. No numbers are claimed here.

## Verified on 2026-11-14 (T005, partly)

Each line says what was run, not what is assumed.

| Topic | Result | How it was checked |
| :-- | :-- | :-- |
| OSV access | The API. `POST /v1/query` with a package and no version returns every advisory for the package, paged by `next_page_token`. `GET /v1/vulns/{id}` returns one record | Called from the engine's client during the replay run |
| What OSV sees | Ecosystem and package name only. Versions are matched on the machine, which is also what lets a non-match be recorded as a dropped finding with a reason | Unit test on the request body |
| Advisory IDs | The record that carries npm, PyPI and Maven ranges is the GHSA record. The CVE is an alias. The replay dataset therefore stores the GHSA ID | `npm run replay:verify` on 52 cases, 0 mismatches |
| npm version order | The `semver` package | Unit tests, replay run |
| PyPI version order | `@renovatebot/pep440` | Unit tests, replay run |
| npm lockfile parsing | Our own reader for `package-lock.json` v2 and v3, no library. v1 is refused with a message because it cannot tell direct from transitive | Unit tests |
| Range evaluation | The algorithm in the OSV schema's evaluation section, with `0` treated as "before every version" | Unit tests, replay run |
| Schema validation in tests | `ajv` (2020-12 build) with `ajv-formats` | Contract test |

Still open from the list above: the MCP SDK, signature tooling, OSV rate limits, and how the
first scan of a large repository performs (one request per package is unmeasured).
