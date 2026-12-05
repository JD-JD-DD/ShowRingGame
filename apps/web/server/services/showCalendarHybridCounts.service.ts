import type { PrismaClient } from "@prisma/client";
import { visibleShowResultWhere } from "./showResultsVisibility";

/** Existing summaries cannot prove their snapshot observed final publication. */
export async function getHybridCalendarCounts(args: {
  client: Pick<PrismaClient, "showDay">;
  days: { id: string; status: string; cluster: { status: string } }[];
}) {
  const days = args.days.filter((day) => day.cluster.status === "COMPLETE" && (day.status === "RESULTS_PUBLISHED" || day.status === "CANCELLED"));
  const counts = new Map<string, { showResults: number }>();
  const started = Date.now();
  if (days.length) {
    const live = await args.client.showDay.findMany({
      where: { id: { in: days.map((day) => day.id) } },
      select: { id: true, _count: { select: { showResults: { where: visibleShowResultWhere } } } },
    });
    for (const day of live) counts.set(day.id, day._count);
    if (live.length !== days.length) throw new Error("A displayed ShowDay disappeared while reading calendar counts.");
  }
  return { counts, liveCountDays: days.length, liveCountQueryMs: Date.now() - started };
}
