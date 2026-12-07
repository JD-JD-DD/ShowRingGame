/** Explicit, bounded rollback-only check on the small AU population. Never commits. */
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { db } from "../lib/db";
import { loadBreedColorProfile } from "../server/services/foundationColor.service";
import { initializeHistoricalFounderColor } from "../server/services/historicalFounderColor.service";
import { activateBreedColorInTransaction } from "../server/services/breedColorActivation.service";

const rollback = new Error("INTENTIONAL_ROLLBACK");
const select = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } as const;
async function main() {
  if (process.argv.slice(2).join(" ") !== "--authorized-rollback-only") throw new Error("Explicit --authorized-rollback-only is required.");
  const breedCode2 = "AU", datasetRevision = "release-1b-initial-v1", profile = loadBreedColorProfile(breedCode2, datasetRevision);
  const beforeBreed = await db.breed.findUniqueOrThrow({ where: { code2: breedCode2 }, select: { colorActivationState: true, colorDatasetRevision: true } });
  const beforeDogs = await db.dog.findMany({ where: { breedCode2 }, select, orderBy: { id: "asc" } });
  if (beforeBreed.colorActivationState !== "PENDING" || beforeBreed.colorDatasetRevision !== null || beforeDogs.length !== 4 || beforeDogs.some((dog) => !dog.isFoundation || dog.originType !== "FOUNDATION" || dog.sireId !== null || dog.damId !== null || dog.colorGenotype !== null || dog.colorPhenotype !== null || dog.colorDatasetRevision !== null)) throw new Error("AU population or state changed; no test writes attempted.");
  let failure: unknown; const started = Date.now();
  try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('lock_timeout','250ms',true), set_config('statement_timeout','3000ms',true)`;
      const breed = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2"=${breedCode2} FOR UPDATE NOWAIT`;
      if (breed.length !== 1 || breed[0].colorActivationState !== "PENDING" || breed[0].colorDatasetRevision !== null) throw new Error("Breed state changed.");
      const noWaiters = async () => { const rows = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`; if (Number(rows[0].n)) throw new Error("Unexpected concurrent waiter."); };
      if (await tx.breedingAttempt.count({ where: { breedCode2, status: { in: ["INITIATED", "PREGNANT", "REPRODUCTIVE_EMERGENCY"] } } })) throw new Error("Breed has active reproductive work.");
      await tx.breed.update({ where: { code2: breedCode2 }, data: { colorActivationState: "INITIALIZING", colorDatasetRevision: datasetRevision } });
      await assert.rejects(() => activateBreedColorInTransaction({ tx, breedCode2, datasetRevision, profile }), /incomplete or invalid/);
      for (const dog of beforeDogs) { await noWaiters(); assert.equal(await initializeHistoricalFounderColor({ tx, dog, profile }), "INITIALIZED"); }
      await noWaiters();
      const result = await activateBreedColorInTransaction({ tx, breedCode2, datasetRevision, profile });
      assert.equal(result.state, "ACTIVE"); assert.equal(result.totalObserved, 4);
      assert.equal((await tx.breed.findUniqueOrThrow({ where: { code2: breedCode2 }, select: { colorActivationState: true } })).colorActivationState, "ACTIVE");
      await noWaiters(); throw rollback;
    }, { timeout: 12_000, maxWait: 2_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    throw new Error("Safety failure: rollback-only transaction returned unexpectedly.");
  } catch (error) { if (error !== rollback) failure = error; }
  assert.deepEqual(await db.breed.findUniqueOrThrow({ where: { code2: breedCode2 }, select: { colorActivationState: true, colorDatasetRevision: true } }), beforeBreed);
  assert.deepEqual(await db.dog.findMany({ where: { breedCode2 }, select, orderBy: { id: "asc" } }), beforeDogs);
  if (failure) throw failure;
  console.log(JSON.stringify({ breed: breedCode2, incompleteRejected: true, completeTransitionInsideTransaction: true, rollbackVerified: true, elapsedMs: Date.now() - started }));
}
main().catch((error) => { console.error("Rollback-only activation validation failed:", error instanceof Error ? error.name : "database error"); process.exitCode = 1; }).finally(() => db.$disconnect());
