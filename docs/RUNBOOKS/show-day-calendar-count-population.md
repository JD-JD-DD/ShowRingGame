# ShowDay calendar count population

This manually invoked operation prepares replaceable calendar counts from stored ShowEntry and ShowResult records. It does not modify competition facts or change the calendar reader. Apply the additive summary-table migration through the normal reviewed deployment process before using it. Confirm the target database explicitly; never put credentials in commands, logs, or committed files. Use a standalone direct PostgreSQL URL at Read Committed in the process environment as `SHOWRING_SUMMARY_DATABASE_URL`; the script never falls back to `DATABASE_URL` for its client.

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

## Optional scheduled refresh

The existing authorized publish-results job can run a best-effort refresh after canonical work, only when `SHOW_CALENDAR_SUMMARY_REFRESH_ENABLED=true`; it is disabled by default. Do not enable it until the migration and refresh SQL have been verified against a safe database and the deployment's connection and runtime settings reviewed. It does not enable the calendar reader.

One pass selects at most five days: up to one recently affected day, with the remaining slots split between unfinished and published/cancelled days. Bounded indexed-ID seeks rotate a time-derived pivot; they do not randomly sort the full calendar. This rotation is best-effort: gaps, dense ID ranges, persistent failures, and competing runs can delay or starve days. A scan prefilters at one minute, then checks the applicable maximum age: future 15 minutes, open 1 minute, closed or paused 2 minutes, judging 1 minute, published 24 hours, cancelled 1 hour. Affected days may refresh sooner. Missing days are eligible. Freshness uses current day state and canonical entry availability, not a stale schedule status alone.

Refreshes are sequential and outside judging transactions. The pass checks a five-second soft deadline and leaves a 15-second margin against the existing job budget, but an individual database query cannot be cancelled by that deadline and may run longer. Failures are isolated from the canonical job. Logs named `show calendar summary refresh` report selected, missing, expired, affected, published, superseded, missing-day and failure counts, elapsed time and budget stops; backlog is `null` because an expensive exact count is not performed. Selection/query errors are separately logged. No automatic test or deployment enables the flag.

## Optional calendar reader

`SHOW_CALENDAR_SUMMARY_READ_ENABLED=true` enables the hybrid reader independently of scheduled refresh; it defaults off. Do not enable it until the pre-visibility summaries have been verified absent or reset as described above, older writers have drained, the schema and corrected refresh have been deployed, and the refresh SQL and reader have been validated against a disposable PostgreSQL database. Verify the deployment's runtime and connection settings. No player request writes summaries.

The reader accepts nonnegative integer counts with a valid, non-future timestamp younger than the current day-state limit: scheduled 15 minutes, open 1 minute, closed or paused 2 minutes, judging 1 minute, published 24 hours, cancelled 1 hour. Missing, expired, invalid, or future summaries use a bounded set-based live count query; a summary-query failure falls back for all displayed days. Positive result summaries for unfinished or cancelled days also use live counts because current block visibility may differ. Current entry and result existence are checked independently of summaries. Staleness is informational and never authorizes gameplay.

The `shows page timing` log reports displayed days, `summaryHits`, `liveFallbackDays`, `missingSummaries`, `expiredSummaries`, `invalidSummaries`, `visibilityFallbackDays`, `summaryRetrievalFailed`, `summaryRetrievalMs`, `liveFallbackQueryMs`, and cluster, badge, availability and total durations. Summary and fallback metrics are zero when the reader is disabled. Count freshness is best effort; the scheduled refresh is separately controlled and may leave days requiring live fallback.
