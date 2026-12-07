/** Bounded, rollback-only live measurement. Never prints individual identities or genetics. */
import assert from "node:assert/strict";
import { Prisma, PrismaClient } from "@prisma/client";
import { performance } from "node:perf_hooks";
import { loadBreedColorProfile } from "../server/services/foundationColor.service";
import { inspectHistoricalColorCompleteness, verifyHistoricalColorUnderActivationBarrier } from "../server/services/historicalColorOrchestration.service";
import { initializeHistoricalFounderColor } from "../server/services/historicalFounderColor.service";
import { initializeHistoricalOffspringColor } from "../server/services/historicalOffspringColor.service";

const rollback = new Error("INTENTIONAL_ROLLBACK");
let diagnosticStage = "setup";
const dogSelect = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, litterId: true, litterOrder: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } as const;
async function main() {
  const mode = process.argv.slice(2).join(" ");
  if (mode !== "--authorized-rollback-only" && mode !== "--authorized-work-units-only" && mode !== "--inspect-only" && mode !== "--candidate-only") throw new Error("Explicit inspection or authorized rollback-only mode is required.");
  const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] }); let queries = 0;
  let verifyRestored: (() => Promise<void>) | undefined;
  db.$on("query", () => { queries++; });
  try {
    const profiles = new Map(["AU", "AS", "BE", "AX"].map((breed) => [breed, loadBreedColorProfile(breed, "release-1b-initial-v1")]));
    const inspections = [];
    for (const breed of mode === "--candidate-only" || mode === "--authorized-work-units-only" ? [] : ["AU", "AS", "BE"]) {
      diagnosticStage = `inspection-${breed}`;
      const before = queries, start = performance.now();
      const counts = await db.$transaction(async (tx) => { await tx.$executeRaw`SET TRANSACTION READ ONLY`; await tx.$queryRaw`SELECT set_config('statement_timeout','10000ms',true)`; const { dogs: _dogs, ...result } = await inspectHistoricalColorCompleteness(tx, profiles.get(breed)!); return result; }, { timeout: 60_000 });
      inspections.push({ breed, dogs: counts.totalObserved, uninitialized: counts.uninitialized, invalid: counts.invalid, elapsedMs: Math.round(performance.now() - start), queryEvents: queries - before });
    }
    if (mode === "--inspect-only") { console.log(JSON.stringify({ inspections, writes: false, queryMetric: "Prisma query events, not guaranteed network round trips" })); return; }
    diagnosticStage = "candidate-selection";
    const candidate = await db.$queryRaw<Array<{ child: string; sire: string; dam: string; litter: string }>>`
      SELECT c.id AS child, s.id AS sire, d.id AS dam, c."litterId" AS litter
      FROM "Dog" c JOIN "Dog" s ON s.id=c."sireId" JOIN "Dog" d ON d.id=c."damId"
      JOIN "Litter" l ON l.id=c."litterId" JOIN "BreedingAttempt" a ON a."litterId"=l.id JOIN "Breed" b ON b."code2"=c."breedCode2"
      WHERE c."breedCode2"='AX' AND b."colorActivationState"='PENDING' AND b."colorDatasetRevision" IS NULL
        AND c."originType"='PLAYER_BRED' AND c."isFoundation"=false AND c."lifecycleState"<>'ALIVE'
        AND s."breedCode2"='AX' AND d."breedCode2"='AX' AND s."originType"='FOUNDATION' AND d."originType"='FOUNDATION'
        AND s."isFoundation" AND d."isFoundation" AND s."sireId" IS NULL AND s."damId" IS NULL AND d."sireId" IS NULL AND d."damId" IS NULL
        AND c."colorGenotype" IS NULL AND c."colorPhenotype" IS NULL AND c."colorDatasetRevision" IS NULL
        AND s."colorGenotype" IS NULL AND s."colorPhenotype" IS NULL AND s."colorDatasetRevision" IS NULL
        AND d."colorGenotype" IS NULL AND d."colorPhenotype" IS NULL AND d."colorDatasetRevision" IS NULL
        AND a.status NOT IN ('INITIATED','PREGNANT','REPRODUCTIVE_EMERGENCY') AND a."sireId"=s.id AND a."damId"=d.id
        AND l."sireId"=s.id AND l."damId"=d.id AND c."litterOrder">0
        AND NOT EXISTS (SELECT 1 FROM "BreedingAttempt" active WHERE active."breedCode2"='AX' AND active.status IN ('INITIATED','PREGNANT','REPRODUCTIVE_EMERGENCY'))
      ORDER BY c.id LIMIT 1`;
    if (candidate.length !== 1) throw new Error("No suitable low-activity AX pedigree is available.");
    const chosen = candidate[0], profile = profiles.get("AX")!;
    const selectedChild = await db.dog.findUnique({ where: { id: chosen.child }, select: dogSelect });
    const otherSiblings = await db.dog.findMany({ where: { id: { not: chosen.child }, litterId: chosen.litter, originType: "PLAYER_BRED", isFoundation: false, colorGenotype: null, colorPhenotype: { equals: Prisma.DbNull }, colorDatasetRevision: null }, select: dogSelect, orderBy: [{ litterOrder: "asc" }, { id: "asc" }], take: 2 });
    const siblings = selectedChild ? [selectedChild, ...otherSiblings] : [];
    const parents = await db.dog.findMany({ where: { id: { in: [chosen.sire, chosen.dam] } }, select: dogSelect });
    if (mode === "--candidate-only") {
      const earlier = selectedChild?.litterOrder ? await db.dog.count({ where: { litterId: chosen.litter, originType: "PLAYER_BRED", isFoundation: false, colorGenotype: null, colorPhenotype: { equals: Prisma.DbNull }, colorDatasetRevision: null, OR: [{ litterOrder: { lt: selectedChild.litterOrder } }, { litterOrder: selectedChild.litterOrder, id: { lt: chosen.child } }] } }) : -1;
      console.log(JSON.stringify({ candidateFound: true, parentCount: parents.length, offspringCount: siblings.length, originalThreeOmittedCandidate: earlier >= 3, writes: false })); return;
    }
    if (parents.length !== 2 || !siblings.some((d) => d.id === chosen.child)) throw new Error("Selected pedigree changed before measurement.");
    const targets = [parents.find((x) => x.id === chosen.sire)!, parents.find((x) => x.id === chosen.dam)!, ...siblings];
    const sizes = [...new Set([1, 2, 3, Math.min(5, targets.length)])].filter((n) => n <= targets.length);
    const breedBefore = await db.breed.findUniqueOrThrow({ where: { code2: "AX" }, select: { colorActivationState: true, colorDatasetRevision: true } });
    const dogsBefore = await db.dog.findMany({ where: { id: { in: targets.map((x) => x.id) } }, select: dogSelect, orderBy: { id: "asc" } });
    verifyRestored = async () => {
      assert.deepEqual(await db.breed.findUniqueOrThrow({ where: { code2: "AX" }, select: { colorActivationState: true, colorDatasetRevision: true } }), breedBefore);
      assert.deepEqual(await db.dog.findMany({ where: { id: { in: targets.map((x) => x.id) } }, select: dogSelect, orderBy: { id: "asc" } }), dogsBefore);
    };
    const measurements = [];
    for (const size of sizes) {
      diagnosticStage = `work-unit-${size}`;
      const beforeQueries = queries, start = performance.now(); let lockAt = 0, heldMs = 0, founderMs = 0, offspringMs = 0, founderQueries = 0, offspringQueries = 0;
      try {
        await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('lock_timeout','250ms',true), set_config('statement_timeout','3000ms',true)`;
          const locked = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2"='AX' FOR UPDATE NOWAIT`;
          lockAt = performance.now();
          if (locked.length !== 1 || locked[0].colorActivationState !== "PENDING" || locked[0].colorDatasetRevision !== null) throw new Error("Breed no longer pending.");
          if (await tx.breedingAttempt.count({ where: { breedCode2: "AX", status: { in: ["INITIATED", "PREGNANT", "REPRODUCTIVE_EMERGENCY"] } } })) throw new Error("Breed has active reproductive work.");
          const noWaiters = async () => { const r = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`; if (Number(r[0].n)) throw new Error("Unexpected concurrent waiter."); };
          await tx.breed.update({ where: { code2: "AX" }, data: { colorActivationState: "INITIALIZING", colorDatasetRevision: profile.datasetRevision } });
          for (const dog of targets.slice(0, size)) {
            await noWaiters(); const phase = performance.now(), queryStart = queries;
            const status = dog.isFoundation ? await initializeHistoricalFounderColor({ tx, dog, profile }) : await initializeHistoricalOffspringColor({ tx, dog, profile });
            assert.equal(status, "INITIALIZED");
            if (dog.isFoundation) { founderMs += performance.now() - phase; founderQueries += queries - queryStart; }
            else { offspringMs += performance.now() - phase; offspringQueries += queries - queryStart; }
          }
          await noWaiters(); heldMs = performance.now() - lockAt; throw rollback;
        }, { timeout: 12_000, maxWait: 2_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
        throw new Error("Rollback-only transaction returned unexpectedly.");
      } catch (error) { if (error !== rollback) throw error; }
      const durationMs = performance.now() - start;
      measurements.push({ targets: size, founders: Math.min(size, 2), offspring: Math.max(0, size - 2), transactionMs: Math.round(durationMs), exclusiveHeldMsBeforeRollback: Math.round(heldMs), queryEvents: queries - beforeQueries, founderMs: Math.round(founderMs), founderQueries, offspringMs: Math.round(offspringMs), offspringQueries, dogsPerSecond: Number((size / (durationMs / 1000)).toFixed(2)), retries: 0 });
    }
    diagnosticStage = "protected-completeness";
    let protectedMs = 0, protectedLockMs = 0;
    try {
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('lock_timeout','250ms',true), set_config('statement_timeout','3000ms',true)`;
        const lock = await tx.$queryRaw<Array<{ colorActivationState: string }>>`SELECT "colorActivationState" FROM "Breed" WHERE "code2"='AX' FOR UPDATE NOWAIT`;
        if (lock.length !== 1 || lock[0].colorActivationState !== "PENDING") throw new Error("Breed no longer pending.");
        const lockStart = performance.now();
        if (await tx.breedingAttempt.count({ where: { breedCode2: "AX", status: { in: ["INITIATED", "PREGNANT", "REPRODUCTIVE_EMERGENCY"] } } })) throw new Error("Breed has active reproductive work.");
        await tx.breed.update({ where: { code2: "AX" }, data: { colorActivationState: "INITIALIZING", colorDatasetRevision: profile.datasetRevision } });
        const waiters = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`; if (Number(waiters[0].n)) throw new Error("Unexpected concurrent waiter.");
        const start = performance.now(); const result = await verifyHistoricalColorUnderActivationBarrier(tx, profile); protectedMs = performance.now() - start; assert.equal(result.readyForFurtherVerification, false);
        const afterWaiters = await tx.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`; if (Number(afterWaiters[0].n)) throw new Error("Unexpected concurrent waiter.");
        protectedLockMs = performance.now() - lockStart; throw rollback;
      }, { timeout: 12_000, maxWait: 2_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      throw new Error("Rollback-only transaction returned unexpectedly.");
    } catch (error) { if (error !== rollback) throw error; }
    await verifyRestored();
    console.log(JSON.stringify({ inspections, measurements, protectedCheck: { breed: "AX", elapsedMs: Math.round(protectedMs), exclusiveHeldMsBeforeRollback: Math.round(protectedLockMs) }, rollbackVerified: true, queryMetric: "Prisma query events, including transaction and diagnostic statements; not guaranteed network round trips" }));
  } finally { try { if (verifyRestored) { await verifyRestored(); console.log(JSON.stringify({ postRollbackStateVerified: true })); } } finally { await db.$disconnect(); } }
}
main().catch((error) => { const code = typeof error === "object" && error && "code" in error && typeof error.code === "string" && /^[A-Z0-9]{4,6}$/.test(error.code) ? error.code : error instanceof Error ? error.name : "database error"; console.error("Historical Color performance measurement stopped:", diagnosticStage, code); process.exitCode = 1; });
