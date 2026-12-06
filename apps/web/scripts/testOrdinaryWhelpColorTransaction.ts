import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CURRENT_GENETICS_VERSION, encodeGenotype, REPRODUCTIVE_EMERGENCY_RULESET_VERSION, rollLitterSize, shouldTriggerReproductiveEmergency } from "@showring/rules";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, type ColorLocusV1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { prepareColorPersistence } from "../server/services/colorPersistence.service";
import { prepareOrdinaryWhelpColor } from "../server/services/ordinaryWhelpColor.service";

async function main() {
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const revision = "release-1b-initial-v1";
  const profile = assembleBreedColorProfile(data, { breedCode2: "LR", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: revision });
  const alleles: Record<ColorLocusV1, readonly [string, string]> = { A: ["DY", "a"], B: ["B", "b"], D: ["D", "d"], E: ["E", "e"], K: ["KB", "ky"], M: ["M", "m"], S: ["S", "sp"], I: ["IH", "IL"], "T/R": ["T", "t"], H: ["H", "H"] };
  const color = prepareColorPersistence({ breedCode2: "LR", profile, genotype: { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: alleles[locus] })) } });
  const seed = Array.from({ length: 1000 }, (_, index) => index + 1).find((rngSeed) => !shouldTriggerReproductiveEmergency({ rngSeed, rulesetVersion: REPRODUCTIVE_EMERGENCY_RULESET_VERSION }).triggered);
  assert(seed);
  const conformation = { genotype: encodeGenotype({ geneticsVersion: CURRENT_GENETICS_VERSION, loci: Array.from({ length: 40 }, () => [0, 0] as const) }), geneticsVersion: CURRENT_GENETICS_VERSION, traitHead: 10, traitForequarters: 10, traitHindquarters: 10, traitGait: 10, traitCoat: 10, traitSize: 10, traitTemperament: 10, traitShowShine: 10, traitFeet: 10, traitTopline: 10 };
  const initial = { id: "attempt-1", sireId: "sire", damId: "dam", breedCode2: "LR", createdEpoch: 0, pregCheckEpoch: 1, dueEpoch: 2, checkedEpoch: 1, whelpedEpoch: null as number | null, isPregnant: true, status: "PREGNANT", rngSeed: seed, litterId: null as string | null, createdByKennelId: null, colorViabilityPolicy: "PROSPECTIVE", colorDatasetRevision: revision, geneticViabilitySummary: null as unknown, sire: { id: "sire", ...conformation, ...color }, dam: { id: "dam", ...conformation, ...color } };
  let persisted = structuredClone(initial), failAfterSummary = true, transactions = 0;
  let persistedPuppies: Array<Record<string, unknown>> = [];
  let queue: Promise<unknown> = Promise.resolve();
  const fakeDb = { $transaction: <T>(operation: (client: unknown) => Promise<T>) => {
    const run = queue.then(async () => {
      transactions++;
      const draft = structuredClone(persisted);
      let puppies: Array<Record<string, unknown>> = [];
      const tx = {
        $queryRaw: async (sql: TemplateStringsArray) => sql.join("?").includes('FROM "Breed"') ? [{ colorActivationState: "ACTIVE", colorDatasetRevision: revision }] : [{ id: draft.id }],
        breedingAttempt: {
          findUnique: async () => draft,
          updateMany: async ({ where, data: update }: { where: { id: string; colorViabilityPolicy: string; colorDatasetRevision: string }; data: { geneticViabilitySummary: unknown } }) => {
            if (where.id !== draft.id || where.colorViabilityPolicy !== draft.colorViabilityPolicy || where.colorDatasetRevision !== draft.colorDatasetRevision || draft.geneticViabilitySummary !== null) return { count: 0 };
            draft.geneticViabilitySummary = update.geneticViabilitySummary; return { count: 1 };
          },
          update: async ({ data: update }: { data: { status: string; whelpedEpoch: number | null; litterId: string | null } }) => { if (failAfterSummary) throw new Error("injected failure after summary"); Object.assign(draft, update); return draft; },
        },
        reproductiveEmergencyEvent: { findUnique: async () => null },
        dog: {
          findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => ({ id, sireId: null, damId: null, coiPercent: 0 })),
          createMany: async ({ data: rows }: { data: Array<Record<string, unknown>> }) => { puppies = rows; return { count: rows.length }; },
        },
        dogRegistrationReservation: { createMany: async () => ({ count: 1 }) },
        litter: { findUnique: async () => null, create: async ({ data: row }: { data: { id: string } }) => ({ id: row.id }) },
        dogHealthConditionTruth: { findMany: async () => [], createMany: async () => ({ count: 1 }) },
        dogInfectiousDiseaseStatus: { findUnique: async () => null },
        studContract: { findFirst: async () => null },
      };
      const result = await operation(tx);
      persisted = draft;
      persistedPuppies = puppies;
      return result;
    });
    queue = run.catch(() => undefined);
    return run;
  } };
  globalThis.__prisma = fakeDb as never;
  const { resolveWhelpingAttempt } = await import("../server/services/breeding.service");
  await assert.rejects(() => resolveWhelpingAttempt({ attemptId: "attempt-1", currentEpoch: 3 }), /injected failure/);
  assert.equal(persisted.geneticViabilitySummary, null, "failed transaction does not commit summary");
  assert.equal(persisted.status, "PREGNANT");
  failAfterSummary = false;
  const [one, two] = await Promise.all([resolveWhelpingAttempt({ attemptId: "attempt-1", currentEpoch: 3 }), resolveWhelpingAttempt({ attemptId: "attempt-1", currentEpoch: 3 })]);
  assert.deepEqual([one, two], ["FAILED", "SKIPPED"]);
  assert.equal(persisted.status, "FAILED");
  assert.equal(persisted.whelpedEpoch, null);
  assert.equal(persisted.litterId, null);
  const summary = persisted.geneticViabilitySummary as unknown as { candidateCount: number; geneticEmbryonicLossCount: number; retainedCandidateCount: number };
  assert(summary.candidateCount > 0);
  assert.equal(summary.geneticEmbryonicLossCount, summary.candidateCount);
  assert.equal(summary.retainedCandidateCount, 0);
  assert.equal(transactions, 3);
  const emergencySeed = Array.from({ length: 1000 }, (_, index) => index + 1).find((rngSeed) => shouldTriggerReproductiveEmergency({ rngSeed, rulesetVersion: REPRODUCTIVE_EMERGENCY_RULESET_VERSION }).triggered);
  assert(emergencySeed);
  persisted = { ...structuredClone(initial), rngSeed: emergencySeed };
  await assert.rejects(() => resolveWhelpingAttempt({ attemptId: "attempt-1", currentEpoch: 3 }), /requires emergency integration/);
  assert.equal(persisted.status, "PREGNANT");
  assert.equal(persisted.geneticViabilitySummary, null, "emergency path remains unmodified and the transaction rolls back");
  const hColor = (h: readonly [string, string]) => prepareColorPersistence({ breedCode2: "LR", profile, genotype: { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: locus === "H" ? h : alleles[locus] })) } });
  const viable = hColor(["h", "h"]), carrier = hColor(["H", "h"]);
  const sampleRoll = (address: string) => { let hash = 2166136261; for (let i = 0; i < address.length; i++) hash = Math.imul(hash ^ address.charCodeAt(i), 16777619); hash ^= hash >>> 16; hash = Math.imul(hash, 0x85ebca6b); hash ^= hash >>> 13; hash = Math.imul(hash, 0xc2b2ae35); hash ^= hash >>> 16; return (hash >>> 0) / 0x100000000; };
  let drawIndex = 0;
  const candidateCount = rollLitterSize(() => sampleRoll(`${seed}:pup-count:${drawIndex++}`));
  const loader = () => profile;
  const findAttempt = (wanted: (survivors: number) => boolean) => {
    for (let index = 0; index < 500; index++) {
      const id = `mixed-${index}`;
      const plan = prepareOrdinaryWhelpColor({ attemptId: id, breedCode2: "LR", revision, candidateCount, sire: color, dam: carrier, profileLoader: loader });
      if (wanted(plan.survivors.length)) return { id, plan };
    }
    throw new Error("No deterministic test candidate found.");
  };
  for (const [sireColor, damColor, target] of [[viable, viable, "all"], [color, carrier, "partial"], [color, carrier, "single"]] as const) {
    const chosen = target === "all" ? { id: "all-viable", plan: prepareOrdinaryWhelpColor({ attemptId: "all-viable", breedCode2: "LR", revision, candidateCount, sire: sireColor, dam: damColor, profileLoader: loader }) } : findAttempt((n) => target === "single" ? n === 1 : n > 1 && n < candidateCount);
    persisted = { ...structuredClone(initial), id: chosen.id, sire: { id: "sire", ...conformation, ...sireColor }, dam: { id: "dam", ...conformation, ...damColor } };
    assert.equal(await resolveWhelpingAttempt({ attemptId: chosen.id, currentEpoch: 3 }), "WHELPED");
    assert.equal(persistedPuppies.length, chosen.plan.survivors.length);
    assert.deepEqual(persistedPuppies.map((puppy) => puppy.litterOrder), chosen.plan.survivors.map((_, index) => index + 1));
    assert.deepEqual(persistedPuppies.map((puppy) => puppy.colorGenotype), chosen.plan.survivors.map((candidate) => candidate.persistence.colorGenotype));
    assert.deepEqual(persisted.geneticViabilitySummary, chosen.plan.summary);
  }
  console.log("Ordinary Color whelping, rollback and concurrent retry checks passed (mock transaction).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
