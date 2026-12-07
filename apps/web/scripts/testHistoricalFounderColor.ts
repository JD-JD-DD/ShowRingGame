import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Prisma } from "@prisma/client";
import { deserializeColorGenotype, COLOR_GENOTYPE_V1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { initializeHistoricalFounderColor, type HistoricalFounder } from "../server/services/historicalFounderColor.service";
import { sampleFounderColor } from "../server/services/colorFounderSampling.service";

async function main() {
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const profile = assembleBreedColorProfile(data, { breedCode2: "LR", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: "release-1b-initial-v1" });
  const prior = assembleBreedColorProfile(data, { breedCode2: "LR", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: "pilot-11-v1" });
  const historical: HistoricalFounder = { id: "dog-1", regNumber: "LR123456701", breedCode2: "LR", originType: "FOUNDATION", isFoundation: true, sireId: null, damId: null, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null };
  let stored = { ...historical }, state = "INITIALIZING", revision = profile.datasetRevision, writes = 0, race = false;
  const sequence: string[] = [];
  const tx = { $queryRaw: async (sql: TemplateStringsArray) => { assert.match(sql.join("?"), /FOR SHARE/); sequence.push("breed-lock"); return [{ colorActivationState: state, colorDatasetRevision: revision }]; }, dog: {
    findUnique: async () => { sequence.push("dog-read"); return structuredClone(stored); },
    updateMany: async ({ where, data: update }: any) => { sequence.push("conditional-write"); assert.equal(where.colorGenotype, null); assert.equal(where.colorDatasetRevision, null); assert(where.colorPhenotype.equals); assert.deepEqual(Object.keys(update).sort(), ["colorDatasetRevision", "colorGenotype", "colorPhenotype"]); if (race) { stored = { ...stored, ...sampleFounderColor({ founderId: stored.regNumber, breedCode2: "LR", profile, purpose: "HISTORICAL" }).persistence }; return { count: 0 }; } if (stored.colorGenotype !== null) return { count: 0 }; writes++; stored = { ...stored, ...update }; return { count: 1 }; },
  } } as unknown as Prisma.TransactionClient;
  const run = (dog: HistoricalFounder = historical, selected = profile) => initializeHistoricalFounderColor({ tx, dog, profile: selected, profileLoader: (breed, rev) => { assert.equal(breed, "LR"); if (rev !== prior.datasetRevision) throw new Error("missing historical revision"); return prior; } });
  assert.equal(await run(), "INITIALIZED");
  assert.deepEqual(sequence, ["breed-lock", "dog-read", "conditional-write"]);
  assert.deepEqual(stored, { ...historical, ...sampleFounderColor({ founderId: historical.regNumber, breedCode2: "LR", profile, purpose: "HISTORICAL" }).persistence });
  const assigned = structuredClone(stored);
  assert.equal(await run(), "ALREADY_INITIALIZED"); assert.deepEqual(stored, assigned); assert.equal(writes, 1);
  const old = sampleFounderColor({ founderId: historical.regNumber, breedCode2: "LR", profile: prior, purpose: "HISTORICAL" }).persistence;
  stored = { ...historical, ...old }; assert.equal(await run(), "ALREADY_INITIALIZED"); assert.deepEqual(stored, { ...historical, ...old });
  stored = { ...historical, colorGenotype: "bad" }; await assert.rejects(() => run(), /partial|invalid/);
  stored = { ...historical, ...assigned, colorPhenotype: {} }; await assert.rejects(() => run(), /phenotype/);
  stored = { ...historical }; state = "ACTIVE"; await assert.rejects(() => run(), /not initializing/); state = "INITIALIZING"; revision = "other"; await assert.rejects(() => run(), /selected revision/); revision = profile.datasetRevision;
  for (const invalid of [{ id: " " }, { regNumber: "GR123456701" }, { regNumber: "LR123456700" }, { originType: "PLAYER_BRED" }, { isFoundation: false }, { sireId: "parent" }, { damId: "parent" }]) await assert.rejects(() => run({ ...historical, ...invalid }), /identity|registration|pedigree/);
  race = true; assert.equal(await run(), "ALREADY_INITIALIZED"); race = false;
  const hProfile = { ...profile, founderFrequencies: profile.founderFrequencies.map((r) => r.locus === "H" ? { ...r, frequencyMillionths: r.allele === "H" ? 1_000_000 : 0 } : r) };
  stored = { ...historical }; assert.equal(await run(historical, hProfile), "INITIALIZED");
  assert.deepEqual(deserializeColorGenotype(stored.colorGenotype as string).loci.find((locus) => locus.locus === "H")?.alleles, ["H", "H"]);
  for (const lifecycleState of ["ALIVE", "DECEASED", "TRANSFERRED", "RETIRED"]) {
    stored = { ...historical, lifecycleState, ownerKennelId: null, isPlayerVisible: false } as HistoricalFounder;
    assert.equal(await run(), "INITIALIZED");
    assert.equal((stored as HistoricalFounder & { lifecycleState: string }).lifecycleState, lifecycleState);
  }
  console.log("Historical founder Color regression passed (mock transaction client).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
