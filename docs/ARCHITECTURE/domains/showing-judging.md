# Showing and Judging Architecture

## Purpose

Maps the flow from deterministic show schedule through authoritative entry, judging, publication, awards, and historical views. Design meaning belongs in the [Master File](../../PRODUCT/master-file.md).

## Domain Boundary

**Owns:** show calendar/cluster/day records, entries, judging finalization, results and awards.  
**Consumes:** game time, dog/lifecycle eligibility, conditioning snapshots, breed/judge data, economy effects, title rules.  
**Exposes:** scheduled events, authoritative entry disposition, published results/awards, historical competition context.

See [domains.md](../domains.md) for the complete boundary map.

## Canonical Paths

- **Rules:** `packages/rules/eligibility/showEligibility.ts`; judging/title helpers in `packages/rules`.
- **Services:** `showSchedule.service.ts`, `showEntry.service.ts`, `judging.service.ts`.
- **ShowDay coordination primitive:** `showDayLock.service.ts:lockShowDaysInTransaction` locks existing ShowDay rows and reads their authoritative publication status through a caller-owned Prisma transaction. It is not yet wired into production writers.
- **Persistence:** `ShowCluster`, `ShowDay`, `ShowEntry`, `ShowResult`, `ShowAward`.
- **Primary mutation routes:** canonical show-entry creation and judging finalization services.
- **Scheduled progression:** show-schedule maintenance and finalization jobs.
- **Presentation/read models:** show, kennel, and dog result read models.

## Lifecycle / Flow

`schedule maintenance → ShowCluster / ShowDay → entry eligibility and quote → durable ShowEntry with captured context → judging disposition/finalization → ShowResult + ShowAward → title/history consumers`

Entry-time and judging-time checks are intentional variants: eligibility may change between submission and event finalization. Do not collapse them without an explicit rule change.

## Cross-Domain Dependencies

- **Upstream:** Calendar & Game Time; Dogs/Lifecycle; Conditioning; Breeds/Genetics; Economy/Ledger.
- **Downstream:** Championships/Titles/Prestige; dog and kennel history; notices/presentation.

## Historical / Persistence Invariants

Cluster identity, entries, captured context, published results, and awards are historical facts. Never rebuild or rerate published results because later rules, breed groups, ownership, or title state changes.

`ShowDayCalendarCountSummary` is replaceable, non-authoritative derived presentation data. `refreshShowDayCalendarCountSummary` calculates one requested day's qualifying entry and result counts in a single PostgreSQL statement and publishes only a newer statement timestamp. It requires a standalone Read Committed client. The publish-results job can run a bounded, best-effort refresh only behind an opt-in flag that defaults off. A separately disabled-by-default calendar reader can use fresh summaries with set-based live fallback; its activation requires the documented old-summary reset or verification. The migration does not populate summaries. See [ARCH-DEBT-008](../architecture-debt-register.md#arch-debt-008--finalized-show-publication-integrity-and-read-scale).

The Shows calendar keeps informational counts separate from live entry/result existence signals for status, routing and countdowns. Result availability uses a bounded, set-based existence query restricted to published judging blocks or finalized days. Calendar, summary refresh and directly linked results pages filter stored results to that same boundary; Group and Best in Show awards require final day publication. Finalized days retain visibility of legacy results without block associations. Summaries calculated before this visibility definition can contain unpublished counts and must be reset or refreshed before reader activation, regardless of age. A future summary reader must retain the live availability check. Summaries never establish mutation authority.

## ShowDay Transaction Coordination

`lockShowDaysInTransaction(tx, showDayIds)` is the narrow shared coordination primitive for a future ShowDay-scoped writer. It issues parameterized `SELECT ... FOR UPDATE` using the supplied transaction, returns `UNFINISHED`, `RESULTS_PUBLISHED`, or `MISSING` for each requested ID, and never creates its own transaction or applies a business rule. `UNFINISHED` means an existing day that is not `RESULTS_PUBLISHED`; its exact status remains available so callers retain cancellation and other business-rule authority.

For multiple days, IDs are deduplicated and acquired in ascending lexical ID order. A future writer must acquire this lock inside the same transaction as its eventual mutations and before locking or mutating ShowDay descendants (judging blocks, entries, results, or awards). The relative ordering against existing Dog, Kennel, and other non-ShowDay locks is not established by this primitive; Stage 6B integration must establish it per writer before adopting the helper. This stage deliberately leaves production writers unchanged and does not close ARCH-DEBT-008.

## Intentional Variants

- Show-entry checks are submission-time; judging rechecks are event-time.
- Player-facing visible categories are not raw genotype or judge calculation internals.
- Hidden entries become visible only through the publication flow.

## Known Architecture Debt

Review `ARCH-DEBT-006` before creating another dog/show read model. The current domain is a distributed read surface, not permission to create competing state authority.

## Implementation Guidance

1. Read the Show and Judging sections of the Master File.
2. Use canonical entry/judging paths; do not write results or awards from a second finalizer.
3. Preserve entry snapshots, audit context, and publication permanence.
4. Check point/title consumers when changing award semantics.
5. Add focused regression coverage for boundary, idempotency, and historical behavior.

## References

[Master File](../../PRODUCT/master-file.md) · [canonical rules](../canonical-rules.md) · [canonical services](../canonical-services.md) · [data ownership](../data-ownership.md) · [dependency map](../dependency-map.md) · [patterns](../cross-cutting-patterns.md)
