# ShowDay calendar count population

This manually invoked operation prepares replaceable calendar counts from stored ShowEntry and ShowResult records. It does not modify competition facts, run automatically, or change the calendar reader. Apply the additive summary-table migration through the normal reviewed deployment process before using it. Confirm the target database explicitly; never put credentials in commands, logs, or committed files. Use a standalone direct PostgreSQL URL at Read Committed in the process environment as `SHOWRING_SUMMARY_DATABASE_URL`; the script never falls back to `DATABASE_URL` for its client.

From `apps/web`, inspect without writes:

```powershell
..\..\node_modules\.bin\tsx.cmd scripts\populateShowDayCalendarCountSummaries.ts
```

After independently verifying the intended target, explicitly populate one batch:

```powershell
..\..\node_modules\.bin\tsx.cmd scripts\populateShowDayCalendarCountSummaries.ts --apply --batch-size=10
```

The default is 10 and the allowed range is 1–50. Days missing summaries in the calendar cluster window are selected first, followed by other missing days; each selection is ordered by scheduled epoch and ID. A pass refreshes sequentially and rechecks that each summary is still missing. Concurrent population or refresh between that check and the refresh statement can still cause a summary to be recalculated; there is no claim or cross-transaction exclusion. Retry individual failures by running another pass. Existing successful summaries are excluded on the next selection; persistently failing early days can prevent later days from being selected, so investigate failures rather than repeatedly retrying indefinitely.

The JSON result reports mode, `daysSelected`, `prioritizedDaysSelected`, `summariesPublished`, `summariesSuperseded`, `missingDays`, `failedRefreshes`, `alreadyPresent`, `remainingUnpopulatedDays`, and `elapsedMs`. Inspect mode counts the current backlog without writes; apply exits nonzero if a refresh fails. Counts are observations, not an atomic global snapshot, and concurrent runs may change them. A count-query or connection failure can stop the invocation; completed per-day writes remain committed. The existing refresh service's timestamp ordering and PostgreSQL concurrency have not been validated against a disposable database; do not treat this tool as a publication or historical-integrity guarantee. ARCH-DEBT-008 remains open.
