import type { Prisma, PrismaClient } from "@prisma/client";
import { buildRegNumber } from "@showring/rules";
import { validatePersistedColor } from "./colorPersistence.service";
import { loadBreedColorProfile } from "./foundationColor.service";
import { initializeHistoricalColorWorkUnit, orderHistoricalColorWorkUnit, type HistoricalColorDog } from "./historicalOffspringColor.service";

type Profile = ReturnType<typeof loadBreedColorProfile>;
const selectDog = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, litterId: true, litterOrder: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true, litter: { select: { id: true, breedCode2: true, sireId: true, damId: true, breedingAttempt: { select: { id: true, litterId: true, breedCode2: true, sireId: true, damId: true } } } } } as const;
export const HISTORICAL_COLOR_MAX_UNIT = 100;
export const HISTORICAL_COLOR_READ_PAGE = 200;
const MAX_BREED_DOGS = 100_000;

/** Collects complete ancestry without inventing a boundary or accepting missing parents. */
export function buildHistoricalColorUnits(dogs: readonly HistoricalColorDog[], breedCode2: string, maxUnit = HISTORICAL_COLOR_MAX_UNIT): HistoricalColorDog[][] {
  if (!Number.isSafeInteger(maxUnit) || maxUnit < 1 || maxUnit > HISTORICAL_COLOR_MAX_UNIT) throw new Error("Historical Color: invalid unit size.");
  const byId = new Map<string, HistoricalColorDog>();
  for (const dog of dogs) { if (!dog.id || dog.id.trim() !== dog.id || dog.breedCode2 !== breedCode2 || byId.has(dog.id)) throw new Error("Historical Color: invalid or duplicate dog identity or cross-breed dependency."); byId.set(dog.id, dog); }
  const visited = new Set<string>(), visiting = new Set<string>(), slots = new Set<string>();
  const walk = (id: string): void => {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error("Historical Color: pedigree cycle.");
    const dog = byId.get(id); if (!dog) throw new Error("Historical Color: missing parent or unsupported cross-breed dependency.");
    visiting.add(id);
    if (dog.isFoundation) { if (dog.originType !== "FOUNDATION" || dog.sireId !== null || dog.damId !== null) throw new Error("Historical Color: invalid foundation pedigree."); }
    else {
      if (dog.originType !== "PLAYER_BRED" || !dog.sireId || !dog.damId || dog.sireId === dog.damId || !dog.litterId || !Number.isSafeInteger(dog.litterOrder) || dog.litterOrder! < 1) throw new Error("Historical Color: invalid offspring pedigree.");
      const key = JSON.stringify([dog.litterId, dog.litterOrder]); if (slots.has(key)) throw new Error("Historical Color: duplicate litter identity."); slots.add(key);
      walk(dog.sireId); walk(dog.damId);
    }
    visiting.delete(id); visited.add(id);
  };
  for (const id of [...byId.keys()].sort()) walk(id);
  const units: HistoricalColorDog[][] = []; let current = new Map<string, HistoricalColorDog>();
  const addAncestry = (id: string, into: Map<string, HistoricalColorDog>): void => { if (into.has(id)) return; const dog = byId.get(id)!; into.set(id, dog); if (!dog.isFoundation) { addAncestry(dog.sireId!, into); addAncestry(dog.damId!, into); } };
  for (const dog of [...dogs].sort((a, b) => a.id.localeCompare(b.id))) {
    if (dog.colorGenotype !== null || dog.colorPhenotype !== null || dog.colorDatasetRevision !== null) continue;
    const next = new Map(current); addAncestry(dog.id, next);
    if (next.size > maxUnit && current.size) { units.push(orderHistoricalColorWorkUnit([...current.values()], breedCode2, maxUnit)); current = new Map(); addAncestry(dog.id, current); }
    else current = next;
    if (current.size > maxUnit) throw new Error("Historical Color: ancestry exceeds the work-unit bound.");
  }
  if (current.size) units.push(orderHistoricalColorWorkUnit([...current.values()], breedCode2, maxUnit));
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
  if (mode !== "inspect" && mode !== "execute") throw new Error("Historical Color: explicit mode required.");
  const initial = await inspectHistoricalColorCompleteness(db, profile);
  if (initial.invalid) return { breedCode2, mode, totalObserved: initial.totalObserved, previouslyInitialized: initial.initialized, newlyInitialized: 0, remainingUninitialized: initial.uninitialized, invalidOrBlocked: initial.invalid, batches: 0, elapsedMs: Date.now() - start };
  const units = buildHistoricalColorUnits(initial.dogs, breedCode2, args.maxUnit);
  if (mode === "execute") {
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${breedCode2} FOR UPDATE`;
      if (rows.length !== 1) throw new Error("Historical Color: breed missing.");
      if (rows[0].colorActivationState === "PENDING" && rows[0].colorDatasetRevision === null) await tx.breed.update({ where: { code2: breedCode2 }, data: { colorActivationState: "INITIALIZING", colorDatasetRevision: profile.datasetRevision } });
      else if (rows[0].colorActivationState !== "INITIALIZING" || rows[0].colorDatasetRevision !== profile.datasetRevision) throw new Error("Historical Color: conflicting breed state or revision.");
    });
  } else {
    const breed = await db.breed.findUnique({ where: { code2: breedCode2 }, select: { colorActivationState: true, colorDatasetRevision: true } });
    if (!breed || (breed.colorActivationState !== "PENDING" && (breed.colorActivationState !== "INITIALIZING" || breed.colorDatasetRevision !== profile.datasetRevision))) throw new Error("Historical Color: conflicting breed state or revision.");
  }
  let newlyInitialized = 0, batches = 0;
  const validatedIds = new Set(initial.dogs.filter((dog) => dog.colorGenotype !== null).map((dog) => dog.id));
  if (mode === "execute") for (const unit of units) {
    const results = await db.$transaction((tx) => initializeHistoricalColorWorkUnit({ tx, dogs: unit, profile, maxDogs: args.maxUnit ?? HISTORICAL_COLOR_MAX_UNIT, previouslyValidatedIds: validatedIds }), { timeout: 60_000 });
    newlyInitialized += results.filter((x) => x.status === "INITIALIZED").length; batches++;
    for (const result of results) validatedIds.add(result.id);
  }
  const after = mode === "execute" ? await inspectHistoricalColorCompleteness(db, profile) : initial;
  return { breedCode2, mode, totalObserved: after.totalObserved, previouslyInitialized: initial.initialized, newlyInitialized, remainingUninitialized: after.uninitialized, invalidOrBlocked: after.invalid, batches, elapsedMs: Date.now() - start };
}
