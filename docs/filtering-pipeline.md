# Filtering pipeline

Pre-alpha design. This page owns the definition of the fingerprint and the filter stages. Depth of stages 2 and 3 is not settled.

The idea: spend cheap deterministic checks first, and the LLM last, on few items.

## 1. Fingerprint

A local description of what you run. Produced by the engine and not sent off the machine in self-hosted mode.

| Field | Content |
| :-- | :-- |
| `repo` | Name and ref |
| `ecosystems` | For example npm, PyPI (first ecosystems to be confirmed) |
| `dependencies` | Ecosystem, name, version, direct or transitive, prod or dev scope, source file |
| `runtime` | Containers, processes, packages and hosts observed (from the collector, planned) |
| `exposure` | Whether internet-facing (or unknown), handles, notes |
| `user_context` | Free-text facts the user supplies |

For v0.1 the fingerprint comes from lockfiles. Runtime data arrives with the collector in v0.2.

## 2. Stage 1: match

Does an advisory name a package and version range present in the fingerprint? Advisories come from OSV and are joined to feed overlays by advisory ID. This stage is deterministic and equals what a scanner reports today.

## 3. Stage 2: usage

Is the vulnerable code loaded or called? An overlay lists affected symbols (function, class, module, config, endpoint, binary). The engine checks whether the repo or runtime uses them. When it cannot tell, the status is `unknown`, not `drop`.

## 4. Stage 3: exposure

Could an attacker reach it? Overlays list exploit conditions in plain language and runtime indicators (process, library, port, header, file, env). The engine compares them with the `exposure` and `runtime` parts of the fingerprint. Unknown exposure keeps the finding.

## 5. LLM triage

Only survivors reach the LLM. It receives structured fields, not raw advisory text, and returns an explanation and a proposed fix. Results are cached by advisory ID and overlay version. See [Threat model](threat-model.md) for why raw text is withheld.

## 6. Dispositions and the dropped log

Each finding records a status per stage (`pass`, `drop`, `unknown`, `skipped`) and one disposition:

- `surfaced`: shown to the user.
- `dropped`: filtered out, with the reason recorded. Nothing is hidden silently.
- `watch`: a near miss kept visible, for example exploitable only if a config changes. Reserved: v0.1 does not emit it.

The v0.1 rules that choose a disposition are in [data-model.md](../specs/001-mvp-filter-engine/data-model.md#stage-flow-and-disposition). The finding schema is in `schemas/`. The dropped log is how a person audits the filter and how the replay benchmark measures misses.

## 7. Token-saving levers

1. Deterministic stages 1 to 3 run before any LLM call.
2. Structured fields, not raw advisory text.
3. Cache by advisory ID and overlay version.
4. Overlays carry precomputed affected symbols and conditions, so the LLM does not rediscover them.
5. Warm and cold overlays are fetched only on demand. See [Knowledge tiers](knowledge-tiers.md).
6. The scheduled run polls only the feed version number, which is cheap.

## What would make this fail

If the filter removes little, or misses even a few replayed cases, the stop criteria in [../intent/INTENT.md](../intent/INTENT.md#success-and-kill-criteria) apply.
