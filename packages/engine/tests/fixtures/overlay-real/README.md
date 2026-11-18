# Real overlay copies

Unlike the rest of `tests/fixtures/`, the two `.yml` files here are **copies of real feed data**,
not fakes. They were copied unchanged from the feed repo (`exponen-agi/zero-day-hat-feed`,
`overlays/`, commit `5081e18`) so that `tests/unit/overlays.test.ts` parses and validates what the
feed really publishes. Both are LLM drafts with no reviewer (`reviewed_by: []`). Do not edit them
here: copy them again from the feed repo when its format changes.
