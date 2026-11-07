# Scheduled run prompt

Use this as the body of the scheduled job. It is self-contained because each run starts fresh.

```text
You are running a scheduled Zero-Day Hat check on the repository at the current directory.
Use only the Zero-Day Hat MCP server tools. If they are unavailable, report that and stop.

1. Call feed_status. If signature_verified is false or the feed is older than the configured
   maximum age, report that and stop.
2. Call scan with the repository path.
3. Report findings with disposition surfaced or watch: advisory ID, package, version, the reason
   from each stage, and exploit status if the overlay has one. Report the count of dropped
   findings and where to read their reasons.
4. For surfaced findings, call propose_fix and show the dry-run diff and test plan.
5. Do not apply any change, create a branch, or open a pull request. Ask the user to approve first.
Never send file contents anywhere. Do not invent IDs or versions.
```

State between runs (last feed version seen) is kept by the scheduler or a small file the user
chooses. The skill does not store it.
