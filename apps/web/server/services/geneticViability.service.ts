import { COLOR_ALLELES_V1, assertDefinedColorAlleles, resolveColorLocusV1 } from "../../../../packages/rules/engines/colorAlleles.engine";
import type { ColorGenotypeV1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import { generateOffspringColor } from "./colorOffspringGeneration.service";

export const GENETIC_VIABILITY_RULESET_V1 = "showring-genetic-viability-v1" as const;
export const GENETIC_VIABILITY_COLOR_HH_CAUSE = "COLOR_H_H" as const;
export type GeneticViabilityOutcome =
  | { classification: "VIABLE"; rulesetVersion: typeof GENETIC_VIABILITY_RULESET_V1 }
  | { classification: "EMBRYONIC_LOSS"; cause: typeof GENETIC_VIABILITY_COLOR_HH_CAUSE; rulesetVersion: typeof GENETIC_VIABILITY_RULESET_V1 };

/** Checks are ordered by developmental stage and stop at the first lethal outcome. */
export function evaluateGeneticViability(genotype: ColorGenotypeV1): GeneticViabilityOutcome {
  assertDefinedColorAlleles(genotype);
  const embryonicChecks = [() => {
    const h = genotype.loci.find((entry) => entry.locus === "H")!;
    return resolveColorLocusV1(genotype.version, "H", h.alleles) === COLOR_ALLELES_V1.H.states[2] ? GENETIC_VIABILITY_COLOR_HH_CAUSE : null;
  }];
  for (const check of embryonicChecks) {
    const cause = check();
    if (cause) return { classification: "EMBRYONIC_LOSS", cause, rulesetVersion: GENETIC_VIABILITY_RULESET_V1 };
  }
  return { classification: "VIABLE", rulesetVersion: GENETIC_VIABILITY_RULESET_V1 };
}

export type GeneticViabilityPolicy = "PROSPECTIVE" | "GRANDFATHERED";

/** No persistence or activation lookup: the caller supplies the transition policy. */
export function filterOffspringColorCandidates(args: Omit<Parameters<typeof generateOffspringColor>[0], "candidateSlot"> & { candidateSlots: readonly number[]; policy: GeneticViabilityPolicy }) {
  const { candidateSlots, policy, ...input } = args;
  if (policy !== "PROSPECTIVE" && policy !== "GRANDFATHERED") throw new Error("Genetic viability: explicit valid policy is required.");
  if (!Array.isArray(candidateSlots) || !candidateSlots.length || candidateSlots.some((slot) => !Number.isSafeInteger(slot) || slot < 1) || new Set(candidateSlots).size !== candidateSlots.length) throw new Error("Genetic viability: candidate slots must be unique positive integers.");
  const survivors: Array<{ candidateSlot: number } & ReturnType<typeof generateOffspringColor>> = [];
  let lossCount = 0;
  const losses = new Map<Extract<GeneticViabilityOutcome, { classification: "EMBRYONIC_LOSS" }>["cause"], number>();
  for (const candidateSlot of candidateSlots) {
    const candidate = generateOffspringColor({ ...input, candidateSlot });
    if (policy === "PROSPECTIVE") {
      const outcome = evaluateGeneticViability(candidate.genotype);
      if (outcome.classification === "EMBRYONIC_LOSS") { lossCount++; losses.set(outcome.cause, (losses.get(outcome.cause) ?? 0) + 1); continue; }
    }
    survivors.push({ candidateSlot, ...candidate });
  }
  return {
    survivors,
    summary: {
      candidateCount: candidateSlots.length,
      geneticEmbryonicLossCount: lossCount,
      losses: [...losses].map(([cause, count]) => ({ classification: "EMBRYONIC_LOSS" as const, cause, count })),
      geneticallyViableCandidateCount: policy === "PROSPECTIVE" ? survivors.length : null,
      retainedCandidateCount: survivors.length,
      rulesetVersion: GENETIC_VIABILITY_RULESET_V1,
      policy,
    },
  };
}
