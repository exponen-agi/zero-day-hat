# Implementation Plan: MVP Filter Engine (v0.1)

**Branch**: `001-mvp-filter-engine` | **Date**: 2026-11-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-mvp-filter-engine/spec.md`

## Summary

A local TypeScript engine builds a fingerprint from lockfiles, matches it against OSV, joins signed
feed overlays by advisory ID, and returns findings with a reason per stage and for every drop. It is
exposed as an MCP server and CLI. A Python feed pipeline and a CI signing step produce the feed. A
replay benchmark measures whether the filter hides real cases. The LLM is optional and last.

## Technical Context

**Language/Version**: TypeScript on Node 22.22.2+ (engine, MCP server, CLI). Python 3.13 with `uv` (feed pipeline, later in v0.1 scope only for the schema validator). The bundle builder already exists in the feed repo (`scripts/build_bundle.py`).

**Primary Dependencies**: `@modelcontextprotocol/server` 2.4.0 with `zod` 4 for the MCP server over stdio (see [research.md](research.md)), `semver` and `@renovatebot/pep440` for version order, `yaml` to read overlays (they ship as YAML; parsed with the YAML 1.2 core schema so dates stay strings), and `ajv` with `ajv-formats` at runtime to validate overlays at load and in tests. `@sigstore/verify` 4.1.4 (with `@sigstore/bundle` and `@sigstore/protobuf-specs`, pinned exactly) checks feed signatures offline against a pinned trusted root (T044, decided by the maintainer). The tests use `@sigstore/mock` as a dev dependency.

**Storage**: Files only. Verified feed bundle cache and OSV cache under a user cache directory.

**Testing**: The Node test runner (`node --test`) on TypeScript sources, with `tsc --noEmit` for type checks. Contract tests validate output against `schemas/`. Replay benchmark from `evals/`.

**Target Platform**: Developer machines and CI on Linux, macOS and Windows.

**Project Type**: Library plus CLI plus MCP server (monorepo under `packages/`).

**Performance Goals**: To be set after the first benchmark. No numbers are claimed now.

**Constraints**: No source code egress. Works offline from cache. Works with the LLM disabled.

**Scale/Scope**: One repo per scan, npm and PyPI lockfiles, hundreds to low thousands of dependencies.

## Constitution Check

Against [.specify/memory/constitution.md](../../.specify/memory/constitution.md) v1.0.0.

| Principle | Status | Note |
| :-- | :-- | :-- |
| I Relevance over coverage | Pass | Overlays only, no advisory copies |
| II Local first | Pass | Egress limited to what principle II lists (feed, OSV package names, structured LLM calls). Test T010 blocks others |
| III Person approves every fix | Pass | `propose_fix` is read-only. `apply_fix` deferred to v0.3 |
| IV Never silently hide | Pass | Dropped findings are first-class records |
| V Signed knowledge | Pass | Verifier gates every load. cosign keyless (FR-016) |
| VI Passive before active | Pass | No active probing in scope |
| VII Tokens last | Pass | LLM optional, survivors only, cached |
| VIII Verification | Pass | Contract tests, replay benchmark, gates in CI |

Re-check after design: no violations. Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-mvp-filter-engine/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/mcp-tools.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/
├── engine/        # fingerprint, match, usage, exposure, findings, verifier
│   ├── src/
│   └── tests/     # unit, contract (schema), replay
├── mcp-server/    # tool registration over engine
├── cli/           # same commands as MCP tools
└── bench/         # replay runner over evals/
pipeline/          # Python: schema validation (minimal in v0.1)
schemas/  evals/  skills/zero-day-hat/
```

**Structure Decision**: One TypeScript workspace with four packages so the engine is reused by the
MCP server, CLI and benchmark without duplication.

## Toolchain (N-09, decided 2026-11-14)

