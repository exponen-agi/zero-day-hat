# Threat model

Pre-alpha design. These are risks we expect and the mitigations we plan. None is implemented yet, and this list is not a security audit. To report a vulnerability, see [SECURITY.md](../SECURITY.md).

## Feed poisoning

A malicious or mistaken overlay could hide a real vulnerability (a false drop) or inject bad guidance.

Planned mitigations: signed releases verified before use, manifest checksums, human review of every feed PR, an evidence link required on every overlay, and a dropped log so a wrong drop can be found. Signing method (cosign keyless or a project key) is an open question in [../intent/INTENT.md](../intent/INTENT.md#open-questions). The v0.1 default is cosign keyless (FR-016), and what is signed and verified is in the plan's [Design decisions](../specs/001-mvp-filter-engine/plan.md#design-decisions).

## Prompt injection via advisory text

Advisory descriptions are attacker-influenced text. If fed to an LLM raw, they can steer it.

Planned mitigations: the LLM receives structured fields, not raw advisory text. It sees only survivors. Its output is advice and a proposal, never an action. See [Filtering pipeline](filtering-pipeline.md).

## Approval-gate bypass

A bug or a manipulated agent could push a change without a person's approval.

Planned mitigations: `propose_fix` never writes. `apply_fix` needs an approval token, writes only to a new branch, opens a PR, and never touches a default branch or auto-merges. CI must pass. Credentials are narrowly scoped.

## Signing

Unsigned or tampered feed content is rejected. `feed_status` reports whether the signature verified and the feed age, so a stale or unverified feed is visible instead of silently used. Key handling is undecided.

## Tenant isolation in managed mode

A hosted server holds package names, versions and runtime facts from many clients. A leak between tenants would reveal what each runs.

Planned mitigations: per-tenant scoping on every request, OAuth, least-privilege GitHub App permissions, and sending no source code unless the client opts in. This is the main extra trust that managed mode asks for. See [Deployment](deployment.md).

## Learning-loop guardrails

An optimizer that learns from feedback could learn to drop more, or to edit its own limits.

Planned mitigations: it only proposes. A person approves each change. Replay tests against past CVEs must pass. The guardrails and the approval gate are outside what it can edit.

## Not covered yet

Active probing (DAST-style) is out of scope. It needs a written scope design and an opt-in per target first.
