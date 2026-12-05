import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { getHybridCalendarCounts } from "../server/services/showCalendarHybridCounts.service";
import { visibleShowResultWhere } from "../server/services/showResultsVisibility";

async function run() {
  const complete = { id: "c", year: 20, status: "COMPLETE", entryOpenEpoch: 100, entryCloseEpoch: 200 };
  const open = { ...complete, status: "OPEN" };
  const day = (id: string, status: "RESULTS_PUBLISHED" | "JUDGING" | "CANCELLED", cluster = complete) => ({ id, status, scheduledEpoch: 250, cluster });
  const days = [day("final", "RESULTS_PUBLISHED"), day("expired", "RESULTS_PUBLISHED"), day("cancelled", "CANCELLED"), day("partial", "JUDGING", open), day("open-final", "RESULTS_PUBLISHED", open)];
  const fallbackIds: string[][] = [];
  const client = {
    showDay: { findMany: async (q: { where: { id: { in: string[] } }; select: { _count: { select: { showResults: { where: unknown }; showEntries?: unknown } } } }) => {
      fallbackIds.push(q.where.id.in);
      assert.equal(q.select._count.select.showEntries, undefined);
      assert.deepEqual(q.select._count.select.showResults.where, visibleShowResultWhere);
      return q.where.id.in.map((id) => ({ id, _count: { showResults: id === "final" ? 5 : id === "cancelled" ? 1 : 2 } }));
    } },
  } as unknown as PrismaClient;
  const result = await getHybridCalendarCounts({ client, days });
  assert.deepEqual(fallbackIds[0], ["final", "expired", "cancelled"]);
  assert.deepEqual(result.counts.get("final"), { showResults: 5 });
  assert.deepEqual(result.counts.get("cancelled"), { showResults: 1 });
  assert.equal(result.counts.has("partial"), false);
  assert.equal(result.counts.has("open-final"), false);
  const noCompleted = await getHybridCalendarCounts({ client, days: [days[3], days[4]] });
  assert.equal(noCompleted.counts.size, 0);
  assert.equal(fallbackIds.length, 1);
  assert.equal(result.liveCountDays, 3);
  const page = readFileSync(resolve(process.cwd(), "app/shows/page.tsx"), "utf8");
  assert.doesNotMatch(page, /showEntries:\s*\{\s*where:/);
  assert.doesNotMatch(page, /entryActivity|\{entryCount\} invitation/);
  assert.doesNotMatch(page, /Entry activity is shown by Enter button color intensity/);
  assert.match(page, /className="theme-secondary-button rounded-lg border px-2\.5 py-1 text-xs font-semibold transition"/);
  assert.doesNotMatch(page, /getHybridCalendarCounts|clusterResultCount|_count|displayedResultCount/);
  assert.equal((page.match(/Results available/g) ?? []).length, 2, "regular and invitational cards show availability");
  assert.match(page, /href=\{clusterHref\}/);
  assert.match(page, /href=\{`\/shows\/\$\{cluster\.id\}\/results`\}/);
  assert.match(page, /showEntries: \{ some:/);
  assert.match(page, /showResults: \{ some: visibleShowResultWhere \}/);
  const job = readFileSync(resolve(process.cwd(), "server/services/publishShowResultsJob.service.ts"), "utf8");
  assert.doesNotMatch(job, /safelyRunScheduledCalendarCountRefresh/);
  console.log("Completed calendar result-count checks passed (mocked queries).");
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
