import { Prisma } from "@prisma/client";
import { GENETIC_VIABILITY_COLOR_HH_CAUSE, GENETIC_VIABILITY_RULESET_V1, type filterOffspringColorCandidates } from "./geneticViability.service";

export type GeneticViabilitySummary = ReturnType<typeof filterOffspringColorCandidates>["summary"];
const summaryKeys = ["candidateCount", "geneticEmbryonicLossCount", "losses", "geneticallyViableCandidateCount", "retainedCandidateCount", "rulesetVersion", "policy"] as const;
const lossKeys = ["classification", "cause", "count"] as const;
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Validates the complete Stage 13D summary without inferring or repairing outcomes. */
export function validateGeneticViabilitySummary(value: unknown): asserts value is GeneticViabilitySummary {
  if (!value || typeof value !== "object" || Array.isArray(value) || !hasExactKeys(value as Record<string, unknown>, summaryKeys)) throw new Error("Genetic viability summary: invalid fields.");
  const s = value as Record<string, unknown>;
  if (s.rulesetVersion !== GENETIC_VIABILITY_RULESET_V1) throw new Error("Genetic viability summary: unsupported ruleset version.");
  if (s.policy !== "PROSPECTIVE" && s.policy !== "GRANDFATHERED") throw new Error("Genetic viability summary: invalid policy.");
  if (!isCount(s.candidateCount) || s.candidateCount === 0 || !isCount(s.geneticEmbryonicLossCount) || !isCount(s.retainedCandidateCount) || !Array.isArray(s.losses)) throw new Error("Genetic viability summary: invalid counts.");
  let totalLosses = 0;
  const seen = new Set<string>();
  for (const item of s.losses) {
    if (!item || typeof item !== "object" || Array.isArray(item) || !hasExactKeys(item as Record<string, unknown>, lossKeys)) throw new Error("Genetic viability summary: invalid loss fields.");
    const loss = item as Record<string, unknown>;
    if (loss.classification !== "EMBRYONIC_LOSS" || loss.cause !== GENETIC_VIABILITY_COLOR_HH_CAUSE || !isCount(loss.count) || loss.count === 0 || seen.has(loss.cause)) throw new Error("Genetic viability summary: invalid loss classification, cause or count.");
    seen.add(loss.cause); totalLosses += loss.count;
    if (!Number.isSafeInteger(totalLosses)) throw new Error("Genetic viability summary: invalid loss total.");
  }
  if (totalLosses !== s.geneticEmbryonicLossCount || s.candidateCount !== s.geneticEmbryonicLossCount + s.retainedCandidateCount) throw new Error("Genetic viability summary: inconsistent counts.");
  if (s.policy === "PROSPECTIVE") {
    if (!isCount(s.geneticallyViableCandidateCount) || s.geneticallyViableCandidateCount !== s.retainedCandidateCount) throw new Error("Genetic viability summary: inconsistent prospective viability count.");
  } else if (s.geneticallyViableCandidateCount !== null || s.geneticEmbryonicLossCount !== 0 || s.retainedCandidateCount !== s.candidateCount) {
    throw new Error("Genetic viability summary: invalid grandfathered outcome.");
  }
}

/** Call inside the reproductive resolution transaction; an existing summary is never overwritten. */
export async function finalizeGeneticViabilitySummary(args: { tx: Prisma.TransactionClient; attemptId: string; referenceRevision: string | null; summary: unknown }): Promise<void> {
  const { tx, attemptId, referenceRevision, summary } = args;
  if (typeof attemptId !== "string" || !attemptId.trim() || attemptId.trim() !== attemptId) throw new Error("Genetic viability summary: invalid attempt identity.");
  validateGeneticViabilitySummary(summary);
  if (referenceRevision !== null && (typeof referenceRevision !== "string" || !referenceRevision.trim() || referenceRevision !== referenceRevision.trim())) throw new Error("Genetic viability summary: invalid reference revision.");
  if (summary.policy === "PROSPECTIVE" && referenceRevision === null) throw new Error("Genetic viability summary: prospective policy requires a pinned revision.");
  const policyWhere: Prisma.BreedingAttemptWhereInput = summary.policy === "PROSPECTIVE"
    ? { colorViabilityPolicy: "PROSPECTIVE", colorDatasetRevision: referenceRevision }
    : referenceRevision === null
      ? { OR: [{ colorViabilityPolicy: null }, { colorViabilityPolicy: "GRANDFATHERED" }], colorDatasetRevision: null }
      : { colorViabilityPolicy: "GRANDFATHERED", colorDatasetRevision: referenceRevision };
  const result = await tx.breedingAttempt.updateMany({
    where: { id: attemptId, geneticViabilitySummary: { equals: Prisma.DbNull }, ...policyWhere },
    data: { geneticViabilitySummary: summary },
  });
  if (result.count !== 1) throw new Error("Genetic viability summary: attempt missing, policy or revision mismatch, or summary already finalized.");
}
