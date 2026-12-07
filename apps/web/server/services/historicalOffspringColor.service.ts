import { Prisma } from "@prisma/client";
import { deserializeColorGenotype } from "../../../../packages/rules/engines/colorGenotype.engine";
import type { assembleBreedColorProfile } from "./breedColorReferenceData.service";
import { validatePersistedColor, type PersistedColorState } from "./colorPersistence.service";
import { generateOffspringColor } from "./colorOffspringGeneration.service";
import { loadBreedColorProfile } from "./foundationColor.service";
import { initializeHistoricalFounderColor, type HistoricalFounder } from "./historicalFounderColor.service";

type Profile = ReturnType<typeof assembleBreedColorProfile>;
export type HistoricalColorDog = HistoricalFounder & { litterId: string | null; litterOrder: number | null };
type Context = { tx: Prisma.TransactionClient; profile: Profile; profileLoader?: (breedCode2: string, revision: string) => Profile };
const nonempty = (s: unknown): s is string => typeof s === "string" && s.length > 0 && s.trim() === s;
const selectDog = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, litterId: true, litterOrder: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } as const;

function assertOffspring(dog: HistoricalColorDog, breedCode2: string) {
  if (!nonempty(dog.id) || dog.breedCode2 !== breedCode2 || dog.originType !== "PLAYER_BRED" || dog.isFoundation || !nonempty(dog.sireId) || !nonempty(dog.damId) || dog.sireId === dog.damId || dog.sireId === dog.id || dog.damId === dog.id || !nonempty(dog.litterId) || !Number.isSafeInteger(dog.litterOrder) || dog.litterOrder! < 1) throw new Error("Historical offspring Color: invalid identity or pedigree.");
}

function validateState(context: Context, breedCode2: string, state: PersistedColorState) {
  const revision = state.colorDatasetRevision;
  const profile = typeof revision === "string" ? (revision === context.profile.datasetRevision ? context.profile : (context.profileLoader ?? loadBreedColorProfile)(breedCode2, revision)) : undefined;
  return validatePersistedColor({ breedCode2, state, profile });
}

