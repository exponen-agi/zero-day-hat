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
| MCP SDK | `@modelcontextprotocol/server` 2.4.0, the official TypeScript SDK v2, over stdio (`StdioServerTransport`). Input schemas in `zod` 4. Tests use `@modelcontextprotocol/client` 2.4.0 (in-memory pair and stdio) | 2.4.0 is the npm `latest` tag (checked 2026-11-19); it needs Node 20 or newer. API read in the SDK's v2.4.0 README, `docs/servers/tools.md`, `docs/servers/errors.md`, `docs/testing.md` and `docs/migration/upgrade-to-v2.md`, and in its type definitions | v1, the single `@modelcontextprotocol/sdk` package (1.32.2) that v2 splits up |

## To verify before implementation

- OSV rate limits and bulk-download option. Not yet read. Licence terms per source are listed in
  the feed repo's `NOTICE`.
- Signature tooling behaviour. Open: which Sigstore verification library the engine uses (T044).
  The verifier takes the Sigstore call injected, so no library is a dependency yet. The options:
  `sigstore`, which fetches the trust root over the network (about 43 packages), or
  `@sigstore/verify` with a pinned trusted root (about 4 packages, works offline). Either one
  raises the Node minimum to 22.22.2.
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

Still open from the list above: the Sigstore library, OSV rate limits, and how the
first scan of a large repository performs (one request per package is unmeasured).

## Lockfiles supported in v0.1 (T012)

| Ecosystem | File | Notes |
| :-- | :-- | :-- |
| npm | `package-lock.json` v2 and v3 | See the npm row above |
| PyPI | `requirements*.txt` | Exact `==` pins only. Other lines are reported, never silently skipped |
| PyPI | `poetry.lock` | |
| PyPI | `uv.lock` | A minimal line reader, not a TOML parser |
| PyPI | `Pipfile.lock` | |

`yarn.lock`, `pnpm-lock.yaml` and `pdm.lock` are reported as unsupported. The usage-stage
consequence for PyPI (all dependencies treated as transitive) is in the plan's
[Design decisions](plan.md#design-decisions).
