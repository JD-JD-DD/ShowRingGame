import type { PrismaClient } from "@prisma/client";
import { calendarSummaryMaxAgeMs } from "./showDayCalendarScheduledRefresh.service";
import { visibleShowResultWhere } from "./showResultsVisibility";

type Day = Parameters<typeof calendarSummaryMaxAgeMs>[0] & { id: string };
type Counts = { showEntries: number; showResults: number };
type Client = Pick<PrismaClient, "showDay" | "showDayCalendarCountSummary">;

/** Informational counts only. Positive counts on unfinished days are live:
 * block publication may have changed since a summary was calculated. */
export async function getHybridCalendarCounts(args: {
  client: Client; days: Day[]; currentEpoch: number; now?: Date;
}) {
  const metrics = { summaryHits: 0, liveFallbackDays: 0, missingSummaries: 0, expiredSummaries: 0, invalidSummaries: 0, visibilityFallbackDays: 0, summaryRetrievalMs: 0, liveFallbackQueryMs: 0, summaryRetrievalFailed: false };
  const counts = new Map<string, Counts>();
  if (!args.days.length) return { counts, metrics };
  const ids = args.days.map((day) => day.id);
  const now = (args.now ?? new Date()).getTime();
  let summaries: Awaited<ReturnType<Client["showDayCalendarCountSummary"]["findMany"]>> = [];
  const start = Date.now();
  try {
    summaries = await args.client.showDayCalendarCountSummary.findMany({ where: { showDayId: { in: ids } } });
  } catch {
    metrics.summaryRetrievalFailed = true;
  } finally { metrics.summaryRetrievalMs = Date.now() - start; }
  const byId = new Map(summaries.map((summary) => [summary.showDayId, summary]));
  const fallback: string[] = [];
  for (const day of args.days) {
    const summary = byId.get(day.id);
    if (metrics.summaryRetrievalFailed) { fallback.push(day.id); continue; }
    if (!summary) { metrics.missingSummaries++; fallback.push(day.id); continue; }
    const calculatedAt = summary.calculatedAt instanceof Date ? summary.calculatedAt.getTime() : NaN;
    if (!Number.isFinite(calculatedAt) || calculatedAt > now || !Number.isSafeInteger(summary.qualifyingEntryCount) || summary.qualifyingEntryCount < 0 || !Number.isSafeInteger(summary.resultCount) || summary.resultCount < 0) {
      metrics.invalidSummaries++; fallback.push(day.id); continue;
    }
    if (now - calculatedAt >= calendarSummaryMaxAgeMs(day, args.currentEpoch)) {
      metrics.expiredSummaries++; fallback.push(day.id); continue;
    }
    if (day.status !== "RESULTS_PUBLISHED" && summary.resultCount > 0) {
      metrics.visibilityFallbackDays++; fallback.push(day.id); continue;
    }
    counts.set(day.id, { showEntries: summary.qualifyingEntryCount, showResults: summary.resultCount });
    metrics.summaryHits++;
  }
  metrics.liveFallbackDays = fallback.length;
  if (fallback.length) {
    const fallbackStart = Date.now();
    try {
      const live = await args.client.showDay.findMany({
        where: { id: { in: fallback } },
        select: { id: true, _count: { select: {
          showEntries: { where: { entryStatus: { in: ["ENTERED", "JUDGED"] } } },
          showResults: { where: visibleShowResultWhere },
        } } },
      });
      for (const day of live) counts.set(day.id, day._count);
      if (live.length !== fallback.length) throw new Error("A displayed ShowDay disappeared while reading calendar counts.");
    } finally { metrics.liveFallbackQueryMs = Date.now() - fallbackStart; }
  }
  return { counts, metrics };
}
