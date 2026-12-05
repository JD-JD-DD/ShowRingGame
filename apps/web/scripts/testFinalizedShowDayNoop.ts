import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";

async function run() {
  let dayStatus = "RESULTS_PUBLISHED";
  let blockStatus = "ENTRY_LOCKED";
  let blockExists = true;
  let dayHasBlocks = true;
  const block = () => ({
    id: "block", showDayId: "day", status: blockStatus,
    showDay: { status: dayStatus },
    showEntries: [{ entryStatus: "JUDGED" }],
  });
  const fakeDb = {
    showDay: {
      findUnique: async () => ({
        id: "day", status: dayStatus, judgingBlocks: dayHasBlocks ? [{ id: "block" }] : [],
        cluster: { status: "OPEN" }, scheduledEpoch: 1,
      }),
    },
    showJudgingBlock: {
      findUnique: async (query: { select?: unknown }) =>
        query.select ? { status: blockStatus, showDay: { status: dayStatus } } : block(),
      findFirst: async () => blockExists ? block() : null,
      updateMany: async () => { throw new Error("unexpected block claim"); },
    },
    $transaction: async (action: (tx: unknown) => Promise<unknown>) => action({
      showResult: { findMany: async () => [] },
    }),
  };
  globalThis.__prisma = fakeDb as unknown as PrismaClient;
  const { judgeShowBlock, judgeShowDay, judgeShowDayBreed, publishReadyShowDayResults, finalizeReadyShowDayResults } = await import("../server/services/judging.service");

  const args = { showDayId: "day", currentEpoch: 10 };
  const direct = await judgeShowBlock({ judgingBlockId: "block", currentEpoch: 10 });
  assert.equal(direct.alreadyPublished, true);
  assert.equal(direct.status, "ENTRY_LOCKED", "do not invent a published block state");
  assert.deepEqual(direct.results, []);
  assert.equal((await judgeShowDay(args)).blocks[0].alreadyPublished, true);
  dayHasBlocks = false;
  assert.deepEqual((await judgeShowDay(args)).blocks, []);
  dayHasBlocks = true;
  assert.equal((await judgeShowDayBreed({ ...args, breedCode2: "ab" })).alreadyPublished, true);
  blockExists = false;
  await assert.rejects(judgeShowDayBreed({ ...args, breedCode2: "ab" }), /No judging block exists/);
  assert.equal((await publishReadyShowDayResults(args)).breedBlocksJudged, 0);
  const finalized = await finalizeReadyShowDayResults(args);
  assert.equal(finalized.readyToFinalize, true);
  assert.equal(finalized.grandChampionProcessing.status, "SKIPPED");
  assert.equal(finalized.grandChampionProcessing.skippedReason, "show day already published");
  assert.deepEqual(finalized.finalsTitleProgress, { dogsRecalculated: 0, pointAwardCount: 0 });

  dayStatus = "ENTRY_LOCKED";
  blockStatus = "RESULTS_PUBLISHED";
  assert.equal((await judgeShowBlock({ judgingBlockId: "block", currentEpoch: 10 })).alreadyPublished, true);
  blockStatus = "CANCELLED";
  await assert.rejects(judgeShowBlock({ judgingBlockId: "block", currentEpoch: 10 }), /Cancelled judging blocks/);
  console.log("Finalized ShowDay no-op checks passed.");
}

void run().catch((error) => { console.error(error); process.exitCode = 1; });
