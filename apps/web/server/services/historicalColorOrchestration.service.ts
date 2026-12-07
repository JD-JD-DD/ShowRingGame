import type { Prisma, PrismaClient } from "@prisma/client";
import { buildRegNumber } from "@showring/rules";
import { validatePersistedColor } from "./colorPersistence.service";
import { loadBreedColorProfile } from "./foundationColor.service";
import { initializeHistoricalColorWorkUnit, type HistoricalColorDog } from "./historicalOffspringColor.service";

type Profile = ReturnType<typeof loadBreedColorProfile>;
const selectDog = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, litterId: true, litterOrder: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true, litter: { select: { id: true, breedCode2: true, sireId: true, damId: true, breedingAttempt: { select: { id: true, litterId: true, breedCode2: true, sireId: true, damId: true } } } } } as const;
export const HISTORICAL_COLOR_MAX_UNIT = 100;
export const HISTORICAL_COLOR_READ_PAGE = 200;
const MAX_BREED_DOGS = 100_000;

type ConflictCode = "P2034" | "40001" | "40P01";
export type HistoricalColorRetryMetrics = { retryCount: number; conflicts: Record<ConflictCode, number>; exhaustedAttempts: number; exhaustedTransactions: number; successfulRecoveries: number };
export function newHistoricalColorRetryMetrics(): HistoricalColorRetryMetrics {
  return { retryCount: 0, conflicts: { P2034: 0, "40001": 0, "40P01": 0 }, exhaustedAttempts: 0, exhaustedTransactions: 0, successfulRecoveries: 0 };
}
function conflictCode(error: unknown, seen = new Set<object>()): ConflictCode | null {
  if (!error || typeof error !== "object") return null;
  if (seen.has(error)) return null;
  seen.add(error);
  const item = error as { code?: unknown; meta?: unknown; cause?: unknown };
  if (item.code === "P2034" || item.code === "40001" || item.code === "40P01") return item.code;
  // Prisma raw queries can wrap PostgreSQL SQLSTATE in P2010 metadata.
  if (item.code === "P2010" && item.meta && typeof item.meta === "object") {
    const code = (item.meta as { code?: unknown }).code;
    return code === "40001" || code === "40P01" ? code : null;
  }
  // A wrapper with no code can preserve the original driver's structured cause.
  if (item.code === undefined && item.cause) return conflictCode(item.cause, seen);
  return null;
}
export class HistoricalColorRetriesExhausted extends Error {
  constructor(readonly classification: ConflictCode, readonly metrics: HistoricalColorRetryMetrics) {
    super("Historical Color: transient transaction conflicts exhausted; rerun the same selection to resume.");
    this.name = "HistoricalColorRetriesExhausted";
  }
}
/** The callback must start a fresh transaction; delays occur after it has rejected. */
export async function runHistoricalColorTransaction<T>(operation: () => Promise<T>, metrics: HistoricalColorRetryMetrics, options: { sleep?: (ms: number) => Promise<void>; random?: () => number } = {}): Promise<T> {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = options.random ?? Math.random;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await operation();
      if (attempt > 1) metrics.successfulRecoveries++;
      return result;
    } catch (error) {
      const code = conflictCode(error);
      if (!code) throw error;
      metrics.conflicts[code]++;
      if (attempt === 3) {
        metrics.exhaustedAttempts += attempt; metrics.exhaustedTransactions++;
        throw new HistoricalColorRetriesExhausted(code, structuredClone(metrics));
      }
      metrics.retryCount++;
      await sleep(attempt * 25 + Math.floor(random() * 26));
    }
  }
  throw new Error("Historical Color: unreachable retry state.");
}

