# Getting started

This guide takes you from nothing installed to a first scan with real findings, then to using Zero-Day Hat
from your AI agent over MCP.

What you will have at the end:

- A working `zdh` command line run from a clone, and a scan of your own project.
- The signed feed installed, so the usage step can tell you where your code calls a vulnerable function.
- The `zdh-mcp` server connected to your agent (Claude Code, Cursor, Claude Desktop or any MCP client).

Time: about 15 minutes. A scan of a small project takes under a second once the OSV cache is warm.

Every command below was run while writing this guide, and every output block is real and trimmed (`...`
marks a cut). Your paths will differ. Advisory counts change as OSV adds advisories.

## 1. Before you start

| You need | Check it with | Why |
| :-- | :-- | :-- |
| Node.js 22.22.2 or newer | `node --version` | The code runs directly in Node, with no build step |
| git | `git --version` | You install from a clone |
| Network access to `api.osv.dev` | | Advisories come from [OSV](https://osv.dev). After a first scan you can use `--offline` |

The packages are not on npm yet. You run everything from a clone of the repository.

## 2. Install

```bash
git clone https://github.com/exponen-agi/zero-day-hat.git
cd zero-day-hat
npm ci
```

Optional: `npm test` checks the install. On a fresh clone it reports `# tests 311`, `# pass 310`, `# fail 0`,
`# skipped 1`. The skipped test needs a clone of the feed repository next to this one; it is safe to ignore.

Run all the `node packages/...` commands below from the `zero-day-hat` folder.

## 3. Your first scan in 2 minutes

Make a tiny project with a known-vulnerable dependency (lodash 4.17.20), so you see real findings:

```bash
mkdir -p "$HOME/zdh-demo" && cd "$HOME/zdh-demo"
cat > package.json <<'EOF'
{
  "name": "zdh-demo",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "lodash": "4.17.20"
  }
}
EOF
npm install --package-lock-only
cd -
```

`--package-lock-only` writes `package-lock.json` without installing anything. Zero-Day Hat reads lockfiles,
not `node_modules`.

Scan it:

```bash
node packages/cli/src/cli.ts scan "$HOME/zdh-demo"
```

```text
zdh scan /home/you/zdh-demo: 4 surfaced, 0 watch, 6 dropped (10 findings)
SURFACED GHSA-29mw-wpgm-hmr9 npm lodash@4.17.20 (package-lock.json): surfaced; match: 4.17.20 is inside the affected range of GHSA-29mw-wpgm-hmr9 (introduced 4.0.0, fixed 4.17.21); not run, usage: no overlay for this advisory; not run, exposure: no overlay for this advisory
SURFACED GHSA-35jh-r3h4-6jhm npm lodash@4.17.20 (package-lock.json): surfaced; match: 4.17.20 is inside the affected range of GHSA-35jh-r3h4-6jhm (introduced 0, fixed 4.17.21); ...
SURFACED GHSA-r5fr-rjxr-66jc npm lodash@4.17.20 (package-lock.json): surfaced; ...
SURFACED GHSA-xxjr-mmjv-4gpg npm lodash@4.17.20 (package-lock.json): surfaced; ...
warning: no verified feed (no feed: none was given with --feed-dir and none is stored in the cache): ran match only, overlays were not used, usage and exposure are skipped
```

Always give an absolute path. `npm run zdh -- scan .` scans the Zero-Day Hat checkout itself, because npm
runs scripts from the package root, wherever you type the command.

### How to read this output

| You see | It means |
| :-- | :-- |
| `4 surfaced` | Findings that need your attention. They are printed one per line |
| `6 dropped` | Advisories for lodash that do not apply to 4.17.20 (fixed before it). Not printed, but saved with a reason: see `--json` or `explain` |
| `0 watch` | Reserved. No finding gets this status today |
| Finding ID | `<advisory>:<ecosystem>:<name>@<version>:<lockfile>`, for example `GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json`. Use it with `explain` and `propose-fix` |
| `match: ...` | Step 1: is your installed version inside an affected range? |
| `usage: ...` | Step 2: does your code import the package and use the affected functions? Needs the feed |
| `exposure: ...` | Step 3: is the code reachable from the internet? Needs the feed and exposure data |

Each step ends in one status:

| Status | Meaning |
| :-- | :-- |
| `pass` | The step found the finding applies |
| `drop` | The step proved the finding does not apply. The finding is dropped, with this reason |
| `unknown` | The step could not decide. Unknown never drops: the finding stays surfaced |
| `skipped` | The step did not run, and the reason says why (no overlay, or an earlier step dropped it) |

The warning `no verified feed ... ran match only` means only step 1 ran. That is the default until you add the
signed feed in [section 6](#6-add-the-signed-feed). Without the feed the tool is a version matcher against
OSV, like other scanners. The feed is what lets it say more. Terms are defined in the
[glossary](glossary.md).

Exit codes, useful in CI:

| Exit code | `scan` means |
| :-- | :-- |
| `0` | Nothing surfaced |
| `1` | At least one finding surfaced |
| `2` | Nothing was checked (no dependency of npm or PyPI was read), or an error (bad arguments, no network and no cache, and so on) |

## 4. Dig into one finding

`explain` reads the saved scan and the local cache. It makes no network call.

```bash
node packages/cli/src/cli.ts explain GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json "$HOME/zdh-demo"
```

```text
GHSA-35jh-r3h4-6jhm npm lodash@4.17.20 (package-lock.json): surfaced
reason: surfaced; match: 4.17.20 is inside the affected range of GHSA-35jh-r3h4-6jhm (introduced 0, fixed 4.17.21); ...
advisory: GHSA-35jh-r3h4-6jhm, aliases CVE-2021-23337, severity: HIGH, source: OSV
summary: Command Injection in lodash
...
stages:
  match: pass, 4.17.20 is inside the affected range of GHSA-35jh-r3h4-6jhm (introduced 0, fixed 4.17.21)
  usage: skipped, no overlay for this advisory
  exposure: skipped, no overlay for this advisory
overlay: no overlay was used for this finding
exploit status: unknown (no overlay was used, and exploit status comes only from overlays)
limits:
  - usage was skipped: no overlay for this advisory
  - exposure was skipped: no overlay for this advisory
```

`propose-fix` gives you a fix to review. It is a dry run: **it writes nothing and runs nothing.**

```bash
node packages/cli/src/cli.ts propose-fix GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json "$HOME/zdh-demo"
```

```text
GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json
kind: dependency_bump
summary: Bump lodash from 4.17.20 to 4.18.0 in package.json ("4.17.20" to "4.18.0"); this also fixes GHSA-29mw-wpgm-hmr9, GHSA-r5fr-rjxr-66jc, GHSA-xxjr-mmjv-4gpg.
diff:
--- a/package.json
+++ b/package.json
@@ -3,6 +3,6 @@
   "version": "1.0.0",
   "private": true,
   "dependencies": {
-    "lodash": "4.17.20"
+    "lodash": "4.18.0"
   }
 }
test plan:
  - Apply the diff on a new branch, after your approval.
  - Run npm install in the repository root to update package-lock.json, and check that it now resolves lodash to 4.18.0 or newer.
  - Run the project's tests.
  - Run zdh scan again and check that GHSA-35jh-r3h4-6jhm:npm:lodash@4.17.20:package-lock.json is gone and no GHSA-35jh-r3h4-6jhm, GHSA-29mw-wpgm-hmr9, GHSA-r5fr-rjxr-66jc, GHSA-xxjr-mmjv-4gpg finding is surfaced for lodash.
mitigations: none
Nothing was changed. Applying a fix needs your approval (v0.3).
```

The proposal looks at every advisory surfaced for the same package copy, and picks the lowest version that
clears all of them. On its own, this advisory is fixed in 4.17.21, but `GHSA-r5fr-rjxr-66jc` needs 4.18.0, so
the proposal is 4.18.0. When no single version clears all of them, it says which ones stay. Scan again after
the bump either way.

A diff is produced only for a direct npm dependency whose version sits on one line of `package.json`. In
other cases you get `kind: none`, a test plan and any known mitigations.

## 5. Scan your own project

```bash
node packages/cli/src/cli.ts scan /absolute/path/to/your/project
```

Supported lockfiles. The scan walks the whole folder tree, skipping `node_modules`, `.git`, `.venv`, `venv`,
`dist` and `build`.

| Ecosystem | Read | Not read |
| :-- | :-- | :-- |
| npm | `package-lock.json` (v2 and v3) | `yarn.lock`, `pnpm-lock.yaml`, a `package.json` with no lockfile. Each is reported as a warning |
| PyPI | `requirements*.txt` (exact `name==version` pins only), `poetry.lock`, `uv.lock`, `Pipfile.lock` | Ranges such as `jinja2>=3.0`. Each skipped line is reported as a warning |

Nothing is executed: no install, no build, no import of your code.

Useful options:

| Option | What it does |
| :-- | :-- |
| `--json` | Prints the full result, dropped findings included, each with a reason per step |
| `--offline` | Uses only the local OSV cache. Fails with exit code 2 if a package was never looked up |

Where results go. Nothing is written into the scanned repository. The tool writes only to its cache:

| OS | Cache folder |
| :-- | :-- |
| Any | `$ZDH_CACHE_DIR`, when set |
| Linux | `$XDG_CACHE_HOME/zero-day-hat` when set to an absolute path, else `~/.cache/zero-day-hat` |
| macOS | `~/Library/Caches/zero-day-hat` |
| Windows | `%LOCALAPPDATA%\zero-day-hat` |

The cache holds `osv/` (OSV answers, reused for 24 hours), `scans/` (the last full result per repository,
which `explain` and `propose-fix` read) and `feed/` (the verified feed). What leaves your machine is described
in the [technical design](architecture.md).

## 6. Add the signed feed

The feed is a small, signed set of overlays: notes keyed by advisory ID that say which functions are affected,
whether the bug is exploited in the wild, and the evidence for each claim. With it installed, the usage step
runs for those advisories and `explain` shows the evidence.

Every feed release so far is a pre-release, and plain `feed-update` asks for the latest full release, so it
finds none:

```bash
node packages/cli/src/cli.ts feed-update
```

```text
zdh: manifest.json from https://github.com/exponen-agi/zero-day-hat-feed/releases/latest/download/manifest.json returned HTTP 404
```

Name the release instead. The newest is `v0.0.1-rc3`. The command downloads it and verifies it before use:

```bash
node packages/cli/src/cli.ts feed-update --tag v0.0.1-rc3
```

```text
feed: 0.0.1-rc3
signature verified: yes
age: 0.2 hours
```

If the machine cannot reach github.com, download the release's three files somewhere else and import the
folder with `feed-update --from-dir <dir>`. With the [GitHub CLI](https://cli.github.com):

```bash
mkdir -p /tmp/zdh-feed && cd /tmp/zdh-feed
gh api repos/exponen-agi/zero-day-hat-feed/releases/tags/v0.0.1-rc3 --jq '.assets[] | "\(.id) \(.name)"' |
  while read -r id name; do
    gh api -H "Accept: application/octet-stream" "repos/exponen-agi/zero-day-hat-feed/releases/assets/$id" > "$name"
  done
cd -
node packages/cli/src/cli.ts feed-update --from-dir /tmp/zdh-feed
```

`gh release download v0.0.1-rc3 --repo exponen-agi/zero-day-hat-feed --dir /tmp/zdh-feed` does the same in
one line. It could not be run where this guide was written, so the REST form above is the tested one.

The signature is checked offline against a pinned Sigstore trust root, and the signer must be the feed
repository's release workflow. A feed that fails any check is not used, and a failed update keeps the last
good feed. To check a release by hand, see
[Verify a release](https://github.com/exponen-agi/zero-day-hat-feed#verify-a-release) in the feed README.

Check what is installed at any time with `node packages/cli/src/cli.ts feed-status`. It prints the same three
lines; add `--json` for the signer, tiers and engine compatibility. For `v0.0.1-rc3` the tiers are 12 hot, 0
warm, 0 cold.

### See the usage step work

The feed has an overlay for `GHSA-2m8v-572m-ff2v` (command injection in systeminformation, exploited in the
wild). Make a project that calls one of the affected functions:

```bash
mkdir -p "$HOME/zdh-demo-si/src" && cd "$HOME/zdh-demo-si"
cat > package.json <<'EOF'
{
  "name": "zdh-demo-si",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "systeminformation": "5.3.0"
  }
}
EOF
cat > src/index.js <<'EOF'
const si = require("systeminformation");
si.inetLatency(process.argv[2]).then(console.log);
EOF
npm install --package-lock-only
cd -
node packages/cli/src/cli.ts scan "$HOME/zdh-demo-si"
```

```text
zdh scan /home/you/zdh-demo-si: 12 surfaced, 0 watch, 5 dropped (17 findings)
SURFACED GHSA-2m8v-572m-ff2v npm systeminformation@5.3.0 (package-lock.json): surfaced because unknown never drops; exposure: no exposure data: internet_facing is not set; match: 5.3.0 is inside the affected range of GHSA-2m8v-572m-ff2v (introduced 0, fixed 5.3.1); usage: systeminformation is imported in src/index.js and inetLatency is referenced at src/index.js:2
SURFACED GHSA-3f7j-7jwc-fxfj npm systeminformation@5.3.0 (package-lock.json): surfaced; ...; not run, usage: no overlay for this advisory; ...
...
```

The usage step points at the line that calls the vulnerable function. Exposure is `unknown` because the CLI
has no way to say a service is internet-facing yet, and unknown never drops. The other 11 advisories have no
overlay, so only step 1 ran for them.

Now change `src/index.js` so it never imports systeminformation (for example `console.log("hello");`) and scan
again:

```text
zdh scan /home/you/zdh-demo-si: 11 surfaced, 0 watch, 6 dropped (17 findings)
```

`GHSA-2m8v-572m-ff2v` is no longer in the surfaced list. The text output lists only surfaced findings; the
dropped one is in the saved result (`scan --json` shows it) and `explain` shows why:

```bash
node packages/cli/src/cli.ts explain "GHSA-2m8v-572m-ff2v:npm:systeminformation@5.3.0:package-lock.json" "$HOME/zdh-demo-si"
```

```text
GHSA-2m8v-572m-ff2v npm systeminformation@5.3.0 (package-lock.json): dropped
reason: dropped at usage: systeminformation is a direct dependency that no other installed package requires, and none of the 3 files in the repository imports systeminformation, names it, or references inetLatency, inetChecksite, services, processLoad, getDynamicData, getAllData (overlay GHSA-2m8v-572m-ff2v)
...
overlay review: reviewed by cloudbloqavi on 2026-12-17, drafted by llm
exploit status: exploited_in_wild (overlay GHSA-2m8v-572m-ff2v, feed 0.0.1-rc3)
...
```

The drop is honoured because a maintainer reviewed this overlay. Every overlay in the feed is drafted by an
LLM, and the review gate still applies: a drop based on an overlay that no person has reviewed is turned into
`unknown`, so the finding stays surfaced. This kind of drop is narrow. It needs a direct npm dependency that
no other installed package requires, and an overlay that names functions, classes or modules. Python
packages never drop at this step. The exact rules are in the [filtering pipeline](filtering-pipeline.md).

## 7. Use it from your AI agent (MCP)

`zdh-mcp` is an [MCP](https://modelcontextprotocol.io) server over stdio. It shares the cache, and so the
installed feed, with the CLI.

**Claude Code.** From the folder you start Claude Code in:

```bash
claude mcp add zero-day-hat -- node /absolute/path/to/zero-day-hat/packages/mcp-server/src/server.ts
```

Check it with `claude mcp get zero-day-hat`. It should show `Status: √ Connected`. To use a different cache,
add `-e ZDH_CACHE_DIR=/absolute/path/to/cache` before `--`.

**Any other MCP client** (Cursor: `.cursor/mcp.json`; Claude Desktop: its config file). Use absolute paths:

```json
{
  "mcpServers": {
    "zero-day-hat": {
      "command": "node",
      "args": ["/absolute/path/to/zero-day-hat/packages/mcp-server/src/server.ts"],
      "env": { "ZDH_CACHE_DIR": "/absolute/path/to/cache" }
    }
  }
}
```

The `env` line is optional. This JSON form was checked for syntax and the server it starts was tested, but
Cursor and Claude Desktop themselves were not tested for this guide.

The server has four tools. None of them writes to your repository.

| Tool | Inputs | Returns |
| :-- | :-- | :-- |
| `scan` | `path` (optional), `fingerprint` (optional, instead of `path`), `include_dropped` (default `true`) | Every finding with a reason per step, a summary and warnings |
| `explain_finding` | `id`, `path` (optional) | The same details as `zdh explain` |
| `propose_fix` | `id`, `path` (optional) | A dry-run diff and test plan, or `kind: none` with mitigations |
| `feed_status` | none | The installed feed: version, signature check, age, tiers |

Always pass an absolute `path`. Without it, the server uses its own working directory, which depends on how
your client starts it. There is no feed-update tool and no offline option over MCP: run `feed-update` with the
CLI.

Prompts to try in your agent:

- "Scan /absolute/path/to/my-app for vulnerabilities that matter and explain the top one."
- "Check the Zero-Day Hat feed status, then scan /absolute/path/to/my-app and list only surfaced findings."
- "Propose a fix for the most serious finding in /absolute/path/to/my-app. Do not change any files."

For a recurring check (daily feed check, scan, report, propose fixes for your approval) there is an
[agent skill](../skills/zero-day-hat/SKILL.md).

## 8. Run it in CI

This is a sketch, not an official action. It fails the build when a scan surfaces something (exit code 1).

```yaml
name: zero-day-hat
on:
  pull_request:
  schedule:
    - cron: "17 6 * * *"
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          path: app
      - uses: actions/checkout@v7
        with:
          repository: exponen-agi/zero-day-hat
          path: zero-day-hat
      - uses: actions/setup-node@v7
        with:
          node-version: 22.22.2
      - run: npm ci
        working-directory: zero-day-hat
      # Exit code 1 (something surfaced) fails the job. Exit code 2 (nothing checked, or an error) does too.
      - run: node zero-day-hat/packages/cli/src/cli.ts scan "$GITHUB_WORKSPACE/app"
```

Check out your project into its own folder (`app` here) and scan only that folder. If you scan the whole
workspace, the scan also reads Zero-Day Hat's own `package-lock.json` and reports its findings as yours.

The YAML above parses, and its scan step was run locally with the same
folder layout. It has not been run on GitHub Actions.

## 9. Troubleshooting

| Problem | Cause and fix |
| :-- | :-- |
| `zdh: Unknown option '--help'` and exit code 2 | There is no `--help`. The usage text printed after the error is the help |
| `zdh: nothing was checked: no dependency of a supported ecosystem (npm, PyPI) was read under ...`, exit code 2 | No lockfile the tool reads is in that folder tree, or none could be read. The warnings above it say which. For npm, run `npm install --package-lock-only`. `yarn.lock` and `pnpm-lock.yaml` are not supported |
| `zdh: OSV advisories for npm package lodash: offline and no cached copy` | `--offline` with an empty cache. Run the scan once online first |
| `feed-update` says `returned HTTP 404` | `latest` found no full release: every release so far is a pre-release. Use `--tag v0.0.1-rc3`, or the `--from-dir` steps in [section 6](#6-add-the-signed-feed) |
| A scan shows Zero-Day Hat's own packages, such as `cross-spawn` | You scanned the checkout, often with `npm run zdh -- scan .`. Pass the absolute path of your project |
| `zdh: finding <id> is not in the last scan of this repository` | `explain` and `propose-fix` need a scan of the same path first, and the exact ID that scan printed |
| `warning: feed 0.0.1-rc3 is ... hours old, older than the configured maximum of 48 hours` | The feed is still used. The warning says no newer release was imported. Change the limit with `--max-feed-age-hours N` |
| A new advisory does not show up | OSV answers are cached for 24 hours. Delete the `osv` folder inside the cache folder (see [section 5](#5-scan-your-own-project)) and scan again |
| `warning: PYSEC-... and GHSA-... describe the same vulnerability ...: reported once as GHSA-...` | OSV publishes many Python vulnerabilities under a GHSA ID and a PYSEC ID. They are reported once, and the other ID is listed in the aliases. `explain` and `propose-fix` accept either ID |

## 10. Next steps

- [What works today](../README.md#what-works-today) and what is planned.
- [Technical design](architecture.md): components, data flow and trust boundaries.
- [Filtering pipeline](filtering-pipeline.md): the exact rule each step uses.
- [Glossary](glossary.md): every term in plain words.
- [Security policy](../SECURITY.md): how to report a vulnerability in Zero-Day Hat.
