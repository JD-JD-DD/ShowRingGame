# ShowDay calendar count population

This legacy manually invoked operation prepares replaceable calendar counts from stored ShowEntry and ShowResult records. The calendar no longer consumes these summaries and scheduled refresh is disconnected; do not run population for the calendar until a verified final-snapshot design is implemented. It does not modify competition facts or change the calendar reader. Apply the additive summary-table migration through the normal reviewed deployment process before using it. Confirm the target database explicitly; never put credentials in commands, logs, or committed files. Use a standalone direct PostgreSQL URL at Read Committed in the process environment as `SHOWRING_SUMMARY_DATABASE_URL`; the script never falls back to `DATABASE_URL` for its client.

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

Before enabling a future summary reader, treat all summaries written by the old unfiltered result-count calculation as unsafe, regardless of age. After deploying the corrected refresh service, disable scheduled and manual summary writers and drain all older invocations; then, under the normal reviewed database procedure, delete the derived summary rows only. The reader must use live fallback for missing summaries. Repopulate in bounded batches with the corrected service or allow the approved scheduled refresh to do so after it is enabled. The existing population command selects only missing rows and cannot correct old rows by itself. Do not delete competition records.

## Current calendar behavior

The calendar does not read existing summaries and the publication job no longer invokes scheduled summary refresh. `SHOW_CALENDAR_SUMMARY_READ_ENABLED` and `SHOW_CALENDAR_SUMMARY_REFRESH_ENABLED` therefore have no effect on these paths. Existing rows and the manual tool are retained. Do not run the population tool for this calendar: its snapshot timestamp does not prove the summary observed final publication.

The calendar obtains current entry and publication-aware result existence independently. It displays no numerical entry or result totals and does not aggregate them for presentation; partial results remain accessible. The former completed-count timing metrics are no longer emitted.
