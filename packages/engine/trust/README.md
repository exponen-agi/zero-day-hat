# Pinned Sigstore trust root

`sigstore-trusted-root.json` is the public-good Sigstore trusted root (`trusted_root.json`):
the Fulcio certificate authorities, the Rekor and certificate transparency log keys, and the
timestamp authority that the engine accepts when it verifies a feed signature
([`../src/feed/verify.ts`](../src/feed/verify.ts), FR-016). It is committed so that
verification works offline and so that a change to it is a reviewed diff.

## Provenance

| Field | Value |
| :-- | :-- |
| Source | The `trusted_root.json` target of the Sigstore public-good TUF repository, `https://tuf-repo-cdn.sigstore.dev` |
| Fetched with | `getTrustedRoot()` of `@sigstore/tuf` 5.0.2, which checks every TUF role against the root it ships with |
| Fetched on | 2026-12-07 |
| TUF metadata at the time | root v16, timestamp v854, snapshot v166, targets v14 |
| Size | 6787 bytes |
| SHA-256 | `6494e21ea73fa7ee769f85f57d5a3e6a08725eae1e38c755fc3517c9e6bc0b66` |

The size and SHA-256 are the ones the TUF targets metadata lists for `trusted_root.json`. The
file is byte for byte what the TUF client stored. A unit test checks that the file on disk
matches the SHA-256 above.

## Refresh procedure

Sigstore rotates keys, so refresh at least every few months and whenever verification of a real
release starts failing with a certificate or transparency log error.

1. In an empty scratch directory, outside this repository, run `npm init -y`, then
   `npm i @sigstore/tuf` (note the version).
2. Run a script that calls `getTrustedRoot({ cachePath: "./cache", mirrorURL: "https://tuf-repo-cdn.sigstore.dev" })`
   from `@sigstore/tuf`. This verifies the TUF chain and fills `./cache`.
3. Take `cache/tuf-repo-cdn.sigstore.dev/targets/trusted_root.json`. Compare its SHA-256 and
   length with the `trusted_root.json` entry in `cache/tuf-repo-cdn.sigstore.dev/targets.json`.
4. Copy it over `sigstore-trusted-root.json` unchanged, and update the table above (date,
   TUF metadata versions, size, SHA-256, `@sigstore/tuf` version).
5. Run `npm test`, then open a pull request. A maintainer reviews the diff: new entries are
   expected, removed entries must be explained by a rotation Sigstore announced.

Never hand-edit the file, and never take it from a source that does not verify the TUF chain.

## Using another Sigstore instance

For a private Sigstore deployment, point `ZDH_FEED_TRUSTED_ROOT` at that deployment's trusted
root file. Without it, only this pinned file is trusted.