/** Initialize one historical offspring in a caller-owned transaction. */
export async function initializeHistoricalOffspringColor(args: Context & { dog: HistoricalColorDog }): Promise<"INITIALIZED" | "ALREADY_INITIALIZED"> {
  const { tx, dog, profile } = args;
  assertOffspring(dog, profile.breed.breedCode2);
  const breed = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${dog.breedCode2} FOR SHARE`;
  if (breed.length !== 1 || breed[0].colorActivationState !== "INITIALIZING" || breed[0].colorDatasetRevision !== profile.datasetRevision) throw new Error("Historical offspring Color: breed is not initializing with the selected revision.");
  const read = async () => {
    const row = await tx.dog.findUnique({ where: { id: dog.id }, select: selectDog });
    if (!row) throw new Error("Historical offspring Color: dog missing.");
    assertOffspring(row, dog.breedCode2);
    if (row.sireId !== dog.sireId || row.damId !== dog.damId || row.litterId !== dog.litterId || row.litterOrder !== dog.litterOrder) throw new Error("Historical offspring Color: pedigree identity changed.");
    return row;
  };
  const current = await read();
  const litter = await tx.litter.findUnique({ where: { id: current.litterId! }, select: { id: true, breedCode2: true, sireId: true, damId: true, breedingAttempt: { select: { id: true, breedCode2: true, sireId: true, damId: true, litterId: true } } } });
  const attempt = litter?.breedingAttempt;
  if (!litter || !attempt || !nonempty(attempt.id) || litter.breedCode2 !== current.breedCode2 || attempt.breedCode2 !== current.breedCode2 || litter.sireId !== current.sireId || litter.damId !== current.damId || attempt.sireId !== current.sireId || attempt.damId !== current.damId || attempt.litterId !== litter.id) throw new Error("Historical offspring Color: inconsistent litter or breeding attempt.");
  const slots = await tx.dog.findMany({ where: { litterId: current.litterId, litterOrder: current.litterOrder }, select: { id: true }, take: 2 });
  if (slots.length !== 1 || slots[0].id !== current.id) throw new Error("Historical offspring Color: duplicate litter identity.");
  const parents = await tx.dog.findMany({ where: { id: { in: [current.sireId!, current.damId!] } }, select: selectDog });
  const sire = parents.find((row) => row.id === current.sireId), dam = parents.find((row) => row.id === current.damId);
  if (!sire || !dam || sire.breedCode2 !== current.breedCode2 || dam.breedCode2 !== current.breedCode2) throw new Error("Historical offspring Color: missing parent or unsupported cross-breed dependency.");
  for (const parent of [sire, dam]) if (validateState(args, current.breedCode2, parent) !== "INITIALIZED") throw new Error("Historical offspring Color: initialized parent required.");
  if (validateState(args, current.breedCode2, current) === "INITIALIZED") return "ALREADY_INITIALIZED";
  const persistence = generateOffspringColor({ breedingAttemptId: attempt.id, candidateSlot: current.litterOrder!, sire: deserializeColorGenotype(sire.colorGenotype!), dam: deserializeColorGenotype(dam.colorGenotype!), breedCode2: current.breedCode2, profile }).persistence;
  const updated = await tx.dog.updateMany({ where: { id: current.id, breedCode2: current.breedCode2, originType: "PLAYER_BRED", isFoundation: false, sireId: current.sireId, damId: current.damId, litterId: current.litterId, litterOrder: current.litterOrder, colorGenotype: null, colorPhenotype: { equals: Prisma.DbNull }, colorDatasetRevision: null }, data: persistence });
  if (updated.count === 1) return "INITIALIZED";
  if (updated.count !== 0) throw new Error("Historical offspring Color: unexpected update count.");
  if (validateState(args, current.breedCode2, await read()) === "INITIALIZED") return "ALREADY_INITIALIZED";
  throw new Error("Historical offspring Color: concurrent change prevented initialization; retry.");
}

/** A complete bounded ancestry work unit: absent parents block rather than becoming founders. */
export function orderHistoricalColorWorkUnit(dogs: readonly HistoricalColorDog[], breedCode2: string, maxDogs: number): HistoricalColorDog[] {
  if (!Number.isSafeInteger(maxDogs) || maxDogs < 1 || dogs.length > maxDogs || maxDogs > 1000) throw new Error("Historical Color traversal: invalid work-unit bound.");
  const byId = new Map<string, HistoricalColorDog>(), slots = new Set<string>();
  for (const dog of dogs) {
    if (!nonempty(dog.id) || dog.breedCode2 !== breedCode2 || byId.has(dog.id)) throw new Error("Historical Color traversal: duplicate identity or unsupported cross-breed dependency.");
    byId.set(dog.id, dog);
    if (!dog.isFoundation) { assertOffspring(dog, breedCode2); const key = JSON.stringify([dog.litterId, dog.litterOrder]); if (slots.has(key)) throw new Error("Historical Color traversal: duplicate litter identity."); slots.add(key); }
    else if (dog.originType !== "FOUNDATION" || dog.sireId !== null || dog.damId !== null) throw new Error("Historical Color traversal: invalid foundation pedigree.");
  }
  const visiting = new Set<string>(), visited = new Set<string>(), result: HistoricalColorDog[] = [];
  function visit(id: string) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error("Historical Color traversal: pedigree cycle.");
    const dog = byId.get(id); if (!dog) throw new Error("Historical Color traversal: missing parent.");
    visiting.add(id);
    if (!dog.isFoundation) { visit(dog.sireId!); visit(dog.damId!); }
    visiting.delete(id); visited.add(id); result.push(dog);
  }
  for (const id of [...byId.keys()].sort()) visit(id);
  return result;
}

/** The caller owns the transaction and supplies a bounded unit including all ancestors. */
export async function initializeHistoricalColorWorkUnit(args: Context & { dogs: readonly HistoricalColorDog[]; maxDogs: number; previouslyValidatedIds?: ReadonlySet<string> }) {
  const ordered = orderHistoricalColorWorkUnit(args.dogs, args.profile.breed.breedCode2, args.maxDogs);
  const results: Array<{ id: string; status: "INITIALIZED" | "ALREADY_INITIALIZED" }> = [];
  for (const dog of ordered) {
    // The caller must have validated these tuples in this run; direct parents are
    // still reread and validated by the offspring authority before use.
    if (args.previouslyValidatedIds?.has(dog.id)) { results.push({ id: dog.id, status: "ALREADY_INITIALIZED" }); continue; }
    const status = dog.isFoundation ? await initializeHistoricalFounderColor({ ...args, dog }) : await initializeHistoricalOffspringColor({ ...args, dog });
    results.push({ id: dog.id, status });
  }
  return results;
}
