# Quick start

For developers with a few repositories who want to try Zero-Day Hat.

Time: about 10 minutes. No security background needed.

## What Zero-Day Hat does, in plain words

Your project lists the exact version of every library it installs in a **lockfile**, such as
`package-lock.json`. When someone finds a security bug in a library, it is published as an **advisory**: a
public notice that some versions of that library are unsafe. Most scanners alert you on every advisory that
matches your versions, even when your code never touches the broken part. Zero-Day Hat checks whether your
code actually uses the broken part, shows you what matters, and keeps a log of what it set aside and why.

It runs on your machine. Your code is not uploaded: only package names are sent to OSV, the public advisory
database. The full list is in [What leaves your machine](../README.md#what-leaves-your-machine). Other terms
are in the [glossary](glossary.md).

## Two repositories, one tool

```text
 zero-day-hat                          zero-day-hat-feed
 ──────────────────────────            ──────────────────────────────────
 the tool you install and run:  ◄───   data: small signed notes that say
 the CLI and the MCP server     feed-  which function in a library is
                                update broken, keyed by advisory ID
```

You install only `zero-day-hat`. You never clone the feed: the tool downloads it with `feed-update`. The feed
is optional at first. Without it, the tool still checks your versions against OSV. How the two fit together
is in [the README](../README.md#how-the-two-repositories-work-together).

## Step 1. Check what you have

```bash
node --version
```

You need Node.js 22.22.2 or newer.

```bash
git --version
```

Both repositories are private for now. You need read access to them on GitHub.

## Step 2. Install

```bash
git clone https://github.com/exponen-agi/zero-day-hat.git
```

```bash
cd zero-day-hat
```

```bash
npm ci
```

Nothing is published to npm yet, so you run every command below from this `zero-day-hat` folder.

## Step 3. Scan one of your projects

```bash
node packages/cli/src/cli.ts scan /absolute/path/to/your/project
```

- Use an absolute path, such as `/home/you/code/my-app`.
- The scan reads lockfiles only. It runs nothing in your project and writes nothing into it.

No project handy? Make the demo project in
[Your first scan in 2 minutes](getting-started.md#3-your-first-scan-in-2-minutes). It uses lodash 4.17.20,
which has known advisories.

## Step 4. Read the result

A **finding** is one advisory checked against one package you have installed. On the demo project you see:

```text
zdh scan /home/you/zdh-demo: 4 surfaced, 0 watch, 6 dropped (10 findings)
SURFACED GHSA-29mw-wpgm-hmr9 npm lodash@4.17.20 (package-lock.json): surfaced; match: 4.17.20 is inside the affected range of GHSA-29mw-wpgm-hmr9 (introduced 4.0.0, fixed 4.17.21); ...
...
warning: no verified feed (no feed: none was given with --feed-dir and none is stored in the cache): ran match only, overlays were not used, usage and exposure are skipped
```

| You see | It means |
| :-- | :-- |
| `surfaced` | Look at this. Each one is printed on its own line |
| `dropped` | Set aside because it does not apply. Not printed, but the reason is saved |
| `warning: no verified feed ... ran match only` | Normal until [step 6](#step-6-optional-add-the-signed-feed). Only the version check ran |

Exit code `0` means nothing surfaced, `1` means something surfaced, `2` means nothing was checked (no npm or
PyPI dependency was read) or an error.

Each finding has an ID: `<advisory>:<ecosystem>:<package>@<version>:<lockfile>`. Ask why it was surfaced.
The ID below is from the demo project; use one your own scan printed:

```bash
node packages/cli/src/cli.ts explain GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json /absolute/path/to/your/project
```

Ask for a fix to review. `propose-fix` is a dry run: it prints a diff and a test plan and changes nothing.

```bash
node packages/cli/src/cli.ts propose-fix GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json /absolute/path/to/your/project
```

Every status and line of this output is explained in
[How to read this output](getting-started.md#how-to-read-this-output).

## Step 5. Use it from your AI agent (MCP)

**MCP** (Model Context Protocol) is a standard way for an AI agent, such as Claude Code, Cursor or Claude
Desktop, to call tools in another program. Zero-Day Hat ships an MCP server, so you can ask your agent to scan
for you.

You do not start the server or keep it running yourself. It is a stdio server: your agent launches it in the
background when the agent starts, and stops it when the agent exits. You only register it once.

For Claude Code, run this from the folder you start Claude Code in:

```bash
claude mcp add zero-day-hat -- node /absolute/path/to/zero-day-hat/packages/mcp-server/src/server.ts
```

Check it:

```bash
claude mcp get zero-day-hat
```

It should show `Status: √ Connected`. By default the registration applies to that folder only; add
`--scope user` after `add` to use it in all your projects. Cursor and Claude Desktop take a JSON entry instead,
shown in [Use it from your AI agent](getting-started.md#7-use-it-from-your-ai-agent-mcp).

Prompts to try:

- "Scan /absolute/path/to/my-app for vulnerabilities that matter and explain the top one."
- "Propose a fix for the most serious finding in /absolute/path/to/my-app. Do not change any files."

To check by hand that the server starts, run `node packages/mcp-server/src/server.ts`. It prints nothing and
waits for an agent to talk to it on standard input. That silence is correct. Press Ctrl+C to stop it.

## Step 6 (optional). Add the signed feed

Without the feed, Zero-Day Hat only checks versions, like other scanners. The feed adds **overlays**: small
signed notes, keyed by advisory ID, that name the affected functions. With it, the scan can tell you whether
your code calls them, and point at the line. The steps are in
[Add the signed feed](getting-started.md#6-add-the-signed-feed). While the feed repository is private, the
download needs your GitHub login, so the normal `feed-update` command does not work yet.

## Common first-time problems

| Problem | Fix |
| :-- | :-- |
| The scan shows packages you never installed, such as `cross-spawn` | `npm run zdh -- scan .` scans the Zero-Day Hat folder itself. Pass the absolute path of your project |
| `No supported lockfile found (...)` | Exit code is 2: nothing was checked. `yarn.lock` and `pnpm-lock.yaml` are not supported. For npm, run `npm install --package-lock-only` in your project |
| `zdh: finding <id> is not in the last scan of this repository` | Run `scan` on the same path first, then copy an ID it printed |
| `zdh: no saved scan for this repository` | `explain` and `propose-fix` need a scan of that path first |

More in [Troubleshooting](getting-started.md#9-troubleshooting).

## Where next

- [Getting started](getting-started.md): the full guide, including running it in CI.
- [Why Zero-Day Hat](why-zero-day-hat.md): the problem it solves.
- [Evaluate it](evaluate.md): decide whether to run a pilot on your repositories.
- [Technical design](architecture.md): how it works inside.
- [Glossary](glossary.md): every term in plain words.