Node runs the TypeScript sources directly: Node 22.18 and newer strip types without a flag, so
there is no build step, no bundler and no extra test framework. `npm test` is `node --test`, and
`npm run typecheck` is `tsc --noEmit`. Sources use only syntax that can be erased
(`erasableSyntaxOnly`), and imports name the `.ts` file. Bun was the alternative. It was not
chosen because the code must stay Node-compatible anyway and Node alone covers build and test.
The cost: the minimum is Node 22.22.2, not 22.0. Type stripping needs 22.18, and the Sigstore verification libraries (T044) need 22.22.2. A compile step to JavaScript is added when the
packages are first published.

## Design decisions

- Stage 1 asks OSV for every advisory of a package, by name only, and matches versions locally.
  A version outside the affected range becomes a dropped finding with the reason, as FR-004
  requires, and the cache does not depend on the installed version.

- Stage rules: unknown never drops (see [data-model.md](data-model.md)).
- Usage stage rules (FR-014, spec US1 scenario 3):
  - Import and symbol-reference checks over the repo's own files only. Nothing is executed and
    nothing is sent off the machine.
  - Transitive dependencies are always `unknown`. PyPI dependencies are treated as transitive
    (`direct: false`) because no supported Python lockfile states what the project declared.
  - `drop` only when all of these hold: the dependency is direct, no other installed package
    requires it, the overlay is reviewed, the whole repo was read, and no import of the package
    is found.
  - Symbol kinds `config`, `endpoint` and `binary` cannot be checked and give `unknown` or
    `skipped`.
  - Reasons may name file paths, never source lines.
- Exposure stage in v0.1 never drops (FR-015): `pass` when user context says the system is
  internet-facing, `skipped` without overlay data, otherwise `unknown`.
- `bundle_sha256` is the SHA-256 of the released `tar.gz` bytes, as the feed repo's
  `scripts/build_bundle.py` writes it and the engine verifies it.
- What is signed: the feed release signs `manifest.json`. The engine verifies the manifest's
  signature, then the bundle hash, then every file hash. Signatures are Sigstore bundles
  (`manifest.json.sigstore.json`) produced by cosign keyless (FR-016). The engine accepts only
  the identity `^https://github\.com/exponen-agi/zero-day-hat-feed/\.github/workflows/release\.yml@refs/tags/v.*$`
  with the issuer `https://token.actions.githubusercontent.com`.
- Verifier interface: `verify(bundle, signature) -> {ok, signer, reason}`. The first
  implementation is cosign keyless (FR-016), using `@sigstore/verify` with the Sigstore
  public-good trusted root committed in `packages/engine/trust/` (provenance and refresh steps in
  its README). It works offline. A project key stays possible behind the interface.
- Verification policy: the certificate chains to the trusted root, the transparency log entry is
  valid, the signature is over exactly the manifest bytes (a bundle that signs a DSSE envelope is
  refused), the certificate identity matches an anchored regular expression and the issuer
  matches exactly. Both are configurable with `ZDH_FEED_IDENTITY` and `ZDH_FEED_ISSUER`, and the
  trust root with `ZDH_FEED_TRUSTED_ROOT`. A bad setting means no feed is verified.
- **Confirmed on 2026-12-10**: the feed repo's first signed release, `v0.0.1-rc1` (workflow run
  48481417273), verifies under the default identity and issuer. Its certificate identity is
  `https://github.com/exponen-agi/zero-day-hat-feed/.github/workflows/release.yml@refs/tags/v0.0.1-rc1`
  and the issuer is `https://token.actions.githubusercontent.com`. The bundle is a Sigstore bundle
  v0.3 with a `messageSignature`. The identity stays configurable. The failure cases are still
  tested with a fake Sigstore (`@sigstore/mock`), because a real release cannot be made to fail
  in controlled ways.
- The stored feed keeps its signature and is verified again on every load, so nothing recorded
  at storing time is trusted.
- Cache key for LLM results: `advisory_id + overlay_updated + prompt_version`.

## Complexity Tracking

None.
