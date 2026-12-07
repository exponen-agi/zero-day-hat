# Feature Specification: MVP Filter Engine (v0.1)

**Feature Branch**: `001-mvp-filter-engine`

**Created**: 2026-11-07

**Status**: Draft

**Input**: User description: "v0.1 per intent/INTENT.md: fingerprint from lockfiles, stage-1 match against OSV joined to feed overlays, MCP tools scan, explain_finding, propose_fix (dry run), feed_status, a CLI with the same commands, a skill that installs a schedule, a signed feed consumed and verified, and a replay benchmark."

Product context lives in [intent/INTENT.md](../../intent/INTENT.md). This spec does not restate it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Scan a repo and see only what matters (Priority: P1)

A developer runs `scan` on a repository. The engine builds a fingerprint from lockfiles, matches
it against OSV advisories, joins feed overlays by advisory ID, and returns findings. Each finding
has a disposition and a reason per stage. Dropped findings are listed with reasons.

**Why this priority**: This is the question the project exists to answer: does the filter remove
alerts without hiding a real one. Nothing else matters if it fails.

**Independent Test**: Run `scan` on a fixture repo and on the replay benchmark. Compare dispositions
to expected values.

**Acceptance Scenarios**:

1. **Given** a lockfile with a package version inside an advisory's affected range, **When** `scan`
   runs, **Then** a finding is returned with `match.status = pass`.
2. **Given** a lockfile with a version outside the affected range, **When** `scan` runs, **Then**
   a finding with disposition `dropped` and a reason is recorded, not omitted.
3. **Given** an overlay with affected symbols and no import of them in the repo, **When** `scan`
   runs, **Then** `usage.status = drop` or `unknown` per the rules in the plan, with a reason.
4. **Given** no network and no LLM, **When** `scan` runs, **Then** it completes using the cached
   feed and OSV data and marks LLM-dependent fields as skipped.
5. **Given** exposure data is missing, **When** `scan` runs, **Then** `exposure.status = unknown`
   and the finding is not dropped for that reason.

---

### User Story 2 - Trust the feed (Priority: P1)

The engine downloads a signed feed release, verifies the signature and file hashes, and refuses
anything that fails. `feed_status` reports version, signature state, age and tier counts.

**Why this priority**: Constitution principle V. An unverified feed must never influence a result.

**Independent Test**: Verify a good bundle, a tampered bundle and an unsigned bundle.

**Acceptance Scenarios**:

1. **Given** a valid signed release, **When** the engine loads it, **Then** `feed_status` shows
   `signature_verified = true`.
2. **Given** a bundle with one altered file, **When** the engine loads it, **Then** it refuses the
   bundle, keeps the previous verified one, and reports the failure.
3. **Given** a feed older than the configured maximum age, **When** `scan` runs, **Then** the result
   carries a staleness warning.

---

### User Story 3 - Explain a finding and propose a fix (Priority: P2)

A developer asks `explain_finding` for a finding ID and gets a structured explanation. `propose_fix`
returns a dry-run diff and test plan and writes nothing.

**Why this priority**: Fix friction is the third problem in INTENT.md, but it depends on findings
existing first.

**Independent Test**: Call `propose_fix` on a dependency-bump fixture and confirm the working tree is
unchanged.

**Acceptance Scenarios**:

1. **Given** a surfaced finding with a fixed version, **When** `propose_fix` runs, **Then** it returns a
   diff, a test plan and `requires_approval = true`, and the working tree is byte-identical.
2. **Given** no fixed version is known, **When** `propose_fix` runs, **Then** it returns mitigations or
   states that no fix is known.

---

### User Story 4 - Run on a schedule via the skill (Priority: P3)

A user installs the skill, which sets up a scheduled job that calls `feed_status` and `scan`.

**Why this priority**: Latency reduction needs the schedule, but it only wraps the tools above.

**Independent Test**: Run the scheduled prompt by hand against a fixture and confirm the report.

**Acceptance Scenarios**:

1. **Given** an unchanged feed version and unchanged lockfiles, **When** the job runs, **Then** it
   reports no change and stops.
2. **Given** the MCP server is unavailable, **When** the job runs, **Then** it reports that and stops.

---

### Edge Cases

