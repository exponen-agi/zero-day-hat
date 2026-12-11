# Scheduled run prompt

Use this as the body of the scheduled job. It is self-contained because each run starts fresh.

```text
You are running a scheduled Zero-Day Hat check on the repository at the current directory.
Use only the Zero-Day Hat MCP server tools. If they are unavailable, report that and stop.

1. Call feed_status. If signature_verified is false, report its failure and stop. If its
   warnings say the feed is older than the maximum age, report that and stop. In both cases add
   that the user installs or refreshes the feed with the CLI, `zdh feed-update` (or
   `zdh feed-update --from-dir <folder>`); you do not, and no tool does.
2. Call scan with path set to the repository path.
3. Report findings with disposition surfaced or watch: advisory ID, package, version, the reason
   from each stage, and the exploit status that explain_finding returns for the finding ID.
   If exploit_status.reviewed is false, say the status comes from an unreviewed draft.
   Report summary.dropped, and that scan returned the dropped findings with their reasons.
4. For surfaced findings, call propose_fix with the finding ID and the same path, and show the
   dry-run diff and test plan, or the mitigations when kind is none.
5. Do not apply any change, create a branch, or open a pull request. Ask the user to approve first.
Never send file contents anywhere. Do not invent IDs or versions.
```

State between runs (last feed version seen) is kept by the scheduler or a small file the user
chooses. The skill does not store it.
