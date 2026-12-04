# feed-other

Fake (`EXAMPLE-0001`), unsigned, like the other `feed-*` fixtures. Test input for the rollback
cases in `tests/unit/feed-load.test.ts`. It is the unmodified output of the feed repo's builder
on a root holding one file, `overlays/example-0001.yml`: a copy of the feed repo's
`examples/overlay.EXAMPLE-0001.yml` with `updated: 2026-11-07` changed to `updated: 2026-11-08`.
So it is a different bundle with the same `generated_at` as `feed-good/`:

```sh
python3 <feed repo>/scripts/build_bundle.py --root <root> --out feed-other \
  --feed-version 0.0.1 --generated-at 2026-11-07T00:00:00Z
```

The tests rewrite `generated_at` in a copy of the manifest to make it older or newer.
