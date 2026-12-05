import { Prisma, type PrismaClient } from "@prisma/client";
import { getShowDayEntryAvailability } from "./showAvailability.service";
import { refreshShowDayCalendarCountSummary, type ShowDayCalendarCountRefreshOutcome } from "./showDayCalendarCountSummary.service";

export const SCHEDULED_CALENDAR_REFRESH_BATCH_SIZE = 5;
export const SCHEDULED_CALENDAR_REFRESH_MAX_BATCH_SIZE = 5;
const MINUTE = 60_000;
const candidateSelect = Prisma.validator<Prisma.ShowDaySelect>()({
  id: true, status: true, scheduledEpoch: true,
  cluster: { select: { id: true, year: true, status: true, entryOpenEpoch: true, entryCloseEpoch: true } },
  calendarCountSummary: { select: { calculatedAt: true } },
});
type Candidate = Prisma.ShowDayGetPayload<{ select: typeof candidateSelect }>;
type Client = Pick<PrismaClient, "showDay" | "$queryRaw">;

export function calendarSummaryMaxAgeMs(day: Pick<Candidate, "status" | "scheduledEpoch" | "cluster">, currentEpoch: number): number {
  if (day.status === "RESULTS_PUBLISHED") return 24 * 60 * MINUTE;
  if (day.status === "CANCELLED") return 60 * MINUTE;
  if (day.status === "JUDGING") return MINUTE;
  const availability = getShowDayEntryAvailability({ cluster: day.cluster, showDay: day, currentEpoch });
  if (availability.entryStatus === "CANCELLED") return 60 * MINUTE;
  if (availability.entryStatus === "NOT_OPEN") return 15 * MINUTE;
  if (availability.entryStatus === "OPEN" || availability.entryStatus === "JUDGING") return MINUTE;
  return 2 * MINUTE;
}

/** Rotating indexed-ID seek; best effort, not a durable cursor or fairness guarantee. */
export function calendarSummaryRotationPivot(nowMs: number): string {
  const minutesPerDay = 24 * 60;
  const minuteSlot = Math.floor(nowMs / MINUTE) % minutesPerDay;
  const lookbackMs = Math.floor(minuteSlot * (5 * 365 * 24 * 60 * MINUTE) / minutesPerDay);
  return `c${Math.max(0, nowMs - lookbackMs).toString(36).padStart(8, "0")}`;
}

export async function runScheduledCalendarCountRefresh(args: {
  client: Client;
  currentEpoch: number;
  affectedDayIds: readonly string[];
  now?: Date;
  deadlineMs?: number;
  batchSize?: number;
  refresh?: (id: string) => Promise<ShowDayCalendarCountRefreshOutcome>;
}) {
  const started = Date.now();
  const now = args.now ?? new Date();
  const batchSize = args.batchSize ?? SCHEDULED_CALENDAR_REFRESH_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > SCHEDULED_CALENDAR_REFRESH_MAX_BATCH_SIZE) throw new Error("Invalid calendar refresh batch size.");
  const summary = { daysSelected: 0, missingSelected: 0, expiredSelected: 0, affectedSelected: 0, published: 0, superseded: 0, missingDays: 0, failures: 0, elapsedMs: 0, remainingBacklog: null as number | null, stoppedForBudget: false };
  const selected: Candidate[] = [];
  const selectedIds = new Set<string>();
  const affectedIds = [...new Set(args.affectedDayIds)].slice(0, 24);
  const budgetSpent = () => args.deadlineMs !== undefined && Date.now() >= args.deadlineMs;
  const due = (day: Candidate) => !day.calendarCountSummary || now.getTime() - day.calendarCountSummary.calculatedAt.getTime() >= calendarSummaryMaxAgeMs(day, args.currentEpoch);
  const choose = (day: Candidate, affected: boolean) => {
    if (selected.length >= batchSize || selectedIds.has(day.id) || (!affected && !due(day))) return;
    selected.push(day); selectedIds.add(day.id); summary.daysSelected += 1;
    if (!day.calendarCountSummary) summary.missingSelected += 1;
    else if (due(day)) summary.expiredSelected += 1;
    if (affected) summary.affectedSelected += 1;
  };
  // Reserve up to one slot for work performed by the canonical job.
  if (affectedIds.length && !budgetSpent()) {
    const affected = await args.client.showDay.findMany({ where: { id: { in: affectedIds } }, select: candidateSelect, orderBy: { id: "asc" }, take: 1 });
    if (affected[0]) choose(affected[0], true);
  }
  const pivot = calendarSummaryRotationPivot(now.getTime());
  const oldEnough = new Date(now.getTime() - MINUTE);
  const scan = async (terminal: boolean, slots: number) => {
    if (slots <= 0 || selected.length >= batchSize || budgetSpent()) return;
    const base: Prisma.ShowDayWhereInput = {
      status: terminal ? { in: ["RESULTS_PUBLISHED", "CANCELLED"] } : { notIn: ["RESULTS_PUBLISHED", "CANCELLED"] },
      OR: [{ calendarCountSummary: null }, { calendarCountSummary: { is: { calculatedAt: { lte: oldEnough } } } }],
      id: { notIn: [...selectedIds] },
    };
    // Fetch only a small candidate window; candidates outside their individual
    // freshness interval are skipped, never refreshed merely for being scanned.
    const seek = async (after: boolean) => args.client.showDay.findMany({
      where: { AND: [base, { id: after ? { gte: pivot } : { lt: pivot } }] },
      select: candidateSelect, orderBy: { id: "asc" }, take: 10,
    });
    const first = await seek(true);
    const candidates = first.length < 10 && !budgetSpent() ? [...first, ...await seek(false)] : first;
    let added = 0;
    for (const day of candidates) {
      const before = selected.length;
      choose(day, false);
      if (selected.length > before && ++added >= slots) break;
    }
  };
  const remaining = batchSize - selected.length;
  const historicalSlots = Math.floor(remaining / 2);
  await scan(false, remaining - historicalSlots);
  await scan(true, historicalSlots);
  const refresh = args.refresh ?? ((id: string) => refreshShowDayCalendarCountSummary({ client: args.client, showDayId: id }));
  for (const day of selected) {
    if (budgetSpent()) { summary.stoppedForBudget = true; break; }
    try {
      const outcome = await refresh(day.id);
      if (outcome === "PUBLISHED") summary.published += 1;
      else if (outcome === "SUPERSEDED") summary.superseded += 1;
      else summary.missingDays += 1;
    } catch {
      summary.failures += 1;
    }
  }
  if (budgetSpent()) summary.stoppedForBudget = true;
  summary.elapsedMs = Date.now() - started;
  return summary;
}

/** Selection failures, like individual refresh failures, are non-fatal to the caller. */
export async function safelyRunScheduledCalendarCountRefresh(
  args: Parameters<typeof runScheduledCalendarCountRefresh>[0],
  run = runScheduledCalendarCountRefresh
) {
  const started = Date.now();
  try {
    return { result: await run(args), errorName: null, elapsedMs: Date.now() - started };
  } catch (error) {
    return { result: null, errorName: error instanceof Error ? error.name : "UnknownError", elapsedMs: Date.now() - started };
  }
}
