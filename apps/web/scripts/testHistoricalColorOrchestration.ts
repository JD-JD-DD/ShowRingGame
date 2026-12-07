import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { COLOR_GENOTYPE_V1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { buildHistoricalColorUnits, initializeHistoricalBreed, verifyHistoricalColorUnderActivationBarrier } from "../server/services/historicalColorOrchestration.service";
import type { HistoricalColorDog } from "../server/services/historicalOffspringColor.service";

async function main() {
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const profile = assembleBreedColorProfile(data, { breedCode2: "LR", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: "release-1b-initial-v1" });
  const founder = (id: string, serial: string): HistoricalColorDog => ({ id, regNumber: `LR${serial}01`, breedCode2: "LR", originType: "FOUNDATION", isFoundation: true, sireId: null, damId: null, litterId: null, litterOrder: null, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null });
  const a = founder("a", "1000001"), b = founder("b", "1000002");
  const child = { ...founder("c", "1000003"), originType: "PLAYER_BRED", isFoundation: false, sireId: "a", damId: "b", litterId: "l", litterOrder: 1 };
  const units = buildHistoricalColorUnits([child, b, a], "LR", 3); assert.equal(units.length, 1); assert.deepEqual(units[0].map((x) => x.id), ["a", "b", "c"]);
  const sibling = { ...child, id: "d", litterOrder: 2 };
  assert.equal(buildHistoricalColorUnits([sibling, child, b, a], "LR", 3).length, 2, "shared ancestry is scheduled once in bounded units");
  assert.throws(() => buildHistoricalColorUnits([child, a], "LR"), /missing parent/);
  assert.throws(() => buildHistoricalColorUnits([a, b, { ...child, sireId: "c" }], "LR"), /cycle/);
  assert.deepEqual(buildHistoricalColorUnits([child, b, a], "LR", 2).map((unit) => unit.map((dog) => dog.id)), [["a", "b"], ["c"]]);
  const alreadyInitialized = { colorGenotype: "present", colorPhenotype: {}, colorDatasetRevision: profile.datasetRevision };
  const longPedigree: HistoricalColorDog[] = [{ ...a, ...alreadyInitialized }, { ...b, ...alreadyInitialized }];
  for (let index = 0; index < 99; index++) {
    const parent = index === 0 ? "a" : `chain-${index - 1}`;
    longPedigree.push({ ...child, id: `chain-${index}`, sireId: parent, damId: "b", litterId: `litter-${index}`, ...alreadyInitialized });
  }
  longPedigree.push({ ...child, id: "new-descendant", sireId: "chain-98", damId: "b", litterId: "new-litter" });
  assert.deepEqual(buildHistoricalColorUnits(longPedigree, "LR").map((unit) => unit.map((dog) => dog.id)), [["new-descendant"]], "initialized ancestry is not an initialization target");
  const uninitialized = longPedigree.map((dog) => ({ ...dog, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null }));
  const deepUnits = buildHistoricalColorUnits([...uninitialized].reverse(), "LR", 1);
  const deepOrder = deepUnits.flat().map((dog) => dog.id);
  assert.equal(deepUnits.length, uninitialized.length);
  for (const dog of uninitialized.filter((item) => !item.isFoundation)) { assert(deepOrder.indexOf(dog.sireId!) < deepOrder.indexOf(dog.id)); assert(deepOrder.indexOf(dog.damId!) < deepOrder.indexOf(dog.id)); }
  const mixed = longPedigree.map((dog, index) => index % 2 === 0 ? { ...dog, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null } : dog);
  const mixedUnits = buildHistoricalColorUnits(mixed, "LR", 7);
  assert(mixedUnits.every((unit) => unit.length <= 7));
  assert.equal(mixedUnits.flat().length, mixed.filter((dog) => dog.colorGenotype === null).length);
  let state: "PENDING" | "INITIALIZING" = "PENDING", revision: string | null = null, writes = 0, addNew = false;
  const rows = new Map([a, b, child].map((dog) => [dog.id, { ...dog, litter: dog.litterId ? { id: "l", breedCode2: "LR", sireId: "a", damId: "b", breedingAttempt: { id: "attempt", litterId: "l", breedCode2: "LR", sireId: "a", damId: "b" } } : null }]));
  const tx: any = { $queryRaw: async (sql: TemplateStringsArray) => sql.join("?").includes("current_setting") ? [{ isolation: "read committed" }] : [{ colorActivationState: state, colorDatasetRevision: revision }], breed: { findUnique: async () => ({ colorActivationState: state, colorDatasetRevision: revision }), update: async ({ data: next }: any) => { state = next.colorActivationState; revision = next.colorDatasetRevision; writes++; } }, dog: {
    findUnique: async ({ where }: any) => rows.get(where.id) ?? null,
    findMany: async ({ where, take }: any) => where.id?.in ? where.id.in.map((id: string) => rows.get(id)).filter(Boolean) : where.litterId ? [...rows.values()].filter((r) => r.litterId === where.litterId && r.litterOrder === where.litterOrder).map((r) => ({ id: r.id })) : [...rows.values()].filter((r) => !where.id?.gt || r.id > where.id.gt).sort((x, y) => x.id.localeCompare(y.id)).slice(0, take),
    updateMany: async ({ where, data: next }: any) => { const row = rows.get(where.id)!; if (row.colorGenotype !== null) return { count: 0 }; Object.assign(row, next); writes++; if (addNew && where.id === "c") { const newDog = founder("z", "1000004"); rows.set("z", { ...newDog, litter: null }); addNew = false; } return { count: 1 }; },
  }, litter: { findUnique: async () => rows.get("c")!.litter } };
  const db = { ...tx, $transaction: async (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => fn(tx) } as unknown as PrismaClient;
  const before = await initializeHistoricalBreed({ db, profile, mode: "inspect", maxUnit: 3 }); assert.equal(before.remainingUninitialized, 3); assert.equal(writes, 0);
  state = "INITIALIZING"; revision = profile.datasetRevision;
  const incomplete = await verifyHistoricalColorUnderActivationBarrier(tx, profile); assert.equal(incomplete.readyForFurtherVerification, false); assert.equal(writes, 0);
  state = "PENDING"; revision = null;
  addNew = true; const first = await initializeHistoricalBreed({ db, profile, mode: "execute", maxUnit: 3 }); assert.equal(first.newlyInitialized, 3); assert.equal(first.remainingUninitialized, 1);
  const resumed = await initializeHistoricalBreed({ db, profile, mode: "execute", maxUnit: 3 }); assert.equal(resumed.previouslyInitialized, 3); assert.equal(resumed.newlyInitialized, 1); assert.equal(resumed.remainingUninitialized, 0);
  const complete = await verifyHistoricalColorUnderActivationBarrier(tx, profile); assert.equal(complete.readyForFurtherVerification, true); assert.equal(state, "INITIALIZING");
  const saved = { ...rows.get("a")! }, writeCount = writes;
  rows.set("a", { ...saved, colorGenotype: null });
  const invalid = await initializeHistoricalBreed({ db, profile, mode: "execute" }); assert.equal(invalid.invalidOrBlocked, 1); assert.equal(writes, writeCount);
  rows.set("a", saved);
  revision = "wrong"; await assert.rejects(() => initializeHistoricalBreed({ db, profile, mode: "execute" }), /conflicting/);
  revision = profile.datasetRevision;
  for (const id of ["a", "b", "c"]) Object.assign(rows.get(id)!, { colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null });
  let calls = 0;
  const interruptedDb = { ...tx, $transaction: async (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => {
    calls++; const snapshot = structuredClone([...rows.entries()]);
    const result = await fn(tx);
    if (calls === 3) { rows.clear(); for (const [id, row] of snapshot) rows.set(id, row); throw new Error("simulated rollback"); }
    return result;
  } } as unknown as PrismaClient;
  await assert.rejects(() => initializeHistoricalBreed({ db: interruptedDb, profile, mode: "execute", maxUnit: 1 }), /simulated rollback/);
  assert.notEqual(rows.get("a")!.colorGenotype, null, "earlier unit committed");
  assert.equal(rows.get("b")!.colorGenotype, null, "failed unit rolled back");
  const retry = await initializeHistoricalBreed({ db, profile, mode: "execute", maxUnit: 1 });
  assert.equal(retry.newlyInitialized, 2); assert.equal(retry.remainingUninitialized, 0);
  const expectedGenotypes = ["a", "b", "c"].map((id) => rows.get(id)!.colorGenotype);
  for (const id of ["a", "b", "c"]) Object.assign(rows.get(id)!, { colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null });
  state = "PENDING"; revision = null; let transactionAttempt = 0;
  const conflictDb = { ...tx, $transaction: async (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => {
    transactionAttempt++;
    if (transactionAttempt === 1) throw { code: "P2034" };
    const snapshot = structuredClone([...rows.entries()]); const result = await fn(tx);
    if (transactionAttempt === 3) { rows.clear(); for (const [id, row] of snapshot) rows.set(id, row); throw { code: "P2010", meta: { code: "40001" } }; }
    return result;
  } } as unknown as PrismaClient;
  const recovered = await initializeHistoricalBreed({ db: conflictDb, profile, mode: "execute", maxUnit: 1 });
  assert.equal(recovered.retryMetrics.retryCount, 2); assert.equal(recovered.retryMetrics.successfulRecoveries, 2);
  assert.equal(recovered.newlyInitialized, 3); assert.equal(recovered.batches, 3, "rolled-back attempts do not count as progress");
  assert.deepEqual(["a", "b", "c"].map((id) => rows.get(id)!.colorGenotype), expectedGenotypes, "retry preserves deterministic identities");
  const deepRows = new Map(uninitialized.map((dog) => [dog.id, { ...dog, litter: dog.litterId ? { id: dog.litterId, breedCode2: "LR", sireId: dog.sireId!, damId: dog.damId!, breedingAttempt: { id: `attempt-${dog.id}`, litterId: dog.litterId, breedCode2: "LR", sireId: dog.sireId!, damId: dog.damId! } } : null }]));
  const deepWrites: string[] = [];
  const deepTx: any = { $queryRaw: tx.$queryRaw, breed: tx.breed, litter: { findUnique: async ({ where }: any) => [...deepRows.values()].find((row) => row.litterId === where.id)?.litter ?? null }, dog: {
    findUnique: async ({ where }: any) => deepRows.get(where.id) ?? null,
    findMany: async ({ where, take }: any) => where.id?.in ? where.id.in.map((id: string) => deepRows.get(id)).filter(Boolean) : where.litterId ? [...deepRows.values()].filter((row) => row.litterId === where.litterId && row.litterOrder === where.litterOrder).map((row) => ({ id: row.id })) : [...deepRows.values()].filter((row) => !where.id?.gt || row.id > where.id.gt).sort((x, y) => x.id.localeCompare(y.id)).slice(0, take),
    updateMany: async ({ where, data: next }: any) => { const row = deepRows.get(where.id)!; if (row.colorGenotype !== null) return { count: 0 }; Object.assign(row, next); deepWrites.push(row.id); return { count: 1 }; },
  } };
  const deepDb = { ...deepTx, $transaction: async (fn: (client: Prisma.TransactionClient) => Promise<unknown>) => fn(deepTx) } as unknown as PrismaClient;
  const deepResult = await initializeHistoricalBreed({ db: deepDb, profile, mode: "execute", maxUnit: 17 });
  assert.equal(deepResult.newlyInitialized, uninitialized.length); assert.equal(deepResult.remainingUninitialized, 0); assert(deepResult.batches > 1);
  for (const dog of uninitialized.filter((item) => !item.isFoundation)) { assert(deepWrites.indexOf(dog.sireId!) < deepWrites.indexOf(dog.id)); assert(deepWrites.indexOf(dog.damId!) < deepWrites.indexOf(dog.id)); }
  console.log("Historical Color orchestration passed (mock transaction client).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
