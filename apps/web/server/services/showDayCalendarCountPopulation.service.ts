import { Prisma, type PrismaClient } from "@prisma/client";
import { SHOW_INSTANCE_GENERATION_HORIZON_HOURS, SHOW_WEEK_HOURS, SHOW_YEAR_HOURS } from "@showring/rules";
import { refreshShowDayCalendarCountSummary, type ShowDayCalendarCountRefreshOutcome } from "./showDayCalendarCountSummary.service";

export const DEFAULT_CALENDAR_COUNT_POPULATION_BATCH_SIZE = 10;
export const MAX_CALENDAR_COUNT_POPULATION_BATCH_SIZE = 50;

type PopulationClient = Pick<PrismaClient, "showDay" | "$queryRaw">;

/** One bounded, sequential pass; caller owns and explicitly selects the database. */
export async function populateShowDayCalendarCountSummaries(args: {
  client: PopulationClient;
  currentEpoch: number;
  mode: "inspect" | "apply";
  batchSize?: number;
  refresh?: (showDayId: string) => Promise<ShowDayCalendarCountRefreshOutcome>;
}) {
  const startedAt = Date.now();
  const batchSize = args.batchSize ?? DEFAULT_CALENDAR_COUNT_POPULATION_BATCH_SIZE;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > MAX_CALENDAR_COUNT_POPULATION_BATCH_SIZE) {
    throw new Error(`Batch size must be an integer from 1 to ${MAX_CALENDAR_COUNT_POPULATION_BATCH_SIZE}.`);
  }
  if (!Number.isSafeInteger(args.currentEpoch) || args.currentEpoch < 0) throw new Error("A valid current epoch is required.");
  if (args.mode !== "inspect" && args.mode !== "apply") throw new Error("Invalid population mode.");

  const window: Prisma.ShowClusterWhereInput = {
    startEpoch: { lte: args.currentEpoch + SHOW_INSTANCE_GENERATION_HORIZON_HOURS + SHOW_WEEK_HOURS },
    endEpoch: { gte: Math.floor(args.currentEpoch / SHOW_YEAR_HOURS) * SHOW_YEAR_HOURS },
  };
  const missing: Prisma.ShowDayWhereInput = { calendarCountSummary: null };
  const inWindow = await args.client.showDay.findMany({
    where: { ...missing, cluster: window },
    select: { id: true }, orderBy: [{ scheduledEpoch: "asc" }, { id: "asc" }], take: batchSize,
  });
  const outsideWindow = inWindow.length < batchSize ? await args.client.showDay.findMany({
    where: { ...missing, NOT: { cluster: window } },
    select: { id: true }, orderBy: [{ scheduledEpoch: "asc" }, { id: "asc" }], take: batchSize - inWindow.length,
  }) : [];
  const selected = [...inWindow, ...outsideWindow];
  let published = 0;
  let superseded = 0;
  let missingDays = 0;
  let failed = 0;
  let alreadyPresent = 0;

  if (args.mode === "apply") {
    const refresh = args.refresh ?? ((showDayId: string) => refreshShowDayCalendarCountSummary({ client: args.client, showDayId }));
    for (const day of selected) {
      try {
        const current = await args.client.showDay.findUnique({
          where: { id: day.id }, select: { calendarCountSummary: { select: { showDayId: true } } },
        });
        if (!current) { missingDays += 1; continue; }
        if (current.calendarCountSummary) { alreadyPresent += 1; continue; }
        const outcome = await refresh(day.id);
        if (outcome === "PUBLISHED") published += 1;
        else if (outcome === "SUPERSEDED") superseded += 1;
        else missingDays += 1;
      } catch {
        failed += 1;
      }
    }
  }

  const remainingUnpopulatedDays = await args.client.showDay.count({ where: missing });
  return {
    mode: args.mode, daysSelected: selected.length, prioritizedDaysSelected: inWindow.length,
    summariesPublished: published, summariesSuperseded: superseded, missingDays,
    failedRefreshes: failed, alreadyPresent, remainingUnpopulatedDays,
    elapsedMs: Date.now() - startedAt,
  };
}
