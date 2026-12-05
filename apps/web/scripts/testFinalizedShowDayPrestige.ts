import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { refreshPrestigeStatsForShowDay } from "../server/services/prestige.service";

async function run() {
  let reads = 0;
  const publishedClient = {
    showDay: {
      findUnique: async () => { reads += 1; return { status: "RESULTS_PUBLISHED" }; },
    },
  } as unknown as PrismaClient;
  assert.equal(await refreshPrestigeStatsForShowDay({ tx: publishedClient, showDayId: "day", currentEpoch: 99 }), undefined);
  assert.equal(reads, 1, "published days do not load entries, awards or credits");

  const writes: string[] = [];
  const unfinishedClient = {
    showDay: {
      findUnique: async (query: { select: { status?: boolean } }) => query.select.status
        ? { status: "JUDGING" }
        : { id: "day", cluster: { year: 1 }, showEntries: [], showAwards: [] },
      update: async () => { writes.push("epoch"); },
    },
    dogShowPrestigeCredit: {
      findMany: async () => [],
      deleteMany: async () => { writes.push("delete"); },
    },
  } as unknown as PrismaClient;
  assert.equal(await refreshPrestigeStatsForShowDay({ tx: unfinishedClient, showDayId: "day", currentEpoch: 99 }), undefined);
  assert.deepEqual(writes, ["delete", "epoch"], "unfinished days retain existing refresh behavior");

  const missingClient = { showDay: { findUnique: async () => null } } as unknown as PrismaClient;
  await assert.rejects(refreshPrestigeStatsForShowDay({ tx: missingClient, showDayId: "missing", currentEpoch: 99 }), /Show day not found/);
  console.log("Finalized ShowDay prestige checks passed.");
}

void run().catch((error) => { console.error(error); process.exitCode = 1; });
