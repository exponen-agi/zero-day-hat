# Knowledge tiers

Pre-alpha design. Tiers decide how much feed content is readily available. The promote and demote rules below are illustrative. Thresholds are to be decided.

## Tier by activity, not age

| Tier | Meaning | Delivery |
| :-- | :-- | :-- |
| Hot | Exploited, recently changed, or matched by a client | Full overlay in the release |
| Warm | Known but quiet | Compact index in the release, full overlay fetched on demand |
| Cold | Old or inactive | Signed archive packs, retrieved by ID |

An old advisory that is being exploited this week is hot. A new low-impact advisory nobody matches can be warm. Content is never deleted. It moves between tiers.

## Illustrative rules

Examples only, with thresholds TBD:

- Promote to hot when the exploit status becomes `poc_public` or `exploited_in_wild`, when a client scan matches it, or when it is edited.
- Demote hot to warm after a period with no change and no match.
- Demote warm to cold after a longer quiet period.
- Every tier change is logged with its reason.

The overlay `tier` field and the manifest tier counts carry the result. Both are defined in `schemas/`.

## Why the feed repo is not an advisory mirror

Advisory facts already live upstream in OSV, GHSA and KEV and are maintained there. Copying them would duplicate effort, drift out of date, and make the feed large and hard to review. The feed repo stores only what upstream lacks: affected symbols, exploit conditions, runtime indicators, fix notes, evidence links, rule packs and a watchlist. Overlays are keyed by upstream advisory ID. An overlay without an evidence link is rejected.

Related: [Filtering pipeline](filtering-pipeline.md), [Deployment](deployment.md).
