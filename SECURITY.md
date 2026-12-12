# Security policy

How to report a vulnerability in Zero-Day Hat itself, and what is in scope.

Zero-Day Hat is a security project, so reports about its own security are welcome and taken
seriously. The project is pre-alpha: the code runs from a source checkout and is not
packaged, and the feed has one signed pre-release.

## Reporting a vulnerability

Use GitHub private vulnerability reporting: open the Security tab of this repository and
choose "Report a vulnerability". Do not open a public issue, pull request or discussion for
a suspected vulnerability.

Include what you found, the affected file or component, and steps to reproduce. If you
already have a fix idea, include it.

## Scope

In scope, in the code and in the design of parts not built yet:

- **Feed poisoning:** ways to get a false or malicious overlay, rule or watchlist entry
  accepted into the feed or the engine.
- **Signing and verification:** bypass of feed signature or manifest checks, weak key
  handling, replay of old releases.
- **Approval-gate bypass:** any path where a fix is applied, a branch is pushed or a PR is
  opened without explicit human approval, or where the learning loop can edit guardrails.
- **Supply chain:** compromise of build, release or CI workflows, dependency confusion,
  malicious skills or vendored content.
- **Local-first violations:** source code or secrets leaving the machine.
- **Prompt injection** through advisory text, overlays or repository content that changes
  agent behaviour.

Out of scope: vulnerabilities in third-party advisory sources themselves, and issues that
need an attacker who already controls the maintainer's machine.

## Supported versions

There is no stable release and no published package. Once a stable release exists, this
section will list which versions receive security fixes.

## What to expect

These are goals, not guarantees:

- Acknowledgement within 5 business days.
- An initial assessment within 14 days.
- Coordinated disclosure: we will agree a date with you and credit you if you want.

Maintainers are listed in [`GOVERNANCE.md`](GOVERNANCE.md).
