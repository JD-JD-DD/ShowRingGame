import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { calendarSummaryMaxAgeMs, calendarSummaryRotationPivot, runScheduledCalendarCountRefresh, safelyRunScheduledCalendarCountRefresh } from "../server/services/showDayCalendarScheduledRefresh.service";

async function run() {
  const now = new Date("2026-12-05T12:00:00Z");
  const pivot = calendarSummaryRotationPivot(now.getTime());
  const cluster = { id: "regular", year: 20, status: "OPEN", entryOpenEpoch: 100, entryCloseEpoch: 200 };
  const makeDay = (id: string, status: string, ageMinutes: number | null, overrides = {}) => ({
    id: pivot + id, status, scheduledEpoch: 300, cluster,
    calendarCountSummary: ageMinutes === null ? null : { calculatedAt: new Date(now.getTime() - ageMinutes * 60_000) },
    ...overrides,
  });
  const future = makeDay("future", "SCHEDULED", 2, { cluster: { ...cluster, entryOpenEpoch: 200 } });
  const open = makeDay("open", "ENTRY_OPEN", 1);
  const closed = makeDay("closed", "ENTRY_LOCKED", 2, { cluster: { ...cluster, entryCloseEpoch: 120 } });
  const judging = makeDay("judging", "JUDGING", null);
  const published = makeDay("published", "RESULTS_PUBLISHED", null);
  const cancelled = makeDay("cancelled", "CANCELLED", 61);
  assert.deepEqual([future, open, closed, judging, published, cancelled].map((day) => calendarSummaryMaxAgeMs(day as never, 150)), [900_000, 60_000, 120_000, 60_000, 86_400_000, 3_600_000]);
  assert.notEqual(calendarSummaryRotationPivot(now.getTime()), calendarSummaryRotationPivot(now.getTime() + 60_000));

  const affected = makeDay("affected", "JUDGING", 0);
  const days = [affected, future, open, closed, judging, published, cancelled];
  const calls: number[] = [];
  const client = { showDay: { findMany: async (query: { where: { id?: { in: string[] }; AND?: Array<{ status?: { in?: string[]; notIn?: string[] }; id?: { gte?: string; lt?: string } }> }; take: number }) => {
    calls.push(query.take);
    if (query.where.id?.in) return days.filter((day) => query.where.id!.in.includes(day.id)).slice(0, query.take);
    const base = query.where.AND![0];
    const range = query.where.AND![1].id!;
    return days.filter((day) => (base.status?.in ? base.status.in.includes(day.status) : !base.status!.notIn!.includes(day.status))
      && (!day.calendarCountSummary || day.calendarCountSummary.calculatedAt.getTime() <= now.getTime() - 60_000)
      && (range.gte ? day.id >= range.gte : day.id < range.lt!)).sort((a, b) => a.id.localeCompare(b.id)).slice(0, query.take);
  } } } as unknown as PrismaClient;
  let inFlight = 0;
  const refreshed: string[] = [];
  const result = await runScheduledCalendarCountRefresh({ client, currentEpoch: 150, now, affectedDayIds: [affected.id, affected.id], refresh: async (id) => {
    inFlight += 1; assert.equal(inFlight, 1); refreshed.push(id); await Promise.resolve(); inFlight -= 1;
    if (id === judging.id) throw new Error("failure");
    return id === published.id ? "SUPERSEDED" : "PUBLISHED";
  } });
  assert.ok(result.daysSelected <= 5);
  assert.equal(result.affectedSelected, 1);
  assert.ok(refreshed.includes(affected.id));
  assert.ok(!refreshed.includes(future.id), "fresh future days are skipped");
  assert.ok(refreshed.some((id) => id === published.id || id === cancelled.id), "terminal capacity is reserved");
  assert.equal(result.failures, 1);
  assert.ok(calls.every((take) => take <= 10));
  const budget = await runScheduledCalendarCountRefresh({ client, currentEpoch: 150, now, affectedDayIds: [], deadlineMs: 0, refresh: async () => { throw new Error("unexpected"); } });
  assert.equal(budget.stoppedForBudget, true);
  await assert.rejects(runScheduledCalendarCountRefresh({ client, currentEpoch: 150, now, affectedDayIds: [], batchSize: 6 }), /batch size/);
  const isolated = await safelyRunScheduledCalendarCountRefresh({ client, currentEpoch: 150, now, affectedDayIds: [] }, async () => { throw new Error("selection unavailable"); });
  assert.equal(isolated.result, null);
  assert.equal(isolated.errorName, "Error");

  const job = readFileSync(resolve(process.cwd(), "server/services/publishShowResultsJob.service.ts"), "utf8");
  assert.match(job, /process\.env\.SHOW_CALENDAR_SUMMARY_REFRESH_ENABLED === "true"/);
  assert.ok(job.indexOf("safelyRunScheduledCalendarCountRefresh({") > job.indexOf("const annualScheduleResume ="));
  assert.match(job, /show calendar summary refresh failed/);
  console.log("Scheduled ShowDay calendar refresh mocked checks passed.");
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
