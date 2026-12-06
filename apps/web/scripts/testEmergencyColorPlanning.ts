import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveReproductiveEmergencyOutcome } from "@showring/rules";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, type ColorLocusV1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { prepareColorPersistence } from "../server/services/colorPersistence.service";
import { prepareOrdinaryWhelpColor } from "../server/services/ordinaryWhelpColor.service";

const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
const revision = "release-1b-initial-v1", breedCode2 = "LR";
const profile = assembleBreedColorProfile(data, { breedCode2, datasetRevision: revision, genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1 });
const pairs: Record<ColorLocusV1, readonly [string, string]> = { A: ["DY", "a"], B: ["B", "b"], D: ["D", "d"], E: ["E", "e"], K: ["KB", "ky"], M: ["M", "m"], S: ["S", "sp"], I: ["IH", "IL"], "T/R": ["T", "t"], H: ["H", "h"] };
const parent = (h: readonly [string, string]) => prepareColorPersistence({ breedCode2, profile, genotype: { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: locus === "H" ? h : pairs[locus] })) } });
const args = { attemptId: "emergency-attempt", breedCode2, revision, candidateCount: 10, sire: parent(["H", "H"]), dam: parent(["H", "h"]), profileLoader: () => profile };
const plan = prepareOrdinaryWhelpColor(args);
assert(plan.survivors.length > 0 && plan.survivors.length < 10);
assert.equal(plan.summary.geneticEmbryonicLossCount + plan.survivors.length, 10);
for (const treatmentAuthorized of [true, false]) {
  for (const rngSeed of [1, 47, 109, 2024]) {
    const outcome = resolveReproductiveEmergencyOutcome({ rngSeed, treatmentAuthorized, intendedPuppyCount: plan.survivors.length });
    const otherCount = resolveReproductiveEmergencyOutcome({ rngSeed, treatmentAuthorized, intendedPuppyCount: 10 });
    assert.equal(outcome.damOutcome, otherCount.damOutcome);
    assert.deepEqual(outcome.rolls, otherCount.rolls);
    assert.deepEqual(outcome.probabilities, otherCount.probabilities);
    assert.equal(outcome.reproductiveConsequence, otherCount.reproductiveConsequence);
    const delivered = plan.survivors.slice(0, outcome.survivingPuppyCount);
    for (const candidate of delivered) assert.deepEqual(candidate, prepareOrdinaryWhelpColor(args).survivors.find((p) => p.candidateSlot === candidate.candidateSlot));
    assert(outcome.survivingPuppyCount <= plan.survivors.length);
  }
}
const grand = prepareOrdinaryWhelpColor({ ...args, policy: "GRANDFATHERED", dam: parent(["H", "H"]) });
assert.equal(grand.survivors.length, 10);
assert.equal(grand.summary.geneticEmbryonicLossCount, 0);
console.log("Emergency Color candidate and independence checks passed.");
