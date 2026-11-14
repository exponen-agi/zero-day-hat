# Schemas

JSON Schema (2020-12) definitions for the data that crosses component and language
boundaries. They are the contract between the TypeScript engine and the Python feed
pipeline. Status: pre-alpha, design stage. Version 1 of every schema is a draft.

| Schema | Describes | Produced by |
| :-- | :-- | :-- |
| [`overlay.schema.json`](overlay.schema.json) | Relevance knowledge for one advisory, keyed by upstream ID | Feed pipeline and reviewers |
| [`rule.schema.json`](rule.schema.json) | A pack of reviewed detection rules. Draft v0 (`schema_version: 0`) | Feed reviewers |
| [`bundle-manifest.schema.json`](bundle-manifest.schema.json) | Manifest of a signed feed release | Feed CI |
| [`fingerprint.schema.json`](fingerprint.schema.json) | Local description of a repo and its workloads | Engine |
| [`finding.schema.json`](finding.schema.json) | One advisory against one subject, with per-stage reasons | Engine |

Field-level meaning is in the `description` keywords. Entity relationships and lifecycle are in
[`specs/001-mvp-filter-engine/data-model.md`](../specs/001-mvp-filter-engine/data-model.md).

## Examples

[`examples/`](examples/) holds one valid instance per schema. They are examples with fake IDs
(`EXAMPLE-0001`), not advisories. `overlay.example.yml` is the same overlay in the YAML form
used in the feed repo. `rule.example.yml` is YAML only.

## Validate

```sh
uvx check-jsonschema --check-metaschema schemas/*.schema.json
uvx check-jsonschema --schemafile schemas/overlay.schema.json schemas/examples/overlay.example.yml
```

Run the second command once per schema and example pair.

## Rules

- Every object sets `additionalProperties: false`. A new field needs a schema change.
- Breaking changes bump `schema_version`. The engine refuses a bundle whose
  `min_engine_version` is newer than itself.
- The top-level `$comment` property is allowed so example files can label themselves.
