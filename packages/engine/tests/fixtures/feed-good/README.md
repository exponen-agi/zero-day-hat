# Feed bundle fixtures

Everything here is fake (`EXAMPLE-0001`). The three `feed-*` folders are test input for
`tests/unit/verify.test.ts` and `tests/unit/feed-load.test.ts`. None of them is signed: the
tests supply the signature state through stub verifiers.

- `feed-good/` is the unmodified output of the feed repo's builder, so the engine is tested
  against what the publisher really produces. `<root>` held one file,
  `overlays/example-0001.yml`, a copy of the feed repo's `examples/overlay.EXAMPLE-0001.yml`:

  ```sh
  python3 <feed repo>/scripts/build_bundle.py --root <root> --out feed-good \
    --feed-version 0.0.0 --generated-at 2026-11-07T00:00:00Z
  ```

- `feed-tampered/` is the same command run on a root where one line of the overlay was changed
  (`exploit_status: unknown` to `none`). Its `manifest.json` is the good manifest with only
  `bundle_sha256` replaced by the hash of the tampered bundle, so the per-file check is what
  must catch it. The good manifest with this bundle exercises the bundle hash check.
- `feed-traversal/` was written with Python's `tarfile` and `gzip` using the builder's settings
  (PAX format, mtime 0). It holds one entry named `../evil.yml`, and its manifest lists that
  entry with correct hashes, so only the path check can refuse it.

The wrong-manifest-hash, unsigned and stale cases are derived from `feed-good/` inside the
tests.
