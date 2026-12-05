import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { getHybridCalendarCounts } from "../server/services/showCalendarHybridCounts.service";
import { calendarSummaryMaxAgeMs } from "../server/services/showDayCalendarScheduledRefresh.service";
import { visibleShowResultWhere } from "../server/services/showResultsVisibility";

async function run() {
  const now = new Date("2026-01-01T12:00:00Z");
  const cluster = { id: "cluster", year: 20, status: "OPEN" as const, entryOpenEpoch: 100, entryCloseEpoch: 200 };
  const makeDay = (id: string, status: "SCHEDULED" | "JUDGING" | "CANCELLED" | "RESULTS_PUBLISHED") => ({ id, status, scheduledEpoch: 250, cluster });
  const days = [makeDay("final", "RESULTS_PUBLISHED"), makeDay("partial", "JUDGING"), makeDay("empty", "SCHEDULED"), makeDay("cancelled", "CANCELLED"), makeDay("missing", "SCHEDULED"), makeDay("expired", "SCHEDULED"), makeDay("invalid", "SCHEDULED"), makeDay("future", "SCHEDULED")];
  const summary = (showDayId: string, resultCount: number, calculatedAt = now, qualifyingEntryCount = 3) => ({ showDayId, resultCount, calculatedAt, qualifyingEntryCount });
  const summaries = [summary("final", 5), summary("partial", 4), summary("empty", 0, now, 0), summary("cancelled", 2), summary("expired", 0, new Date(now.getTime() - 61_000)), summary("invalid", -1), summary("future", 0, new Date(now.getTime() + 1))];
  const calls: string[][] = [];
  let fail = false;
  let summaryQueries = 0;
  const client = {
    showDayCalendarCountSummary: { findMany: async () => { summaryQueries++; if (fail) throw new Error("unavailable"); return summaries; } },
    showDay: { findMany: async (query: { where: { id: { in: string[] } }; select: { _count: { select: { showResults: { where: unknown } } } } }) => {
      calls.push(query.where.id.in);
      assert.deepEqual(query.select._count.select.showResults.where, visibleShowResultWhere);
      return query.where.id.in.map((id) => ({ id, _count: { showEntries: 7, showResults: id === "partial" ? 2 : 0 } }));
    } },
  } as unknown as PrismaClient;
  const result = await getHybridCalendarCounts({ client, days, currentEpoch: 150, now });
  assert.deepEqual(result.counts.get("final"), { showEntries: 3, showResults: 5 });
  assert.deepEqual(result.counts.get("empty"), { showEntries: 0, showResults: 0 });
  assert.deepEqual(result.counts.get("partial"), { showEntries: 7, showResults: 2 });
  assert.equal(result.metrics.summaryHits, 2);
  assert.equal(result.metrics.liveFallbackDays, 6);
  assert.equal(result.metrics.visibilityFallbackDays, 2);
  assert.equal(result.metrics.missingSummaries, 1);
  assert.equal(result.metrics.expiredSummaries, 1);
  assert.equal(result.metrics.invalidSummaries, 2);
  assert.equal(calls.length, 1, "one set-based fallback query");
  assert.deepEqual(calls[0], ["partial", "cancelled", "missing", "expired", "invalid", "future"]);
  assert.equal(calendarSummaryMaxAgeMs(days[2], 50), 15 * 60_000);
  assert.equal(calendarSummaryMaxAgeMs(days[2], 150), 60_000);
  assert.equal(calendarSummaryMaxAgeMs(days[2], 210), 2 * 60_000);
  assert.equal(calendarSummaryMaxAgeMs(days[1], 150), 60_000);
  assert.equal(calendarSummaryMaxAgeMs(days[0], 150), 24 * 60 * 60_000);
  assert.equal(calendarSummaryMaxAgeMs(days[3], 150), 60 * 60_000);
  const hitsOnly = await getHybridCalendarCounts({ client, days: [days[0], days[2]], currentEpoch: 150, now });
  assert.equal(hitsOnly.metrics.summaryHits, 2);
  assert.equal(hitsOnly.metrics.liveFallbackDays, 0);
  assert.equal(calls.length, 1, "all usable summaries require no live count query");
  const beforeOpening = await getHybridCalendarCounts({ client, days: [days[5]], currentEpoch: 50, now });
  assert.equal(beforeOpening.metrics.summaryHits, 1, "the same summary is fresh before entries open");
  const afterOpening = await getHybridCalendarCounts({ client, days: [days[5]], currentEpoch: 150, now });
  assert.equal(afterOpening.metrics.expiredSummaries, 1, "opening changes the applicable maximum age");
  calls.length = 0;
  fail = true;
  const recovered = await getHybridCalendarCounts({ client, days, currentEpoch: 150, now });
  assert.equal(recovered.metrics.summaryRetrievalFailed, true);
  assert.equal(recovered.metrics.liveFallbackDays, days.length);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], days.map((day) => day.id));
  const noDays = await getHybridCalendarCounts({ client, days: [], currentEpoch: 150, now });
  assert.equal(noDays.counts.size, 0);
  assert.equal(summaryQueries, 5);
  const page = readFileSync(resolve(process.cwd(), "app/shows/page.tsx"), "utf8");
  assert.match(page, /SHOW_CALENDAR_SUMMARY_READ_ENABLED === "true"/);
  assert.match(page, /_count: !summaryReadEnabled &&/);
  assert.match(page, /summaryReadEnabled \? await getHybridCalendarCounts/);
  assert.match(page, /showEntries: \{ some:/);
  assert.match(page, /showResults: \{ some: visibleShowResultWhere \}/);
  console.log("Hybrid calendar count mocked and source checks passed.");
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