/** Validate the full breed pedigree, then schedule only uninitialized targets. */
export function buildHistoricalColorUnits(dogs: readonly HistoricalColorDog[], breedCode2: string, maxUnit = HISTORICAL_COLOR_MAX_UNIT): HistoricalColorDog[][] {
  if (!Number.isSafeInteger(maxUnit) || maxUnit < 1 || maxUnit > HISTORICAL_COLOR_MAX_UNIT) throw new Error("Historical Color: invalid unit size.");
  const byId = new Map<string, HistoricalColorDog>();
  for (const dog of dogs) { if (!dog.id || dog.id.trim() !== dog.id || dog.breedCode2 !== breedCode2 || byId.has(dog.id)) throw new Error("Historical Color: invalid or duplicate dog identity or cross-breed dependency."); byId.set(dog.id, dog); }
  const visited = new Set<string>(), visiting = new Set<string>(), slots = new Set<string>(), ordered: HistoricalColorDog[] = [];
  for (const dog of dogs) {
    if (dog.isFoundation) { if (dog.originType !== "FOUNDATION" || dog.sireId !== null || dog.damId !== null) throw new Error("Historical Color: invalid foundation pedigree."); }
    else {
      if (dog.originType !== "PLAYER_BRED" || !dog.sireId || !dog.damId || dog.sireId === dog.damId || !dog.litterId || !Number.isSafeInteger(dog.litterOrder) || dog.litterOrder! < 1) throw new Error("Historical Color: invalid offspring pedigree.");
      const key = JSON.stringify([dog.litterId, dog.litterOrder]); if (slots.has(key)) throw new Error("Historical Color: duplicate litter identity."); slots.add(key);
    }
  }
  for (const root of [...byId.keys()].sort()) {
    const stack: Array<{ id: string; finish: boolean }> = [{ id: root, finish: false }];
    while (stack.length) {
      const { id, finish } = stack.pop()!;
      if (finish) { visiting.delete(id); if (!visited.has(id)) { visited.add(id); ordered.push(byId.get(id)!); } continue; }
      if (visited.has(id)) continue;
      if (visiting.has(id)) throw new Error("Historical Color: pedigree cycle.");
      const dog = byId.get(id); if (!dog) throw new Error("Historical Color: missing parent or unsupported cross-breed dependency.");
      visiting.add(id); stack.push({ id, finish: true });
      if (!dog.isFoundation) { stack.push({ id: dog.damId!, finish: false }); stack.push({ id: dog.sireId!, finish: false }); }
    }
  }
  const targets = ordered.filter((dog) => dog.colorGenotype === null && dog.colorPhenotype === null && dog.colorDatasetRevision === null);
  const units: HistoricalColorDog[][] = [];
  for (let i = 0; i < targets.length; i += maxUnit) units.push(targets.slice(i, i + maxUnit));
  return units;
}

type InspectedDog = HistoricalColorDog & { litter: { id: string; breedCode2: string; sireId: string; damId: string; breedingAttempt: { id: string; litterId: string | null; breedCode2: string; sireId: string; damId: string } | null } | null };
async function readBreedDogs(client: Pick<Prisma.TransactionClient, "dog">, breedCode2: string): Promise<InspectedDog[]> {
  const result: InspectedDog[] = []; let cursor: string | undefined;
  for (;;) {
    const page = await client.dog.findMany({ where: { breedCode2, ...(cursor ? { id: { gt: cursor } } : {}) }, select: selectDog, orderBy: { id: "asc" }, take: HISTORICAL_COLOR_READ_PAGE });
    result.push(...page); if (result.length > MAX_BREED_DOGS) throw new Error("Historical Color: breed exceeds the safe inspection bound.");
    if (page.length < HISTORICAL_COLOR_READ_PAGE) return result;
    cursor = page[page.length - 1].id;
  }
}

/** Read-only structural and biological inspection; caller supplies a consistent snapshot when needed. */
export async function inspectHistoricalColorCompleteness(client: Pick<Prisma.TransactionClient, "dog">, profile: Profile) {
  const dogs = await readBreedDogs(client, profile.breed.breedCode2);
  let initialized = 0, uninitialized = 0, invalid = 0;
  for (const dog of dogs) {
    try {
      if (dog.isFoundation) { const reg = /^([A-Z]{2})(\d{7})(\d{2})$/.exec(dog.regNumber); if (!reg || reg[1] !== dog.breedCode2 || Number(reg[3]) < 1 || buildRegNumber(reg[1], reg[2], Number(reg[3])) !== dog.regNumber) throw new Error("Invalid founder registration."); }
      if (!dog.isFoundation) { const litter = dog.litter, attempt = litter?.breedingAttempt; if (!litter || !attempt || !attempt.id || litter.id !== dog.litterId || attempt.litterId !== dog.litterId || litter.breedCode2 !== dog.breedCode2 || attempt.breedCode2 !== dog.breedCode2 || litter.sireId !== dog.sireId || litter.damId !== dog.damId || attempt.sireId !== dog.sireId || attempt.damId !== dog.damId) throw new Error("Invalid historical litter identity."); }
      const revision = dog.colorDatasetRevision;
      const selected = typeof revision === "string" ? (revision === profile.datasetRevision ? profile : loadBreedColorProfile(dog.breedCode2, revision)) : undefined;
      if (validatePersistedColor({ breedCode2: dog.breedCode2, state: dog, profile: selected }) === "INITIALIZED") initialized++; else uninitialized++;
    } catch { invalid++; }
  }
  // Even fully initialized populations must pass the graph audit.
  buildHistoricalColorUnits(dogs, profile.breed.breedCode2);
  return { totalObserved: dogs.length, initialized, uninitialized, invalid, dogs };
}

