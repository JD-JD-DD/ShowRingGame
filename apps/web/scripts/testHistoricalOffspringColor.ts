import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Prisma } from "@prisma/client";
import { COLOR_GENOTYPE_V1, deserializeColorGenotype } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { generateOffspringColor } from "../server/services/colorOffspringGeneration.service";
import { sampleFounderColor } from "../server/services/colorFounderSampling.service";
import { initializeHistoricalColorWorkUnit, initializeHistoricalOffspringColor, orderHistoricalColorWorkUnit, type HistoricalColorDog } from "../server/services/historicalOffspringColor.service";

async function main() {
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const original = assembleBreedColorProfile(data, { breedCode2: "LR", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: "release-1b-initial-v1" });
  const profile = { ...original, founderFrequencies: original.founderFrequencies.map((r) => r.locus === "H" ? { ...r, frequencyMillionths: r.allele === "H" ? 1_000_000 : 0 } : r) };
  const founder = (id: string, serial: string): HistoricalColorDog => ({ id, regNumber: `LR${serial}01`, breedCode2: "LR", originType: "FOUNDATION", isFoundation: true, sireId: null, damId: null, litterId: null, litterOrder: null, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null });
  const child = (id: string, sireId: string, damId: string, litterId: string, litterOrder: number): HistoricalColorDog => ({ ...founder(id, "7654321"), originType: "PLAYER_BRED", isFoundation: false, sireId, damId, litterId, litterOrder });
  const a = founder("a", "1000001"), b = founder("b", "1000002"), c = founder("c", "1000003");
  const d = child("d", "a", "b", "l1", 1), e = child("e", "d", "c", "l2", 1), f = child("f", "a", "b", "l1", 2);
  const dogs = [e, f, c, d, b, a];
  const sorted = orderHistoricalColorWorkUnit(dogs, "LR", 20);
  assert.deepEqual(sorted.map((x) => x.id), orderHistoricalColorWorkUnit([...dogs].reverse(), "LR", 20).map((x) => x.id));
  assert(sorted.findIndex((x) => x.id === "d") < sorted.findIndex((x) => x.id === "e"));
  assert.equal(new Set(sorted.map((x) => x.id)).size, dogs.length);
  assert.throws(() => orderHistoricalColorWorkUnit([d], "LR", 20), /missing parent/);
  assert.throws(() => orderHistoricalColorWorkUnit([...dogs, { ...f, id: "duplicate" }], "LR", 20), /duplicate litter/);
  assert.throws(() => orderHistoricalColorWorkUnit([{ ...d, sireId: "e" }, e, b, c], "LR", 20), /cycle/);
  assert.throws(() => orderHistoricalColorWorkUnit([{ ...a, breedCode2: "GR" }], "LR", 20), /cross-breed/);
  const rows = new Map(dogs.map((dog) => [dog.id, { ...dog, lifecycleState: dog.id === "a" ? "DECEASED" : "ALIVE" }]));
  const litters: Record<string, any> = { l1: { id: "l1", breedCode2: "LR", sireId: "a", damId: "b", breedingAttempt: { id: "attempt1", breedCode2: "LR", sireId: "a", damId: "b", litterId: "l1" } }, l2: { id: "l2", breedCode2: "LR", sireId: "d", damId: "c", breedingAttempt: { id: "attempt2", breedCode2: "LR", sireId: "d", damId: "c", litterId: "l2" } } };
  const writes: string[] = []; let race = false;
  const tx = { $queryRaw: async () => [{ colorActivationState: "INITIALIZING", colorDatasetRevision: profile.datasetRevision }], litter: { findUnique: async ({ where }: any) => litters[where.id] ?? null }, dog: {
    findUnique: async ({ where }: any) => rows.get(where.id) ?? null,
    findMany: async ({ where }: any) => where.id ? where.id.in.map((id: string) => rows.get(id)).filter(Boolean) : [...rows.values()].filter((row) => row.litterId === where.litterId && row.litterOrder === where.litterOrder).map((row) => ({ id: row.id })),
    updateMany: async ({ where, data: update }: any) => { const row = rows.get(where.id)!; assert.equal(where.colorGenotype, null); assert(where.colorPhenotype.equals); assert.deepEqual(Object.keys(update).sort(), ["colorDatasetRevision", "colorGenotype", "colorPhenotype"]); if (race) { Object.assign(row, update); return { count: 0 }; } if (row.colorGenotype !== null) return { count: 0 }; Object.assign(row, update); writes.push(row.id); return { count: 1 }; },
  } } as unknown as Prisma.TransactionClient;
  const run = () => initializeHistoricalColorWorkUnit({ tx, dogs, profile, maxDogs: 20 });
  assert.equal((await run()).length, 6);
  assert.equal(writes.length, 6); assert(writes.indexOf("d") < writes.indexOf("e"));
  assert.equal(rows.get("a")!.lifecycleState, "DECEASED");
  for (const id of ["d", "e", "f"]) assert.deepEqual(deserializeColorGenotype(rows.get(id)!.colorGenotype as string).loci.find((x) => x.locus === "H")?.alleles, ["H", "H"]);
  const sire = deserializeColorGenotype(rows.get("a")!.colorGenotype as string), dam = deserializeColorGenotype(rows.get("b")!.colorGenotype as string);
  assert.equal(rows.get("d")!.colorGenotype, generateOffspringColor({ breedingAttemptId: "attempt1", candidateSlot: 1, sire, dam, breedCode2: "LR", profile }).persistence.colorGenotype);
  for (const [index, locus] of deserializeColorGenotype(rows.get("d")!.colorGenotype as string).loci.entries()) { assert(sire.loci[index].alleles.includes(locus.alleles[0])); assert(dam.loci[index].alleles.includes(locus.alleles[1])); }
  assert((await run()).every((x) => x.status === "ALREADY_INITIALIZED")); assert.equal(writes.length, 6);
  const prior = { ...rows.get("d")! }; rows.set("d", { ...prior, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null }); race = true;
  assert.equal(await initializeHistoricalOffspringColor({ tx, dog: d, profile }), "ALREADY_INITIALIZED"); race = false;
  rows.set("d", { ...prior, colorPhenotype: null }); await assert.rejects(() => initializeHistoricalOffspringColor({ tx, dog: d, profile }), /partial|invalid/); rows.set("d", prior);
  const savedA = { ...rows.get("a")! };
  rows.delete("a"); await assert.rejects(() => initializeHistoricalOffspringColor({ tx, dog: d, profile }), /missing parent/); rows.set("a", savedA);
  rows.set("a", { ...savedA, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null });
  await assert.rejects(() => initializeHistoricalColorWorkUnit({ tx, dogs: [d], profile, maxDogs: 1 }), /initialized parent required/);
  rows.set("a", { ...savedA, colorPhenotype: null });
  await assert.rejects(() => initializeHistoricalColorWorkUnit({ tx, dogs: [d], profile, maxDogs: 1 }), /partial|invalid/);
  rows.set("a", savedA);
  const oldProfile = assembleBreedColorProfile(data, { breedCode2: "LR", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: "pilot-11-v1" });
  rows.set("a", { ...savedA, ...sampleFounderColor({ founderId: savedA.regNumber, breedCode2: "LR", profile: oldProfile, purpose: "HISTORICAL" }).persistence });
  assert.equal(await initializeHistoricalOffspringColor({ tx, dog: d, profile, profileLoader: (_breed, revision) => { assert.equal(revision, "pilot-11-v1"); return oldProfile; } }), "ALREADY_INITIALIZED");
  rows.set("a", savedA);
  rows.set("duplicate", { ...rows.get("d")!, id: "duplicate" }); await assert.rejects(() => initializeHistoricalOffspringColor({ tx, dog: d, profile }), /duplicate litter/); rows.delete("duplicate");
  litters.l1.breedingAttempt.sireId = "wrong"; await assert.rejects(() => initializeHistoricalOffspringColor({ tx, dog: d, profile }), /inconsistent litter/);
  console.log("Historical offspring and bounded pedigree traversal passed (mock transaction client).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
