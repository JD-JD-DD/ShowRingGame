import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { MAX_CALENDAR_COUNT_POPULATION_BATCH_SIZE, populateShowDayCalendarCountSummaries } from "../server/services/showDayCalendarCountPopulation.service";

async function run() {
  const days = [
    { id: "current-a", window: true, summary: false },
    { id: "current-b", window: true, summary: false },
    { id: "existing", window: true, summary: true },
    { id: "old", window: false, summary: false },
  ];
  let refreshes: string[] = [];
  let inFlight = 0;
  const client = { showDay: {
    findMany: async (args: { where: { calendarCountSummary: null; NOT?: unknown; cluster?: unknown }; take: number }) => {
      assert.equal(args.where.calendarCountSummary, null);
      assert.ok(args.take > 0 && args.take <= MAX_CALENDAR_COUNT_POPULATION_BATCH_SIZE);
      const wantWindow = Boolean(args.where.cluster);
      return days.filter((day) => !day.summary && day.window === wantWindow).slice(0, args.take).map(({ id }) => ({ id }));
    },
    findUnique: async ({ where }: { where: { id: string } }) => {
      const day = days.find((candidate) => candidate.id === where.id);
      return day ? { calendarCountSummary: day.summary ? { showDayId: day.id } : null } : null;
    },
    count: async ({ where }: { where: { calendarCountSummary: null } }) => {
      assert.equal(where.calendarCountSummary, null);
      return days.filter((day) => !day.summary).length;
    },
  } } as unknown as PrismaClient;
  const refresh = async (id: string) => {
    inFlight += 1;
    assert.equal(inFlight, 1, "refreshes are sequential");
    refreshes.push(id);
    await Promise.resolve();
    inFlight -= 1;
    if (id === "current-b") throw new Error("synthetic failure");
    days.find((day) => day.id === id)!.summary = true;
    return "PUBLISHED" as const;
  };
  const common = { client, currentEpoch: 1000, batchSize: 2, refresh };
  const inspection = await populateShowDayCalendarCountSummaries({ ...common, mode: "inspect" });
  assert.equal(inspection.daysSelected, 2);
  assert.equal(inspection.prioritizedDaysSelected, 2);
  assert.equal(inspection.remainingUnpopulatedDays, 3);
  assert.deepEqual(refreshes, [], "inspection does not call refresh");
  const first = await populateShowDayCalendarCountSummaries({ ...common, mode: "apply" });
  assert.deepEqual(refreshes, ["current-a", "current-b"]);
  assert.equal(first.summariesPublished, 1);
  assert.equal(first.failedRefreshes, 1);
  assert.equal(first.remainingUnpopulatedDays, 2);
  refreshes = [];
  const second = await populateShowDayCalendarCountSummaries({ ...common, mode: "apply", refresh: async (id) => {
    refreshes.push(id); days.find((day) => day.id === id)!.summary = true; return "PUBLISHED";
  } });
  assert.deepEqual(refreshes, ["current-b", "old"], "next pass resumes missing days and fills from outside the window");
  assert.equal(second.remainingUnpopulatedDays, 0);
  assert.equal((await populateShowDayCalendarCountSummaries({ ...common, mode: "apply" })).daysSelected, 0);
  assert.equal(days.find((day) => day.id === "existing")?.summary, true);
  await assert.rejects(populateShowDayCalendarCountSummaries({ ...common, mode: "apply", batchSize: 51 }), /Batch size/);
  await assert.rejects(populateShowDayCalendarCountSummaries({ ...common, mode: "apply", batchSize: 0 }), /Batch size/);

  const raceClient = { showDay: {
    findMany: async (args: { where: { NOT?: unknown } }) => args.where.NOT ? [] : [{ id: "existing-now" }, { id: "deleted" }, { id: "superseded" }, { id: "vanished" }],
    findUnique: async ({ where }: { where: { id: string } }) => where.id === "deleted" ? null
      : { calendarCountSummary: where.id === "existing-now" ? { showDayId: where.id } : null },
    count: async () => 1,
  } } as unknown as PrismaClient;
  const raceCalls: string[] = [];
  const raced = await populateShowDayCalendarCountSummaries({ client: raceClient, currentEpoch: 1000, mode: "apply", batchSize: 4,
    refresh: async (id) => { raceCalls.push(id); return id === "superseded" ? "SUPERSEDED" : "MISSING"; },
  });
  assert.deepEqual(raceCalls, ["superseded", "vanished"], "recheck skips existing and deleted days");
  assert.equal(raced.alreadyPresent, 1);
  assert.equal(raced.missingDays, 2);
  assert.equal(raced.summariesSuperseded, 1);

  console.log("ShowDay calendar count population mocked checks passed.");
}
void run().catch((error) => { console.error(error); process.exitCode = 1; });
