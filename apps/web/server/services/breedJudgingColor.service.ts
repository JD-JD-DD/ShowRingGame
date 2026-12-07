import { isDeepStrictEqual } from "node:util";
import { evaluateColorCompliance, type ColorComplianceOutcome } from "./colorComplianceEvaluator.service";
import type { loadColorComplianceReference } from "./colorComplianceReference.service";
import type { Prisma } from "@prisma/client";

type Reference = ReturnType<typeof loadColorComplianceReference>;
type ColorEntry = { id: string; dog: { breedCode2: string; colorPhenotype: unknown; colorDatasetRevision: string | null } };
type Dq = Extract<ColorComplianceOutcome, { status: "DISQUALIFIED" }>;

/** Partition before invoking the existing competitive scoring authority. */
export function partitionBreedJudgingColor<T extends ColorEntry>(entries: readonly T[], activationState: string, reference: Reference): { competitive: T[]; disqualified: Array<{ entry: T; outcome: Dq }> } {
  const competitive: T[] = [], disqualified: Array<{ entry: T; outcome: Dq }> = [];
  for (const entry of entries) {
    const outcome = evaluateColorCompliance({ breedCode2: entry.dog.breedCode2, activationState, phenotype: entry.dog.colorPhenotype, ...reference });
    if (outcome.status === "DISQUALIFIED") disqualified.push({ entry, outcome }); else competitive.push(entry);
  }
  return { competitive, disqualified };
}

export function colorJudgingInputsAreCurrent(prepared: { activationState: string; dogs: Array<{ id: string; breedCode2: string; colorPhenotype: unknown; colorDatasetRevision: string | null }> }, current: typeof prepared): boolean {
  if (prepared.activationState !== current.activationState || prepared.dogs.length !== current.dogs.length) return false;
  const byId = new Map(current.dogs.map((dog) => [dog.id, dog]));
  return prepared.dogs.every((dog) => { const now = byId.get(dog.id); return !!now && dog.breedCode2 === now.breedCode2 && dog.colorDatasetRevision === now.colorDatasetRevision && isDeepStrictEqual(dog.colorPhenotype, now.colorPhenotype); });
}

/** Noncompetitive zeroes satisfy required storage columns and are not scored results. */
export function makeColorDqResult(args: { entry: { id: string; dogId: string; kennelId: string; enteredKennelId: string | null; enteredKennelName: string | null; enteredKennelSlug: string | null }; outcome: Dq; showDayId: string; judgingBlockId: string; breedCode2: string; judgeId: string; uniqueKennelsInCompetition: number; currentEpoch: number; scoringVersion: string; profileId: string; rulesVersion: string }): Prisma.ShowResultCreateManyInput {
  const { entry, outcome } = args;
  return { showEntryId: entry.id, showDayId: args.showDayId, judgingBlockId: args.judgingBlockId, dogId: entry.dogId, enteredKennelId: entry.enteredKennelId ?? entry.kennelId, enteredKennelName: entry.enteredKennelName, enteredKennelSlug: entry.enteredKennelSlug, breedCode2: args.breedCode2, judgeId: args.judgeId, finalRank: null, placementCode: null, baseScore: 0, finalScore: 0, dqCode: outcome.dqReasonCode, pointsAwarded: 0, isMajor: false, uniqueKennelsInCompetition: args.uniqueKennelsInCompetition, publishedAtEpoch: args.currentEpoch, scoringVersion: args.scoringVersion, breedJudgingProfileId: args.profileId, breedJudgingRulesVersion: args.rulesVersion, breedJudgingAudit: { colorDisqualification: { ruleId: outcome.ruleId, reason: outcome.playerReason } } };
}