- Lockfile missing or malformed: report the file and continue with other ecosystems.
- Package present at several versions: one finding per version and location.
- Advisory has no overlay: run match only, set usage and exposure to `skipped`, disposition `surfaced`.
- Overlay without evidence: refuse to load it and log why.
- OSV data unavailable: use cache and flag its age. With no cache, fail with a clear error.
- Version ranges using ecosystem-specific comparison (semver, PEP 440): use the ecosystem's own rules.
- Repo with no supported ecosystem: return an empty result with a message, not a clean bill of health.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The engine MUST build a fingerprint from lockfiles for npm and PyPI and validate it
  against `schemas/fingerprint.schema.json`.
- **FR-002**: The engine MUST match fingerprint dependencies against OSV advisories using each
  ecosystem's version rules.
- **FR-003**: The engine MUST join overlays by advisory ID or alias and apply usage and exposure
  stages only where an overlay supplies the needed data.
- **FR-004**: Every advisory removed by a stage MUST be emitted as a finding with disposition
  `dropped` and a reason.
- **FR-005**: The engine MUST verify the feed signature and every file hash before use and refuse
  failures.
- **FR-006**: The engine MUST expose `scan`, `explain_finding`, `propose_fix` and `feed_status` over MCP
  as defined in [contracts/mcp-tools.md](contracts/mcp-tools.md), and the same commands in a CLI.
- **FR-007**: `propose_fix` MUST NOT write to the repository or contact a Git host.
- **FR-008**: The engine MUST NOT send source code, file paths or repository names off the machine.
  Outbound traffic is limited to what [constitution principle II](../../.specify/memory/constitution.md)
  allows: the feed download, OSV lookups and LLM calls with structured fields.
- **FR-009**: The engine MUST work with the LLM disabled. When enabled, the LLM MUST see only findings
  that survived deterministic stages, and results MUST be cached by advisory ID and overlay version.
- **FR-010**: Findings MUST validate against `schemas/finding.schema.json`.
- **FR-011**: The repository MUST include a replay benchmark runner that reports surfaced rate on
  replayed cases and drop rate on a real-repo set, from the dataset format in `evals/`.
- **FR-012**: The skill MUST create a recurring job that does not rely on a perpetual subagent.
- **FR-013**: v0.1 supports npm and PyPI only. Maven is the next ecosystem, right after v0.1,
  because the replay benchmark includes Maven cases. Until then the benchmark runner reports
  Maven cases as not evaluated and never counts them as passes.
- **FR-014**: The usage stage in v0.1 does import and symbol-reference checks only. Call graphs
  and input tracing are deferred.
- **FR-015**: Exposure inputs in v0.1 are limited to user-supplied context and fingerprint fields. The
  runtime collector is v0.2.
- **FR-016**: Feed signing uses cosign keyless through GitHub Actions OIDC, so there is no key to
  store or rotate. The verifier interface MUST hide the choice so a project key can replace it.

FR-013, FR-014 and FR-016 are the v0.1 defaults recommended in
[`intent/NEXT.md`](../../intent/NEXT.md) (N-01), recorded on 2026-11-14 under task T004. They
close the open questions for v0.1 only, and the maintainer can overturn any of them here.

### Key Entities

Defined in [data-model.md](data-model.md) and `schemas/`: Fingerprint, Overlay, Bundle manifest,
Finding, Advisory (upstream, read-only).

## Success Criteria *(mandatory)*

Thresholds follow the go and kill criteria in INTENT.md. Numbers are targets to be confirmed after
the first run, not results.

### Measurable Outcomes

- **SC-001**: On the replay benchmark, 100% of cases expected as `surfaced` are surfaced. Any miss
  is a failure under the kill criteria.
- **SC-002**: On 5 to 10 real small-company repos, at least a majority of findings that a person
  labels safe to drop are dropped (target to be fixed before the run; INTENT.md says "most").
- **SC-003**: On the same repos, 0 findings that a person labels relevant are dropped.
- **SC-004**: 100% of dropped findings have a stage and a reason, checked by test.
- **SC-005**: A tampered or unsigned bundle is refused in 100% of test cases.
- **SC-006**: A scan with the LLM disabled returns results with no network call other than feed and
  OSV, checked by a test that blocks other egress.
- **SC-007**: Time from a new feed release to a scheduled job reporting a relevant finding is at most
  one scheduler interval plus scan time (to be measured).

## Assumptions

- Users have Node 22.22.2 or newer and lockfiles committed.
- OSV is the upstream match source for v0.1. Its data may be queried live or from a local cache.
- Overlays are sparse. Most advisories have none, so match-only behaviour must be useful alone.
- The replay benchmark cases in `evals/cve-replay.json` are checked against OSV before use, with
  `npm run replay:verify`.
- Managed edition, runtime collector, apply_fix and the learning loop are out of scope for v0.1.
