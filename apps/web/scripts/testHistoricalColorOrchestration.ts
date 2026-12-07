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
  assert.equal(buildHistoricalColorUnits([sibling, child, b, a], "LR", 3).length, 2, "overlapping ancestry is grouped into bounded complete units");
  assert.throws(() => buildHistoricalColorUnits([child, a], "LR"), /missing parent/);
  assert.throws(() => buildHistoricalColorUnits([a, b, { ...child, sireId: "c" }], "LR"), /cycle/);
  assert.throws(() => buildHistoricalColorUnits([child, b, a], "LR", 2), /exceeds/);
  // Preparation-only boundary diagnostic: even valid initialized ancestors
  // count toward a new descendant's complete ancestry work unit.
  const alreadyInitialized = { colorGenotype: "present", colorPhenotype: {}, colorDatasetRevision: profile.datasetRevision };
  const longPedigree: HistoricalColorDog[] = [{ ...a, ...alreadyInitialized }, { ...b, ...alreadyInitialized }];
  for (let index = 0; index < 99; index++) {
    const parent = index === 0 ? "a" : `chain-${index - 1}`;
    longPedigree.push({ ...child, id: `chain-${index}`, sireId: parent, damId: "b", litterId: `litter-${index}`, ...alreadyInitialized });
  }
  longPedigree.push({ ...child, id: "new-descendant", sireId: "chain-98", damId: "b", litterId: "new-litter" });
  assert.throws(() => buildHistoricalColorUnits(longPedigree, "LR"), /ancestry exceeds/, "initialized ancestry still counts toward the 100-dog unit limit");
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
  console.log("Historical Color orchestration passed (mock transaction client).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
