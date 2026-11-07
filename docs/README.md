# Documentation

Zero-Day Hat is pre-alpha. These documents describe the design, not released software.

| Document | Read it to learn |
| :-- | :-- |
| [Why Zero-Day Hat](why-zero-day-hat.md) | What problem it targets, how it compares with other tools, and when not to use it |
| [Architecture](architecture.md) | Components, data flow and where each part runs |
| [Filtering pipeline](filtering-pipeline.md) | Fingerprint, the three filter stages, LLM triage and the dropped log |
| [Knowledge tiers](knowledge-tiers.md) | How the feed stays small: hot, warm and cold |
| [Deployment](deployment.md) | Publisher side, self-hosted and managed |
| [Threat model](threat-model.md) | What can go wrong and the planned mitigations |
| [Glossary](glossary.md) | Terms used across the docs |

Product intent, scope and kill criteria live in [../intent/INTENT.md](../intent/INTENT.md). It wins over every other document on product questions.

Diagrams are Mermaid in Markdown, plus standalone theme-aware SVGs in [diagrams/](diagrams/): `high-level.svg`, `publisher-side.svg`, `self-hosted.svg` and `managed.svg`.
