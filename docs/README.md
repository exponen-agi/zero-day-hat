# Documentation

Every document in this folder, grouped by what you want to do. Each one says on its first lines whether
it describes something that works today or something planned.

## New here? Start with one of these

| Document | Read it if |
| :-- | :-- |
| [Quick start](quickstart.md) | You are a developer, maybe new to security, and want a first scan and your AI agent connected in about 10 minutes |
| [Evaluate Zero-Day Hat for your team](evaluate.md) | You decide whether your team runs a pilot: what it does today, risks, effort and a suggested pilot plan |

Zero-Day Hat uses two repositories, this one and the feed. How they work together is in the
[README](../README.md#how-the-two-repositories-work-together).

## Use it

| Document | Read it to learn |
| :-- | :-- |
| [Quick start](quickstart.md) | The short, plain-language version: install, first scan, read the result, connect your agent |
| [Getting started](getting-started.md) | The full guide: install from source, run a first scan with real findings, add the signed feed, connect your AI agent, run it in CI |
| [Glossary](glossary.md) | Every term used here, in plain words |

## Understand it

| Document | Read it to learn |
| :-- | :-- |
| [Why Zero-Day Hat](why-zero-day-hat.md) | The problem, how it compares with other tools, and when not to use it |
| [Technical design](architecture.md) | Components, one scan step by step, what leaves your machine, what is written to disk, how the feed is trusted, known limits |
| [Filtering pipeline](filtering-pipeline.md) | The exact rules each step uses to keep or drop a finding |
| [Knowledge tiers](knowledge-tiers.md) | How the feed is meant to stay small: hot, warm and cold |

## Evaluate it for your organisation

| Document | Read it to learn |
| :-- | :-- |
| [Evaluate Zero-Day Hat for your team](evaluate.md) | Fit, risks, effort, and a suggested pilot plan with a decision checklist |
| [Threat model](threat-model.md) | What can go wrong, which protections are in place today and which are planned |
| [Deployment](deployment.md) | Self-hosted today, managed edition planned, and what each one sends out |
| [Security policy](../SECURITY.md) | How to report a vulnerability |

## Build it

| Document | Read it to learn |
| :-- | :-- |
| [Development](development.md) | Local setup, every command, the package map, the quality gates |
| [Contributing](../CONTRIBUTING.md) | How changes are proposed and reviewed |
| [Roadmap](../ROADMAP.md) | Milestones and their exit criteria |

Product intent, scope and the decision on whether to continue live in
[../intent/INTENT.md](../intent/INTENT.md). It wins over every other document on product questions.

Diagrams are Mermaid in Markdown, plus theme-aware SVGs in [diagrams/](diagrams/).
