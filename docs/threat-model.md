# Threat model

What can go wrong with Zero-Day Hat, which protections are in place today, and which are planned. This is not a security audit. To report a vulnerability, see [SECURITY.md](../SECURITY.md).

Where each protection is tested is listed in [Technical design](architecture.md#safety-guarantees-and-where-they-are-enforced).

## Feed poisoning

A malicious or mistaken overlay could hide a real vulnerability (a false drop) or add bad guidance.

In place today:

- A feed is used only after its Sigstore signature and every file hash verify, against a pinned trust root and the feed repository's release workflow identity ([feed/load.ts](../packages/engine/src/feed/load.ts#L55), [feed/verify.ts](../packages/engine/src/feed/verify.ts#L194)). Details: [How the feed is trusted](architecture.md#how-the-feed-is-trusted).
- An older release is refused, so a signed but outdated feed cannot be replayed ([feed/load.ts](../packages/engine/src/feed/load.ts#L116)).
- An overlay without an evidence URL, or two overlays with one primary ID, are refused ([overlay.ts](../packages/engine/src/overlay.ts#L22)).
- An overlay that no person has reviewed cannot drop a finding ([disposition.ts](../packages/engine/src/disposition.ts#L27)). All 12 overlays today are reviewed, so a wrong overlay that a reviewer missed can cause a false drop. The saved drop reason names the overlay.
- Every drop is saved with its stage and reason, so a wrong drop can be found ([store.ts](../packages/engine/src/store.ts#L32)).

Planned:

- Human review of every feed change by a maintainer before release, and a pipeline that drafts overlays on a schedule. Today the overlays were drafted in an agent session, none is reviewed yet, and a maintainer pushes the release tag by hand.

## Prompt injection via advisory text

Advisory descriptions are text an attacker can influence. Fed raw to an LLM, they could steer it.

In place today:

- No LLM is called by the CLI or the MCP server.
- The triage library sends only structured fields of surfaced findings, never advisory text, and checks each reply against a fixed schema. Its output is a hint and cannot change a disposition ([llm/types.ts](../packages/engine/src/llm/types.ts#L24), [llm/triage.ts](../packages/engine/src/llm/triage.ts#L17)).
- `explain` labels the upstream summary and references as upstream text, not reviewed by this project ([explain.ts](../packages/engine/src/explain.ts#L83)). Your own agent still reads that text when it calls `explain_finding`.

Planned:

- A real LLM provider wired into a front end, with the same structured-input rule.

## Approval-gate bypass

A bug or a manipulated agent could change code without a person's approval.

In place today:

- No code path writes to a scanned repository, runs a command in it, or touches git. `propose_fix` returns a diff and writes nothing ([fix/propose.ts](../packages/engine/src/fix/propose.ts#L74)).
- There is no `apply_fix` tool. The MCP server exposes four read-only tools ([create-server.ts](../packages/mcp-server/src/create-server.ts)).

Planned (v0.3):

- `apply_fix` that needs an approval token, writes only to a new branch, opens a pull request, never touches a default branch and never merges. CI must pass. Credentials are narrowly scoped.

## Source code or private names leaking

The engine could send more than it should.

In place today:

- A scan sends only ecosystem and package name to `api.osv.dev`. Private package names are sent. `--offline` sends nothing ([osv/client.ts](../packages/engine/src/osv/client.ts#L86)).
- The full list of outbound traffic is in [What leaves your machine](architecture.md#what-leaves-your-machine).

Not in the engine's control: an MCP tool result goes to your agent, and from there to whatever model it uses.

## Tampered cache

Someone with write access to your cache could edit the stored feed or saved scans.

In place today:

- The stored feed is verified again, signature and hashes, every time it is read ([feed/load.ts](../packages/engine/src/feed/load.ts#L88)).

Not protected: saved scans and OSV answers in the cache are plain JSON and are trusted as written. Anyone who can write to your cache directory can already run code as you.

## Tenant isolation in managed mode

A hosted server would hold package names, versions and runtime facts from many clients. A leak between tenants would reveal what each runs.

In place today: nothing, because there is no managed edition.

Planned (v0.4): per-tenant scoping on every request, OAuth, least-privilege GitHub App permissions, and no source code unless the client opts in. This is the main extra trust that managed mode asks for. See [Deployment](deployment.md).

## Learning-loop guardrails

An optimizer that learns from feedback could learn to drop more, or to edit its own limits.

In place today: nothing, because there is no learning loop.

Planned (v0.5): it only proposes. A person approves each change. Replay tests against past advisories must pass. The guardrails and the approval gate are outside what it can edit.

## Active probing

Active probing (DAST-style) is out of scope. It needs a written scope design and an opt-in per target first.

## What you still have to trust

- **OSV data.** Matching is only as good as the affected ranges in [OSV](https://osv.dev). A wrong range there gives a wrong match or a wrong drop here. A stale cache can miss an advisory for up to 24 hours.
- **Overlay reviewers.** Once overlays are reviewed, a reviewer's mistake can cause a wrong drop. The dropped log is how you check.
- **Sigstore and GitHub.** Feed trust rests on Sigstore's certificate authority and transparency log, on GitHub Actions OIDC, and on the access controls of the feed repository and its release workflow.
- **The Node supply chain.** You run the engine's npm dependencies. `npm audit` on this repository reports one critical advisory, in `cross-spawn` 7.0.6 (Windows command and argument injection). It comes in only through `@modelcontextprotocol/client`, a dev dependency of the MCP server used by its tests. `npm audit --omit=dev` reports 0 vulnerabilities and `npm ls cross-spawn --omit=dev` finds no copy, so the CLI and MCP server do not load it at run time.