/** Prepares a protected completeness check without transitioning the Breed to ACTIVE. */
export async function verifyHistoricalColorUnderActivationBarrier(tx: Prisma.TransactionClient, profile: Profile) {
  const settings = await tx.$queryRaw<Array<{ isolation: string }>>`SELECT current_setting('transaction_isolation') AS isolation`;
  if (settings.length !== 1 || settings[0].isolation !== "read committed") throw new Error("Historical Color: activation verification requires a fresh READ COMMITTED transaction.");
  const breed = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${profile.breed.breedCode2} FOR UPDATE`;
  if (breed.length !== 1 || breed[0].colorActivationState !== "INITIALIZING" || breed[0].colorDatasetRevision !== profile.datasetRevision) throw new Error("Historical Color: activation barrier or revision mismatch.");
  const { dogs: _dogs, ...counts } = await inspectHistoricalColorCompleteness(tx, profile);
  return { ...counts, readyForFurtherVerification: counts.uninitialized === 0 && counts.invalid === 0 };
}

export async function initializeHistoricalBreed(args: { db: PrismaClient; profile: Profile; mode: "inspect" | "execute"; maxUnit?: number }) {
  const { db, profile, mode } = args; const breedCode2 = profile.breed.breedCode2; const start = Date.now();
  const retryMetrics = newHistoricalColorRetryMetrics();
  if (mode !== "inspect" && mode !== "execute") throw new Error("Historical Color: explicit mode required.");
  const initial = await inspectHistoricalColorCompleteness(db, profile);
  if (initial.invalid) return { breedCode2, mode, totalObserved: initial.totalObserved, previouslyInitialized: initial.initialized, newlyInitialized: 0, remainingUninitialized: initial.uninitialized, invalidOrBlocked: initial.invalid, batches: 0, elapsedMs: Date.now() - start, retryMetrics };
  const units = buildHistoricalColorUnits(initial.dogs, breedCode2, args.maxUnit);
  if (mode === "execute") {
    await runHistoricalColorTransaction(() => db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${breedCode2} FOR UPDATE`;
      if (rows.length !== 1) throw new Error("Historical Color: breed missing.");
      if (rows[0].colorActivationState === "PENDING" && rows[0].colorDatasetRevision === null) await tx.breed.update({ where: { code2: breedCode2 }, data: { colorActivationState: "INITIALIZING", colorDatasetRevision: profile.datasetRevision } });
      else if (rows[0].colorActivationState !== "INITIALIZING" || rows[0].colorDatasetRevision !== profile.datasetRevision) throw new Error("Historical Color: conflicting breed state or revision.");
    }), retryMetrics);
  } else {
    const breed = await db.breed.findUnique({ where: { code2: breedCode2 }, select: { colorActivationState: true, colorDatasetRevision: true } });
    if (!breed || (breed.colorActivationState !== "PENDING" && (breed.colorActivationState !== "INITIALIZING" || breed.colorDatasetRevision !== profile.datasetRevision))) throw new Error("Historical Color: conflicting breed state or revision.");
  }
  let newlyInitialized = 0, batches = 0;
  if (mode === "execute") for (const unit of units) {
    const results = await runHistoricalColorTransaction(() => db.$transaction((tx) => initializeHistoricalColorWorkUnit({ tx, dogs: unit, profile, maxDogs: args.maxUnit ?? HISTORICAL_COLOR_MAX_UNIT }), { timeout: 60_000 }), retryMetrics);
    newlyInitialized += results.filter((x) => x.status === "INITIALIZED").length; batches++;
  }
  const after = mode === "execute" ? await inspectHistoricalColorCompleteness(db, profile) : initial;
  return { breedCode2, mode, totalObserved: after.totalObserved, previouslyInitialized: initial.initialized, newlyInitialized, remainingUninitialized: after.uninitialized, invalidOrBlocked: after.invalid, batches, elapsedMs: Date.now() - start, retryMetrics };
}
