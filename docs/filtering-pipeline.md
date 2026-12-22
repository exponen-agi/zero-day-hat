# Filtering pipeline

The exact rules each step uses to keep or drop a finding, as the code applies them today. How the steps fit together is in [Technical design](architecture.md).

The idea: cheap deterministic checks first. A check that cannot decide says `unknown`, and `unknown` never hides a finding.

## 1. Fingerprint

A local list of what the repository depends on, built from lockfiles only ([fingerprint/index.ts](../packages/engine/src/fingerprint/index.ts#L69)). The schema is [fingerprint.schema.json](../schemas/fingerprint.schema.json).

Fields a scan of a path produces today:

| Field | Content |
| :-- | :-- |
| `schema_version`, `generated_at` | `1` and the scan time |
| `repo.name` | The directory name. `repo.ref` is never filled by a scan |
| `ecosystems` | `npm` and/or `PyPI`, for each lockfile kind found, even one that failed to parse |
| `dependencies[]` | `ecosystem`, `name`, `version`, `direct`, `scope` (`prod` or `dev`), `source_file` (lockfile path relative to the repo root) |

How each lockfile fills them:

| Lockfile | `direct` | `scope` |
| :-- | :-- | :-- |
| `package-lock.json` v2 or v3 ([npm.ts](../packages/engine/src/fingerprint/npm.ts#L49)) | True only for a top-level `node_modules/<name>` entry that the root declares | `dev` when the lockfile marks it so |
| `requirements*.txt`, exact `name==version` pins only ([pypi.ts](../packages/engine/src/fingerprint/pypi.ts#L45)) | Always false: no Python lockfile says what the project declared ([pypi.ts:20](../packages/engine/src/fingerprint/pypi.ts#L20)) | `prod` |
| `poetry.lock`, `uv.lock` (read line by line, not a full TOML parser) | Always false | `dev` from poetry `category` or `groups` |
| `Pipfile.lock` | Always false | `dev` for the `develop` section |

Also produced, outside the fingerprint: for each npm copy, whether another installed package requires it. It is used by stage 2 only. A lockfile v1, a non-pinned requirement, an unsupported lockfile or a manifest without a lockfile becomes a warning, never a silent gap.

The schema also has `runtime`, `exposure` and `user_context`. A scan never fills them. A caller can pass a whole fingerprint, with `exposure` and `user_context`, to the MCP `scan` tool instead of a path. Then stage 2 has no repository to read. `runtime` is for the collector, planned for v0.2.

## 2. Stage 1: match

Is the installed version affected? Advisories come from OSV, one query per package name. Rules, in order ([match.ts](../packages/engine/src/stages/match.ts#L37)):

| Condition | Result |
| :-- | :-- |
| The advisory lists no entry for this ecosystem and normalised name | `drop` |
| The advisory is withdrawn upstream | `drop`, with the withdrawal date |
| The version equals a listed affected version (compared by ecosystem rules, so PEP 440 `1.0` equals `1.0.0`) | `pass` |
| The version is inside a range, evaluated as the [OSV schema](https://ossf.github.io/osv-schema/#evaluation) says (`introduced`, `fixed`, `last_affected`) | `pass` |
| A version could not be ordered (npm semver, loose; PyPI PEP 440) | `unknown` |
| Outside every range and not in the list | `drop`, naming the ranges |

A listed affected version that is not a valid version in its ecosystem (OSV lists often mix in git tags,
such as `v0.1.1d` in markdown-it-py's PYSEC records) does not make the result `unknown` by itself. It is
ignored when every range could be compared and one of them puts the installed version outside it, and the
drop reason names the ignored strings. Otherwise the result is `unknown` ([match.ts](../packages/engine/src/stages/match.ts#L73)).

`GIT` ranges are ignored: commit hashes say nothing about a package version. Ecosystems other than npm and PyPI are not matched at all and appear in a warning.

## 3. Overlay join and the feed gate

An overlay is joined only when all of these hold ([scan.ts:66](../packages/engine/src/scan.ts#L66), [overlay.ts](../packages/engine/src/overlay.ts#L22)):

- The feed's signature verified and the engine meets its `min_engine_version`. Otherwise no overlay is used, and usage and exposure are `skipped` for every finding.
- The overlay file parsed as YAML and validated against [overlay.schema.json](../schemas/overlay.schema.json).
- It has at least one evidence entry with a URL.
- No other overlay has the same primary ID. If two do, neither loads.
- Match did not drop the advisory.
- Exactly one overlay claims the advisory, through its ID or aliases, in either direction, ignoring case. If two claim it, neither is used.

Refused overlays are listed in the scan warnings.

## 4. Stage 2: usage

Does the repository's own code import the affected package and name the affected symbol? A text search with regular expressions. No call graph, nothing executed ([usage.ts](../packages/engine/src/stages/usage.ts#L114)).

Symbol kinds come from the overlay: `function`, `class`, `module`, `config`, `endpoint`, `binary`. The check can look for the first three only. For `function` and `class` it looks for the last identifier of the symbol, so `si.inetLatency` is searched as `inetLatency`.

Files read: every file under 1 MiB in the repository, skipping `node_modules`, `.git`, `__pycache__` and folders that hold `pyvenv.cfg`. Source files are `.js`, `.cjs`, `.mjs`, `.ts`, `.cts`, `.mts`, `.jsx`, `.tsx`, `.vue`, `.svelte` for npm, and `.py`, `.pyw` for PyPI.

```text
overlay joined?
 no ──────────────────────────────────────────────────────────────► skipped
 yes: does it list symbols for this package?
       no ────────────────────────────────────────────────────────► skipped
       yes: npm or PyPI, and a repository path given?
             no ──────────────────────────────────────────────────► unknown
             yes: for each source file, in path order
                   imports an affected module ────────────────────► pass (file:line)
                   imports the package and names a symbol there ──► pass (file:line)
             no file passed. Then, first match wins:
                   package imported, symbol not named ────────────► unknown
                   a symbol is config, endpoint or binary ────────► unknown
                   dependency not direct (every PyPI package) ────► unknown
                   another installed package requires it ─────────► unknown
                   PyPI and a symbol is not a module path ────────► unknown
                   a file or folder could not be read, a symlink,
                     or a source file over 1 MiB ─────────────────► unknown
                   a module is loaded by a computed name ─────────► unknown
                   a symbol name appears without the import ──────► unknown
                   a non-lockfile file names the package
                     (package.json scripts, config, shell) ───────► unknown
                   no source file of this language at all ────────► unknown
                   otherwise ─────────────────────────────────────► drop
```

In practice a usage `drop` can happen only for a **direct npm dependency** that no other installed package requires, that nothing in the repository imports or names, with `function`, `class` or `module` symbols. A fingerprint passed over MCP carries no "required by others" data, so it never drops either.

## 5. Stage 3: exposure

Could an attacker reach it? In v0.1 this stage never drops ([exposure.ts](../packages/engine/src/stages/exposure.ts#L8)):

| Condition | Result |
| :-- | :-- |
| No overlay, or the overlay has no `exploit_conditions` and no `runtime_indicators` | `skipped` |
| `exposure.internet_facing` is `true` | `pass` |
| `exposure.internet_facing` is `false` | `unknown`: free-text exploit conditions cannot be checked mechanically |
| Not set | `unknown` |

`user_context` notes are counted in the reason, not read. Only a fingerprint passed to the MCP `scan` tool can set `internet_facing`. The CLI has no input for it, so from the CLI this stage is `unknown` or `skipped`.

## 6. Review gate

An overlay counts as reviewed only when `provenance.reviewed_by` names someone and `provenance.reviewed_on` has a date ([disposition.ts:19](../packages/engine/src/disposition.ts#L19)). A `drop` from usage or exposure under an unreviewed overlay is recorded as `unknown`, and the original reason is kept in the text ([disposition.ts:27](../packages/engine/src/disposition.ts#L27)). An unreviewed overlay can still make a stage `pass`.

All 12 overlays in the feed today are drafted by an LLM and reviewed by a maintainer, so their usage drops are honoured. Stage 3 never drops.

## 7. Disposition

Each finding records `pass`, `drop`, `unknown` or `skipped` with a reason for match, usage and exposure. A stage without a reason is refused. Then, first rule wins ([disposition.ts:44](../packages/engine/src/disposition.ts#L44)):

1. Match is `drop`: **dropped**.
2. Usage or exposure is `drop` and an overlay was joined: **dropped**. After the review gate this needs a reviewed overlay.
3. Otherwise: **surfaced**. The reason says "surfaced because unknown never drops" when any stage was unknown.

`watch` is in the schema but reserved. The code is switched off ([disposition.ts:39](../packages/engine/src/disposition.ts#L39)) because an overlay's `exploit_status` ages with the feed. No finding gets `watch` today.

The full rule set is in [data-model.md](../specs/001-mvp-filter-engine/data-model.md#stage-flow-and-disposition). The finding schema is [finding.schema.json](../schemas/finding.schema.json).

One vulnerability can reach the scan twice, because OSV lists many Python vulnerabilities under a GHSA ID and a PYSEC ID that alias each other. Findings on the same installed copy with the same disposition, whose IDs and aliases overlap, are reported once ([findings.ts](../packages/engine/src/findings.ts)). The kept one is the one whose overlay was used, then the GHSA ID, then the smallest ID. It lists the other IDs as aliases, and a warning names each merge. Two records that disagree on the disposition are both kept.

## 8. The dropped log

There is no separate log file. Every scan saves its full result, dropped findings included with stage and reason, to `scans/<sha256 of the repo path>.json` in the cache ([store.ts](../packages/engine/src/store.ts#L32)). `zdh scan --json` and the MCP `scan` tool return dropped findings by default, and `explain` works on them. The cache location is in [Technical design](architecture.md#what-is-written-to-disk).

## 9. LLM triage

**Partial: library only, not called by the CLI or MCP server.** [llm/triage.ts](../packages/engine/src/llm/triage.ts#L17) runs only when a caller enables it and passes a provider. The only provider in the repository is a fake one for tests ([llm/fake.ts](../packages/engine/src/llm/fake.ts)). When used:

- It sees surfaced findings only, as structured fields: advisory ID, ecosystem, package, version, severity, stage statuses, exploit status, whether a fix exists, overlay date. No file path, no reason text, no advisory text, no source ([llm/types.ts](../packages/engine/src/llm/types.ts#L24)).
- It returns a priority hint and a short explanation. It never changes a finding or a disposition.
- Results are cached by the input fields, which include advisory ID and overlay date, plus the prompt version.

See [Threat model](threat-model.md#prompt-injection-via-advisory-text) for why raw advisory text is withheld.

## Planned, not built

- Fetching warm and cold overlays on demand. Today a release holds every overlay, and the tier is only a label. See [Knowledge tiers](knowledge-tiers.md).
- A scheduled run that checks only the feed version. Today the [agent skill](../skills/zero-day-hat/SKILL.md) calls `feed_status`, and a new feed arrives only when someone runs `zdh feed-update`.
- Runtime facts from the collector (v0.2) for stages 2 and 3.
- Rule packs and the watchlist. The engine does not read them.

## What would make this fail

If the filter removes little on real repositories, or misses even a few replayed cases, the stop criteria in [../intent/INTENT.md](../intent/INTENT.md#success-and-kill-criteria) apply.
