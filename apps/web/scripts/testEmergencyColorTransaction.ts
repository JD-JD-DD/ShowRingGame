import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CURRENT_GENETICS_VERSION, encodeGenotype, resolveReproductiveEmergencyOutcome } from "@showring/rules";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, type ColorLocusV1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { prepareColorPersistence } from "../server/services/colorPersistence.service";
import { prepareOrdinaryWhelpColor } from "../server/services/ordinaryWhelpColor.service";

async function main() {
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const revision = "release-1b-initial-v1", breedCode2 = "LR";
  const profile = assembleBreedColorProfile(data, { breedCode2, datasetRevision: revision, genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1 });
  const pairs: Record<ColorLocusV1, readonly [string, string]> = { A: ["DY", "a"], B: ["B", "b"], D: ["D", "d"], E: ["E", "e"], K: ["KB", "ky"], M: ["M", "m"], S: ["S", "sp"], I: ["IH", "IL"], "T/R": ["T", "t"], H: ["H", "h"] };
  const parent = (h: readonly [string, string]) => prepareColorPersistence({ breedCode2, profile, genotype: { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: locus === "H" ? h : pairs[locus] })) } });
  const sireColor = parent(["H", "H"]), damColor = parent(["H", "h"]);
  const conformation = { genotype: encodeGenotype({ geneticsVersion: CURRENT_GENETICS_VERSION, loci: Array.from({ length: 40 }, () => [0, 0] as const) }), geneticsVersion: CURRENT_GENETICS_VERSION, traitHead: 10, traitForequarters: 10, traitHindquarters: 10, traitGait: 10, traitCoat: 10, traitSize: 10, traitTemperament: 10, traitShowShine: 10, traitFeet: 10, traitTopline: 10 };
  let storedEvent: Record<string, any> = {}, storedAttempt: Record<string, any> = {}, storedPuppies: Array<Record<string, any>> = [], failEventUpdate = false;
  let queue: Promise<unknown> = Promise.resolve();
  const fakeDb = { $transaction: <T>(operation: (client: any) => Promise<T>) => {
    const run = queue.then(async () => {
      const event = structuredClone(storedEvent), attempt = structuredClone(storedAttempt); event.breedingAttempt = attempt;
      let puppies: Array<Record<string, any>> = structuredClone(storedPuppies);
      const tx = {
        $queryRaw: async () => [{ colorActivationState: "ACTIVE", colorDatasetRevision: revision }],
        reproductiveEmergencyEvent: {
          findUnique: async () => event,
          updateMany: async ({ where, data: update }: any) => { if (event.status !== where.status) return { count: 0 }; Object.assign(event, update); return { count: 1 }; },
          update: async ({ data: update }: any) => { if (failEventUpdate) throw new Error("injected event failure"); Object.assign(event, update); return event; },
        },
        breedingAttempt: {
          updateMany: async ({ where, data: update }: any) => { if (attempt.geneticViabilitySummary !== null || where.colorViabilityPolicy !== attempt.colorViabilityPolicy || where.colorDatasetRevision !== attempt.colorDatasetRevision) return { count: 0 }; attempt.geneticViabilitySummary = update.geneticViabilitySummary; return { count: 1 }; },
          update: async ({ data: update }: any) => { Object.assign(attempt, update); return attempt; },
        },
        dog: { findMany: async ({ where, select }: any) => where.id.in.map((id: string) => select?.colorGenotype ? { ...(id === attempt.sireId ? attempt.sire : attempt.dam), breedCode2: attempt.breedCode2 } : { id, sireId: null, damId: null, coiPercent: 0 }), createMany: async ({ data: rows }: any) => { puppies = rows; return { count: rows.length }; } },
        dogRegistrationReservation: { createMany: async () => ({ count: 1 }) },
        litter: { findUnique: async () => null, create: async ({ data: row }: any) => ({ id: row.id }) },
        dogHealthConditionTruth: { findMany: async () => [], createMany: async () => ({ count: 1 }) },
        dogInfectiousDiseaseStatus: { findUnique: async () => null },
      };
      const result = await operation(tx);
      storedEvent = event; storedAttempt = attempt; storedPuppies = puppies;
      return result;
    });
    queue = run.catch(() => undefined); return run;
  } };
  globalThis.__prisma = fakeDb as never;
  const { rollBreedingCandidateCount } = await import("../server/services/breeding.service");
  const { resolveReproductiveEmergencyEvent } = await import("../server/services/reproductiveEmergencyResolution.service");
  for (const [treated, singleton] of [[true, false], [false, false], [true, true], [false, true]] as const) {
    let chosen: { seed: number; plan: ReturnType<typeof prepareOrdinaryWhelpColor> } | undefined;
    for (let seed = 1; seed < 10000; seed++) {
      const candidateCount = rollBreedingCandidateCount(seed);
      const plan = prepareOrdinaryWhelpColor({ attemptId: "attempt-1", breedCode2, revision, candidateCount, sire: sireColor, dam: damColor, profileLoader: () => profile });
      if (!plan.summary.geneticEmbryonicLossCount || (singleton ? plan.survivors.length !== 1 : plan.survivors.length < 2)) continue;
      const outcome = resolveReproductiveEmergencyOutcome({ rngSeed: seed, treatmentAuthorized: treated, intendedPuppyCount: plan.survivors.length });
      if (outcome.damOutcome === "SURVIVED" && outcome.reproductiveConsequence !== "PERMANENT_BREEDING_RESTRICTION" && outcome.survivingPuppyCount > 0) { chosen = { seed, plan }; break; }
    }
    assert(chosen);
    const { seed, plan } = chosen;
    storedAttempt = { id: "attempt-1", sireId: "sire", damId: "dam", breedCode2, createdEpoch: 0, pregCheckEpoch: 1, dueEpoch: 2, checkedEpoch: 1, whelpedEpoch: null, isPregnant: true, status: "REPRODUCTIVE_EMERGENCY", rngSeed: seed, litterId: null, createdByKennelId: null, colorViabilityPolicy: "PROSPECTIVE", colorDatasetRevision: revision, geneticViabilitySummary: null, sire: { id: "sire", ...conformation, ...sireColor }, dam: { id: "dam", ...conformation, ...damColor } };
    storedEvent = { id: "event-1", breedingAttemptId: "attempt-1", status: treated ? "TREATMENT_AUTHORIZED" : "TREATMENT_DECLINED", ledgerTransactionId: treated ? "ledger" : null, treatmentAuthorizedEpoch: treated ? 1 : null, rngSeed: seed, intendedPuppyCount: plan.survivors.length, rulesetVersion: "reproductive-emergency-v1", kennelIdAtEvent: null, damId: "dam", dam: { id: "dam" } };
    const actualRuleset = (await import("@showring/rules")).REPRODUCTIVE_EMERGENCY_RULESET_VERSION;
    storedEvent.rulesetVersion = actualRuleset;
    const expected = resolveReproductiveEmergencyOutcome({ rngSeed: seed, treatmentAuthorized: treated, intendedPuppyCount: plan.survivors.length, rulesetVersion: actualRuleset });
    const request = { eventId: "event-1", currentEpoch: 3, resolutionMode: treated ? "TREATED" as const : "UNTREATED" as const, ...(treated ? {} : { untreatedReason: "PLAYER_DECLINED" as const }) };
    failEventUpdate = true;
    await assert.rejects(() => resolveReproductiveEmergencyEvent(request), /injected event failure/);
    assert.equal(storedAttempt.geneticViabilitySummary, null, "summary rolls back with emergency failure");
    assert.equal(storedEvent.status, treated ? "TREATMENT_AUTHORIZED" : "TREATMENT_DECLINED");
    failEventUpdate = false;
    const [first, retry] = await Promise.all([resolveReproductiveEmergencyEvent(request), resolveReproductiveEmergencyEvent(request)]);
    assert.equal(first.alreadyResolved, false); assert.equal(retry.alreadyResolved, true);
    assert.deepEqual(storedAttempt.geneticViabilitySummary, plan.summary);
    assert.equal(storedEvent.intendedPuppyCount, plan.survivors.length);
    assert.equal(storedEvent.survivingPuppyCount, expected.survivingPuppyCount);
    assert.equal(storedEvent.damOutcome, expected.damOutcome);
    assert.deepEqual(storedPuppies.map((p) => p.colorGenotype), plan.survivors.slice(0, expected.survivingPuppyCount).map((p) => p.persistence.colorGenotype));
    assert.deepEqual(storedPuppies.map((p) => p.litterOrder), storedPuppies.map((_, index) => index + 1));
  }
  for (const treated of [true, false]) {
    let seed = 1;
    while (true) {
      const outcome = resolveReproductiveEmergencyOutcome({ rngSeed: seed, treatmentAuthorized: treated, intendedPuppyCount: 1 });
      if (outcome.damOutcome === "SURVIVED" && outcome.reproductiveConsequence !== "PERMANENT_BREEDING_RESTRICTION") break;
      seed++;
    }
    storedAttempt = { id: "attempt-1", sireId: "sire", damId: "dam", breedCode2, createdEpoch: 0, pregCheckEpoch: 1, dueEpoch: 2, checkedEpoch: 1, whelpedEpoch: null, isPregnant: true, status: "REPRODUCTIVE_EMERGENCY", rngSeed: seed, litterId: null, createdByKennelId: null, colorViabilityPolicy: "PROSPECTIVE", colorDatasetRevision: revision, geneticViabilitySummary: null, sire: { id: "sire", ...conformation, ...sireColor }, dam: { id: "dam", ...conformation, ...sireColor } };
    storedPuppies = [];
    storedEvent = { id: "event-1", breedingAttemptId: "attempt-1", status: treated ? "TREATMENT_AUTHORIZED" : "TREATMENT_DECLINED", ledgerTransactionId: treated ? "ledger" : null, treatmentAuthorizedEpoch: treated ? 1 : null, rngSeed: seed, intendedPuppyCount: 0, rulesetVersion: (await import("@showring/rules")).REPRODUCTIVE_EMERGENCY_RULESET_VERSION, kennelIdAtEvent: null, damId: "dam", dam: { id: "dam" } };
    const expected = resolveReproductiveEmergencyOutcome({ rngSeed: seed, treatmentAuthorized: treated, intendedPuppyCount: 1 });
    await resolveReproductiveEmergencyEvent({ eventId: "event-1", currentEpoch: 3, resolutionMode: treated ? "TREATED" : "UNTREATED", ...(treated ? {} : { untreatedReason: "PLAYER_DECLINED" as const }) });
    assert.equal(storedEvent.damOutcome, expected.damOutcome);
    assert.equal(storedEvent.survivingPuppyCount, 0);
    assert.equal(storedEvent.puppyOutcome, null);
    assert.equal(storedEvent.puppyOutcomeRoll, null);
    assert.equal(storedPuppies.length, 0);
    assert.equal(storedAttempt.geneticViabilitySummary.geneticEmbryonicLossCount, rollBreedingCandidateCount(seed));
  }
  console.log("Emergency Color treated/untreated transaction, zero survivors, rollback and retry checks passed (mock transaction).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
