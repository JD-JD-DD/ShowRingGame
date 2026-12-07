/** Owner-authorized, rollback-only diagnostic. Never commits or prints Dog identifiers or genetics. */
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { db } from "../lib/db";
import { loadBreedColorProfile } from "../server/services/foundationColor.service";
import { initializeHistoricalFounderColor } from "../server/services/historicalFounderColor.service";
import { initializeHistoricalOffspringColor } from "../server/services/historicalOffspringColor.service";
import { verifyHistoricalColorUnderActivationBarrier } from "../server/services/historicalColorOrchestration.service";
import { finalizeGeneticViabilitySummary } from "../server/services/geneticViabilityPersistence.service";
import { GENETIC_VIABILITY_RULESET_V1 } from "../server/services/geneticViability.service";

const rollback = new Error("INTENTIONAL_ROLLBACK");
const selection = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, litterId: true, litterOrder: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } as const;
async function main() {
  if (process.argv.slice(2).join(" ") !== "--authorized-rollback-only") throw new Error("Explicit --authorized-rollback-only is required.");
  const codes = ["AX", "ZF", "AB", "QK", "GD", "AS"];
  const profiles = new Map(codes.map((code) => [code, loadBreedColorProfile(code, "release-1b-initial-v1")]));
  const candidates = await db.$queryRaw<Array<{ breed: string; child: string; sire: string; dam: string; attempt: string }>>`
    SELECT c."breedCode2" AS breed, c.id AS child, s.id AS sire, d.id AS dam, a.id AS attempt
    FROM "Dog" c JOIN "Dog" s ON s.id=c."sireId" JOIN "Dog" d ON d.id=c."damId"
    JOIN "Litter" l ON l.id=c."litterId" JOIN "BreedingAttempt" a ON a."litterId"=l.id JOIN "Breed" b ON b."code2"=c."breedCode2"
    WHERE c."breedCode2" IN ('AX','ZF','AB','QK','GD','AS') AND b."colorActivationState"='PENDING' AND b."colorDatasetRevision" IS NULL
      AND c."originType"='PLAYER_BRED' AND c."isFoundation"=false AND c."lifecycleState" <> 'ALIVE'
      AND s."breedCode2"=c."breedCode2" AND d."breedCode2"=c."breedCode2" AND s."originType"='FOUNDATION' AND d."originType"='FOUNDATION'
      AND s."isFoundation"=true AND d."isFoundation"=true AND s."sireId" IS NULL AND s."damId" IS NULL AND d."sireId" IS NULL AND d."damId" IS NULL
      AND c."colorGenotype" IS NULL AND c."colorPhenotype" IS NULL AND c."colorDatasetRevision" IS NULL
      AND s."colorGenotype" IS NULL AND s."colorPhenotype" IS NULL AND s."colorDatasetRevision" IS NULL
      AND d."colorGenotype" IS NULL AND d."colorPhenotype" IS NULL AND d."colorDatasetRevision" IS NULL
      AND a.status NOT IN ('INITIATED','PREGNANT','REPRODUCTIVE_EMERGENCY') AND a."colorViabilityPolicy" IS NULL AND a."colorDatasetRevision" IS NULL AND a."geneticViabilitySummary" IS NULL
      AND a."sireId"=s.id AND a."damId"=d.id AND l."sireId"=s.id AND l."damId"=d.id AND l."breedCode2"=c."breedCode2" AND a."breedCode2"=c."breedCode2"
      AND c."litterOrder">0 AND NOT EXISTS (SELECT 1 FROM "Dog" dup WHERE dup."litterId"=c."litterId" AND dup."litterOrder"=c."litterOrder" AND dup.id<>c.id)
      AND NOT EXISTS (SELECT 1 FROM "BreedingAttempt" active WHERE active."breedCode2"=c."breedCode2" AND active.status IN ('INITIATED','PREGNANT','REPRODUCTIVE_EMERGENCY'))
    ORDER BY c."breedCode2",c.id LIMIT 1`;
  if (candidates.length !== 1) throw new Error("No suitable low-activity existing pedigree and completed attempt found; no writes attempted.");
  const candidate = candidates[0], profile = profiles.get(candidate.breed)!;
  const beforeBreed = await db.breed.findUniqueOrThrow({ where: { code2: candidate.breed }, select: { colorActivationState: true, colorDatasetRevision: true } });
  const beforeDogs = await db.dog.findMany({ where: { id: { in: [candidate.sire, candidate.dam, candidate.child] } }, select: selection, orderBy: { id: "asc" } });
  const beforeAttempt = await db.breedingAttempt.findUniqueOrThrow({ where: { id: candidate.attempt }, select: { colorViabilityPolicy: true, colorDatasetRevision: true, geneticViabilitySummary: true, status: true, litterId: true } });
  const notes: Record<string, boolean | number | string> = { breed: candidate.breed }; const started = Date.now();
  let failure: unknown, firstAssignment: string | undefined;
  for (let run = 0; run < 2; run++) try {
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('lock_timeout','250ms',true), set_config('statement_timeout','3000ms',true)`;
      const locked = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2"=${candidate.breed} FOR UPDATE NOWAIT`;
      if (locked.length !== 1 || locked[0].colorActivationState !== "PENDING" || locked[0].colorDatasetRevision !== null) throw new Error("Breed no longer pending.");
      const active = await tx.breedingAttempt.count({ where: { breedCode2: candidate.breed, status: { in: ["INITIATED", "PREGNANT", "REPRODUCTIVE_EMERGENCY"] } } });
      if (active !== 0) throw new Error("Breed has active reproductive work; aborting.");
      const noWaiters = async () => { const r = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`; if (Number(r[0].n) !== 0) throw new Error("Unexpected concurrent waiter; aborting."); };
      await tx.breed.update({ where: { code2: candidate.breed }, data: { colorActivationState: "INITIALIZING", colorDatasetRevision: profile.datasetRevision } });
      await noWaiters();
      const dogs = await tx.dog.findMany({ where: { id: { in: [candidate.sire, candidate.dam, candidate.child] } }, select: selection });
      const sire = dogs.find((x) => x.id === candidate.sire)!, dam = dogs.find((x) => x.id === candidate.dam)!, child = dogs.find((x) => x.id === candidate.child)!;
      assert(sire && dam && child);
      assert.equal(await initializeHistoricalFounderColor({ tx, dog: sire, profile }), "INITIALIZED"); await noWaiters();
      assert.equal(await initializeHistoricalFounderColor({ tx, dog: dam, profile }), "INITIALIZED");
      assert.equal(await initializeHistoricalFounderColor({ tx, dog: sire, profile }), "ALREADY_INITIALIZED");
      assert.equal(await initializeHistoricalOffspringColor({ tx, dog: child, profile }), "INITIALIZED");
      const first = await tx.dog.findUniqueOrThrow({ where: { id: child.id }, select: { colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } });
      assert.equal(await initializeHistoricalOffspringColor({ tx, dog: child, profile }), "ALREADY_INITIALIZED");
      assert.deepEqual(await tx.dog.findUniqueOrThrow({ where: { id: child.id }, select: { colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } }), first);
      const assigned = await tx.dog.findMany({ where: { id: { in: [candidate.sire, candidate.dam, candidate.child] } }, select: { colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true }, orderBy: { id: "asc" } });
      const serialized = JSON.stringify(assigned);
      if (run === 0) firstAssignment = serialized; else { assert.equal(serialized, firstAssignment); notes.deterministicAcrossRollback = true; }
      notes.founderConditionalWrites = true; notes.parentBeforeOffspring = true; notes.existingTuplePreserved = true; notes.sameTransactionIdempotent = true;
      await noWaiters();
      const summary = { candidateCount: 1, geneticEmbryonicLossCount: 0, losses: [], geneticallyViableCandidateCount: null, retainedCandidateCount: 1, rulesetVersion: GENETIC_VIABILITY_RULESET_V1, policy: "GRANDFATHERED" as const };
      await finalizeGeneticViabilitySummary({ tx, attemptId: candidate.attempt, referenceRevision: null, summary });
      await assert.rejects(() => finalizeGeneticViabilitySummary({ tx, attemptId: candidate.attempt, referenceRevision: null, summary }), /already finalized/);
      notes.summaryConditionalWriteOnce = true;
      await noWaiters();
      const complete = await verifyHistoricalColorUnderActivationBarrier(tx, profile);
      assert.equal(complete.readyForFurtherVerification, false); assert(complete.uninitialized > 0);
      notes.incompletePopulationRejected = true; await noWaiters();
      throw rollback;
    }, { timeout: 12_000, maxWait: 2_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    throw new Error("Safety failure: rollback-only callback returned unexpectedly.");
  } catch (error) { if (error !== rollback) { failure = error; break; } }
  const afterBreed = await db.breed.findUniqueOrThrow({ where: { code2: candidate.breed }, select: { colorActivationState: true, colorDatasetRevision: true } });
  const afterDogs = await db.dog.findMany({ where: { id: { in: [candidate.sire, candidate.dam, candidate.child] } }, select: selection, orderBy: { id: "asc" } });
  const afterAttempt = await db.breedingAttempt.findUniqueOrThrow({ where: { id: candidate.attempt }, select: { colorViabilityPolicy: true, colorDatasetRevision: true, geneticViabilitySummary: true, status: true, litterId: true } });
  assert.deepEqual(afterBreed, beforeBreed); assert.deepEqual(afterDogs, beforeDogs); assert.deepEqual(afterAttempt, beforeAttempt);
  notes.rollbackVerified = true; notes.elapsedMs = Date.now() - started;
  if (failure) throw failure;
  console.log(JSON.stringify(notes));
}
main().catch((error) => { console.error("Rollback-only Color validation failed:", error instanceof Error ? error.name : "database error"); process.exitCode = 1; }).finally(() => db.$disconnect());
