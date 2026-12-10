# Knowledge tiers

How the feed is meant to sort overlays by activity, and what of that is built.

**Status.** Tiers are labels in overlays today (the `tier` field). Every release ships every
overlay in full. The engine reports the manifest's tier counts in feed status but does not act
on them. On-demand fetch of warm overlays and cold archive packs are **Planned**. All 8
overlays in the feed today are labelled `warm`.
Terms are defined in the [glossary](glossary.md).

## Tier by activity, not age

| Tier | Meaning | Planned delivery |
| :-- | :-- | :-- |
| Hot | Exploited, recently changed, or matched by a client | Full overlay in the release |
| Warm | Known but quiet | Compact index in the release, full overlay fetched on demand |
| Cold | Old or inactive | Signed archive packs, fetched by ID |

An old advisory that is exploited this week is hot. A new, low-impact advisory that nobody
matches can be warm. Nothing is deleted. Overlays move between tiers.

## Example rules

These are examples only. Thresholds are not decided. The feed repo owns the real rules in
[`docs/tiers.md`](https://github.com/exponen-agi/zero-day-hat-feed/blob/main/docs/tiers.md).

- Promote to hot when the exploit status becomes `poc_public` or `exploited_in_wild`, when a
  client scan matches it, or when it is edited.
- Move hot to warm after a period with no change and no match.
- Move warm to cold after a longer quiet period.
- Log every tier change with its reason.

The overlay `tier` field and the manifest tier counts hold the result. Both are defined in
`schemas/`.

## Why the feed does not copy advisories

Advisory facts already live in OSV, GHSA and KEV, and are kept up to date there. Copying
them would duplicate work, go stale, and make the feed large and hard to review. The feed
stores only what those sources lack: affected function names, exploit conditions, runtime
indicators, fix notes and evidence links. Rule packs and a watchlist are planned. Overlays
are keyed by the upstream advisory ID. An overlay without an evidence link is rejected.

Related: [Filtering pipeline](filtering-pipeline.md), [Deployment](deployment.md).
