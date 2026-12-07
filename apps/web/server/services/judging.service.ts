import { db } from "@/lib/db";
import { compareCompetitiveResults } from "@/lib/showResultPresentation";
import {
  toRulesDogTraits,
  type PersistedDogTraitRecord,
} from "@/server/services/phenotypePersistence.service";
import {
  isProtectedLegacyYear14OrdinaryShowDay,
  requireProtectedLegacyYear14FinalizationJudge,
  requirePersistedCompleteShowDayJudgePanelForBis,
  resolveScheduledGroupJudgeForBreed,
} from "@/server/services/showDayGroupJudgeAssignment.service";
import { ensurePhenotypeHealthTruthsForDogs } from "@/server/services/healthTest.service";
import { getInvitationalClusterId } from "@/server/services/invitational.service";
import { ensureAnnualChampionshipPointSchedulesForEffectiveYear } from "@/server/services/annualChampionshipPointScheduleBuild.service";
import { getPublishedAnnualChampionshipPointSchedule } from "@/server/services/annualChampionshipPointSchedule.service";
import { createInvitationalResultsPublishedNotices } from "@/server/services/kennelNotice.service";
import { refreshPrestigeStatsForShowDay } from "@/server/services/prestige.service";
import {
  promoteGrandChampionTitleForDog,
  recalculateDogTitleProgressForDogs,
} from "@/server/services/titleProgress.service";
import { isChampionOfRecordDog } from "@/lib/dogTitles";
import { processGrandChampionCreditsForShowDay } from "@/server/services/grandChampion.service";
import { getBreedConformationProfileForJudging } from "@/server/services/breedConformationWeightsForJudging.service";
import { createBreedJudgingResultAudit } from "@/server/services/judgingAudit.service";
import { loadColorComplianceReference } from "@/server/services/colorComplianceReference.service";
import { colorJudgingInputsAreCurrent, makeColorDqResult, partitionBreedJudgingColor } from "@/server/services/breedJudgingColor.service";
import {
  BREED_WEIGHTED_JUDGING_SCORING_VERSION,
  canEnterShows,
  combineBreedAndJudgeConformationWeights,
  calculateHigherLevelChampionshipUpgrade,
  DAM_SHOW_POST_WHELP_COOLDOWN_HOURS,
  getChampionshipPointsForCompetition,
  judgeBestInShow,
  judgeBreedBlock,
  judgeGroup,
  MAX_SHOW_AGE_HOURS,
  mapJudgeRosterStyleToJudgeStyle,
  MIN_SHOW_AGE_HOURS,
  type Dog as EngineDog,
  type Judge as EngineJudge,
  type ShowGroupCode,
  resolveBreedGroupNameToCanonicalShowGroupCode,
} from "@showring/rules";
import {
  Prisma,
  ShowDayStatus,
  ShowEntryAbsenceReason,
  ShowEntryStatus,
  ShowJudgingBlockStatus,
} from "@prisma/client";

type DbClient = typeof db | Prisma.TransactionClient;

// Breed blocks persist results one dog at a time and then recalculate title
// progress. Larger entries need more than Prisma's five-second default.
const BREED_BLOCK_TRANSACTION_TIMEOUT_MS = 30_000;
const CLAIMABLE_JUDGING_BLOCK_STATUSES: ShowJudgingBlockStatus[] = [
  ShowJudgingBlockStatus.SCHEDULED,
  ShowJudgingBlockStatus.ENTRY_OPEN,
  ShowJudgingBlockStatus.ENTRY_LOCKED,
];

const showBlockForJudgingArgs =
  Prisma.validator<Prisma.ShowJudgingBlockDefaultArgs>()({
    include: {
      judge: true,
      showDay: {
        include: {
          cluster: true,
        },
      },
      showEntries: {
        include: {
          dog: {
            include: {
              titleProgress: {
                select: {
                  currentTitleCode: true,
                },
              },
              breedingAttemptsAsDam: {
                where: {
                  OR: [
                    { status: "PREGNANT" },
                    { status: "WHELPED", whelpedEpoch: { not: null } },
                  ],
                },
                orderBy: {
                  whelpedEpoch: "desc",
                },
                select: {
                  status: true,
                  dueEpoch: true,
                  whelpedEpoch: true,
                },
              },
              healthConditionTruths: {
                select: {
                  conditionCode: true,
                  geneticLiability: true,
                  environmentModifier: true,
                },
              },
            },
          },
        },
        orderBy: [{ enteredAtEpoch: "asc" }],
      },
    },
  });

type ShowBlockForJudging = Prisma.ShowJudgingBlockGetPayload<
  typeof showBlockForJudgingArgs
>;

type EntryForJudging = ShowBlockForJudging["showEntries"][number];
type JudgeForEngine = {
  id: string;
  name: string;
  style: string | null;
  weightTypeExpression: number;
  weightStructureBalance: number;
  weightMovement: number;
  weightCoatPresentation: number;
  weightTemperamentRingBehavior: number;
  weightConditioningHandling: number;
};
type DogForEngine = PersistedDogTraitRecord & {
  id: string;
  regNumber: string;
  breedCode2: string;
  birthEpoch: number;
  sex: "M" | "F";
  litterId: string | null;
  litterOrder: number | null;
  sireId: string | null;
  damId: string | null;
  breedingAttemptsAsDam?: Array<{
    status: string;
    dueEpoch: number | null;
    whelpedEpoch: number | null;
  }>;
  healthConditionTruths?: Array<{
    conditionCode: string;
    geneticLiability: number;
    environmentModifier: number;
  }>;
};

type EntryPrepSnapshot = {
  conditioningSnapshot: number | null;
  fatigueSnapshot: number | null;
};

export type JudgedShowResultDto = {
  showEntryId: string;
  showDayId: string;
  judgingBlockId: string | null;
  dogId: string;
  breedCode2: string;
  finalRank: number | null;
  placementCode: string | null;
  baseScore: number;
  finalScore: number;
};

export type JudgeShowBlockDto = {
  judgingBlockId: string;
  showDayId: string;
  status: ShowJudgingBlockStatus;
  alreadyPublished: boolean;
  /** A different worker holds the persisted JUDGING claim for this block. */
  alreadyProcessing?: boolean;
  eligibleEntryCount: number;
  ineligibleEntryCount: number;
  results: JudgedShowResultDto[];
};

export type JudgeShowDayDto = {
  showDayId: string;
  status: ShowDayStatus;
  blocks: JudgeShowBlockDto[];
};

function toEngineJudge(judge: JudgeForEngine): EngineJudge {
  return {
    judgeId: judge.id,
    name: judge.name,
    style: mapJudgeRosterStyleToJudgeStyle(judge.style ?? "balanced"),
    categoryWeights: {
      TYPE_EXPRESSION: judge.weightTypeExpression,
      STRUCTURE_BALANCE: judge.weightStructureBalance,
      MOVEMENT: judge.weightMovement,
      COAT_PRESENTATION: judge.weightCoatPresentation,
      TEMPERAMENT_RING_BEHAVIOR: judge.weightTemperamentRingBehavior,
      CONDITIONING_HANDLING: judge.weightConditioningHandling,
    },
  };
}

function toEngineDogRecord(
  dog: DogForEngine,
  prepSnapshot?: EntryPrepSnapshot
): EngineDog {
  const breedingAttemptsAsDam = dog.breedingAttemptsAsDam ?? [];
  const activePregnancy = breedingAttemptsAsDam.find(
    (attempt) => attempt.status === "PREGNANT"
  );
  const latestWhelp = breedingAttemptsAsDam.find(
    (attempt) => attempt.status === "WHELPED" && attempt.whelpedEpoch != null
  );

  return {
    dogId: dog.id,
    regNumber: dog.regNumber,
    breedCode2: dog.breedCode2,
    birthEpoch: dog.birthEpoch,
    sex: dog.sex,
    status: "ALIVE",
    litterId: dog.litterId,
    litterOrder: dog.litterOrder,
    sireId: dog.sireId,
    damId: dog.damId,
    presentation: {
      dueEpoch: activePregnancy?.dueEpoch ?? null,
      lastWhelpedEpoch: latestWhelp?.whelpedEpoch ?? null,
      conditioningSnapshot: prepSnapshot?.conditioningSnapshot ?? null,
      fatigueSnapshot: prepSnapshot?.fatigueSnapshot ?? null,
      phenotypeHealthTruths: dog.healthConditionTruths ?? [],
    },
    traits: toRulesDogTraits(dog),
  };
}

function toEngineDog(
  entry: EntryForJudging,
  healthConditionTruths?: DogForEngine["healthConditionTruths"]
): EngineDog {
  return toEngineDogRecord(
    {
      ...entry.dog,
      healthConditionTruths:
        healthConditionTruths ?? entry.dog.healthConditionTruths,
    },
    {
      conditioningSnapshot: entry.conditioningSnapshot,
      fatigueSnapshot: entry.fatigueSnapshot,
    }
  );
}

function isChampionEntry(entry: EntryForJudging): boolean {
  return isChampionOfRecordDog(entry.dog);
}

async function ensureAndLoadBreedJudgingHealthTruths(
  tx: DbClient,
  dogIds: string[]
): Promise<Map<string, NonNullable<DogForEngine["healthConditionTruths"]>>> {
  const uniqueDogIds = [...new Set(dogIds)];

  if (uniqueDogIds.length === 0) {
    return new Map();
  }

  const healthConditionTruths = await ensurePhenotypeHealthTruthsForDogs(tx, uniqueDogIds);
  const truthsByDogId = new Map<
    string,
    NonNullable<DogForEngine["healthConditionTruths"]>
  >();

  for (const [dogId, truths] of healthConditionTruths) {
    const dogTruths = truthsByDogId.get(dogId) ?? [];
    dogTruths.push(...truths);
    truthsByDogId.set(dogId, dogTruths);
  }

  return truthsByDogId;
}

async function ensureAndLoadGroupJudgingHealthTruths(
  tx: Prisma.TransactionClient,
  dogIds: string[]
): Promise<Map<string, NonNullable<DogForEngine["healthConditionTruths"]>>> {
  const uniqueDogIds = [...new Set(dogIds)];

  if (uniqueDogIds.length === 0) {
    return new Map();
  }

  await ensurePhenotypeHealthTruthsForDogs(tx, uniqueDogIds);
  const healthConditionTruths = await tx.dogHealthConditionTruth.findMany({ where: { dogId: { in: uniqueDogIds } }, select: { dogId: true, conditionCode: true, geneticLiability: true, environmentModifier: true } });
  const truthsByDogId = new Map<
    string,
    NonNullable<DogForEngine["healthConditionTruths"]>
  >();

  for (const truth of healthConditionTruths) {
    const dogTruths = truthsByDogId.get(truth.dogId) ?? [];
    dogTruths.push(truth);
    truthsByDogId.set(truth.dogId, dogTruths);
  }

  return truthsByDogId;
}

async function ensureAndLoadBestInShowJudgingHealthTruths(
  tx: Prisma.TransactionClient,
  dogIds: string[]
): Promise<Map<string, NonNullable<DogForEngine["healthConditionTruths"]>>> {
  const uniqueDogIds = [...new Set(dogIds)];

  if (uniqueDogIds.length === 0) {
    return new Map();
  }

  await ensurePhenotypeHealthTruthsForDogs(tx, uniqueDogIds);
  const healthConditionTruths = await tx.dogHealthConditionTruth.findMany({ where: { dogId: { in: uniqueDogIds } }, select: { dogId: true, conditionCode: true, geneticLiability: true, environmentModifier: true } });
  const truthsByDogId = new Map<
    string,
    NonNullable<DogForEngine["healthConditionTruths"]>
  >();

  for (const truth of healthConditionTruths) {
    const dogTruths = truthsByDogId.get(truth.dogId) ?? [];
    dogTruths.push(truth);
    truthsByDogId.set(truth.dogId, dogTruths);
  }

  return truthsByDogId;
}

function awardsChampionshipPoints(clusterId: string): boolean {
  return !isInvitationalClusterId(clusterId);
}

function isInvitationalClusterId(clusterId: string): boolean {
  return clusterId.startsWith(getInvitationalClusterId(0).slice(0, -1));
}

async function showDayAwardsChampionshipPoints(args: {
  tx: Prisma.TransactionClient;
  showDayId: string;
}): Promise<boolean> {
  const showDay = await args.tx.showDay.findUnique({
    where: { id: args.showDayId },
    select: {
      clusterId: true,
    },
  });

  if (!showDay) {
    throw new Error("Show day not found.");
  }

  return awardsChampionshipPoints(showDay.clusterId);
}

function getFinalsPointsForClassDog(args: {
  isClassDog: boolean;
  rank: number | null;
  dogsInCompetition: number | null;
}): number {
  if (!args.isClassDog || args.rank == null || args.dogsInCompetition == null) {
    return 0;
  }

  const dogsDefeated = args.dogsInCompetition - args.rank;

  if (dogsDefeated <= 0) {
    return 0;
  }

  return getChampionshipPointsForCompetition(args.dogsInCompetition);
}

async function loadShowDayWinnersPointFacts(args: {
  tx: Prisma.TransactionClient;
  showDayId: string;
}) {
  const awards = await args.tx.showAward.findMany({
    where: {
      showDayId: args.showDayId,
      awardGroup: "WINNERS",
      awardCode: { in: ["WD", "WB"] },
    },
    select: {
      dogId: true,
      breedCode2: true,
      pointsAwarded: true,
      dog: { select: { breed: { select: { groupName: true } } } },
    },
  });
  return awards.map((award) => ({
    dogId: award.dogId,
    breedCode2: award.breedCode2,
    pointsAwarded: award.pointsAwarded,
    groupCode: resolveBreedGroupNameToCanonicalShowGroupCode(
      award.dog.breed.groupName
    ),
  }));
}

async function getClassDogIdsForShowDay(args: {
  tx: Prisma.TransactionClient;
  showDayId: string;
  dogIds: string[];
}): Promise<Set<string>> {
  const dogIds = [...new Set(args.dogIds)];

  if (dogIds.length === 0) {
    return new Set();
  }

  const classAwards = await args.tx.showAward.findMany({
    where: {
      showDayId: args.showDayId,
      dogId: {
        in: dogIds,
      },
      awardGroup: {
        in: ["DOG_CLASS", "BITCH_CLASS", "WINNERS"],
      },
    },
    select: {
      dogId: true,
    },
  });

  return new Set(classAwards.map((award) => award.dogId));
}

async function updateShowResultsAndTitleProgressForAwards(args: {
  client: DbClient;
  awards: Array<{
    showResultId?: string | null;
    dogId: string;
    pointsAwarded?: number;
  }>;
}) {
  const pointAwards = args.awards.filter(
    (award) => award.showResultId && (award.pointsAwarded ?? 0) > 0
  );

  if (pointAwards.length === 0) {
    return;
  }

  const maxPointsByResultId = new Map<string, number>();

  for (const award of pointAwards) {
    const showResultId = award.showResultId;

    if (!showResultId) {
      continue;
    }

    maxPointsByResultId.set(
      showResultId,
      Math.max(maxPointsByResultId.get(showResultId) ?? 0, award.pointsAwarded ?? 0)
    );
  }

  for (const [showResultId, pointsAwarded] of maxPointsByResultId.entries()) {
    await args.client.showResult.updateMany({
      where: {
        id: showResultId,
        pointsAwarded: {
          lt: pointsAwarded,
        },
      },
      data: {
        pointsAwarded,
        isMajor: pointsAwarded >= 3,
      },
    });
  }

  await recalculateDogTitleProgressForDogs({
    tx: args.client,
    dogIds: pointAwards.map((award) => award.dogId),
  });
}

function canBlockMoveToJudging(
  block: ShowBlockForJudging,
  currentEpoch: number
): boolean {
  if (currentEpoch < block.startEpoch) {
    return false;
  }

  if (block.status === "ENTRY_LOCKED" || block.status === "JUDGING") {
    return true;
  }

  return (
    currentEpoch >= block.startEpoch &&
    (block.status === "SCHEDULED" || block.status === "ENTRY_OPEN")
  );
}

type BlockJudgingReasonCode =
  | "ELIGIBLE"
  | "ENTRY_NOT_ENTERED"
  | "BREED_MISMATCH"
  | "PREGNANT_AT_SHOW"
  | "POST_WHELP_REST_AT_SHOW"
  | "DECEASED_BEFORE_SHOW"
  | "UNDER_MINIMUM_SHOW_AGE"
  | "OVER_MAXIMUM_SHOW_AGE"
  | "OWNERSHIP_CHANGED"
  | "LIFECYCLE_UNAVAILABLE";

type BlockJudgingEntryDisposition =
  | {
      isEligible: true;
      reasonCode: "ELIGIBLE";
      statusToPersist: null;
      absenceReason: null;
    }
  | {
      isEligible: false;
      reasonCode: Exclude<BlockJudgingReasonCode, "ELIGIBLE">;
      statusToPersist: ShowEntryStatus | null;
      absenceReason: ShowEntryAbsenceReason | null;
    };

export function getBlockJudgingEntryDisposition(
  entry: EntryForJudging,
  block: ShowBlockForJudging
): BlockJudgingEntryDisposition {
  if (entry.entryStatus !== "ENTERED") {
    return {
      isEligible: false,
      reasonCode: "ENTRY_NOT_ENTERED",
      statusToPersist: null,
      absenceReason: null,
    };
  }

  if (entry.breedCode2 !== block.breedCode2) {
    return {
      isEligible: false,
      reasonCode: "BREED_MISMATCH",
      statusToPersist: "INELIGIBLE",
      absenceReason: null,
    };
  }

  const latestWhelp = entry.dog.breedingAttemptsAsDam.find(
    (attempt) => attempt.status === "WHELPED" && attempt.whelpedEpoch != null
  );
  const isPregnantAtShowTime = entry.dog.breedingAttemptsAsDam.some(
    (attempt) => attempt.status === "PREGNANT"
  );
  const inPostWhelpRestAtShowTime =
    latestWhelp?.whelpedEpoch != null &&
    block.startEpoch <
      latestWhelp.whelpedEpoch + DAM_SHOW_POST_WHELP_COOLDOWN_HOURS;
  const diedBeforeOrAtBlockStart =
    entry.dog.lifecycleState === "DECEASED" &&
    entry.dog.deathEpoch !== null &&
    entry.dog.deathEpoch <= block.startEpoch;
  const ownershipChanged = entry.dog.ownerKennelId !== entry.kennelId;
  const showAgeHours = block.startEpoch - entry.dog.birthEpoch;
  const underMinimumShowAge = showAgeHours < MIN_SHOW_AGE_HOURS;
  const overMaximumShowAge = showAgeHours > MAX_SHOW_AGE_HOURS;
  const aliveAtBlockStart =
    entry.dog.lifecycleState === "ALIVE" ||
    (entry.dog.lifecycleState === "DECEASED" &&
      entry.dog.deathEpoch !== null &&
      entry.dog.deathEpoch > block.startEpoch);
  const showEligibleAtBlockStart = canEnterShows(
    block.startEpoch,
    entry.dog.birthEpoch,
    aliveAtBlockStart ? "ALIVE" : entry.dog.lifecycleState,
    {
      isPregnant: isPregnantAtShowTime,
      lastWhelpedEpoch: latestWhelp?.whelpedEpoch ?? null,
    }
  );

  if (ownershipChanged) {
    return {
      isEligible: false,
      reasonCode: "OWNERSHIP_CHANGED",
      statusToPersist: "ABSENT",
      absenceReason: "OWNERSHIP_CHANGED",
    };
  }

  if (diedBeforeOrAtBlockStart) {
    return {
      isEligible: false,
      reasonCode: "DECEASED_BEFORE_SHOW",
      statusToPersist: "ABSENT",
      absenceReason: "DECEASED_BEFORE_SHOW",
    };
  }

  if (isPregnantAtShowTime) {
    return {
      isEligible: false,
      reasonCode: "PREGNANT_AT_SHOW",
      statusToPersist: "ABSENT",
      absenceReason: "PREGNANT_AT_SHOW",
    };
  }

  if (inPostWhelpRestAtShowTime) {
    return {
      isEligible: false,
      reasonCode: "POST_WHELP_REST_AT_SHOW",
      statusToPersist: "ABSENT",
      absenceReason: "POST_WHELP_REST_AT_SHOW",
    };
  }

  if (underMinimumShowAge) {
    return {
      isEligible: false,
      reasonCode: "UNDER_MINIMUM_SHOW_AGE",
      statusToPersist: "ABSENT",
      absenceReason: "UNDER_MINIMUM_SHOW_AGE",
    };
  }

  if (overMaximumShowAge) {
    return {
      isEligible: false,
      reasonCode: "OVER_MAXIMUM_SHOW_AGE",
      statusToPersist: "ABSENT",
      absenceReason: "OVER_MAXIMUM_SHOW_AGE",
    };
  }

  if (!aliveAtBlockStart || !showEligibleAtBlockStart) {
    return {
      isEligible: false,
      reasonCode: "LIFECYCLE_UNAVAILABLE",
      statusToPersist: "ABSENT",
      absenceReason: "LIFECYCLE_UNAVAILABLE",
    };
  }

  return {
    isEligible: true,
    reasonCode: "ELIGIBLE",
    statusToPersist: null,
    absenceReason: null,
  };
}

async function cancelReadyEmptyShowDay(args: {
  tx: Prisma.TransactionClient;
  showDayId: string;
  currentEpoch: number;
}): Promise<boolean> {
  const showDay = await args.tx.showDay.findUnique({
    where: { id: args.showDayId },
    select: {
      scheduledEpoch: true,
      status: true,
      _count: {
        select: {
          showEntries: {
            where: {
              entryStatus: {
                in: ["ENTERED", "JUDGED"],
              },
            },
          },
          showResults: true,
        },
      },
    },
  });

  if (
    !showDay ||
    showDay.status === "RESULTS_PUBLISHED" ||
    showDay.status === "CANCELLED" ||
    args.currentEpoch < showDay.scheduledEpoch ||
    showDay._count.showEntries > 0 ||
    showDay._count.showResults > 0
  ) {
    return false;
  }

  // TODO: Replace CANCELLED with an explicit NO_ENTRIES status when the show
  // lifecycle enum grows one.
  await args.tx.showJudgingBlock.updateMany({
    where: {
      showDayId: args.showDayId,
      status: {
        notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
      },
      showEntries: {
        none: {
          entryStatus: {
            in: ["ENTERED", "JUDGED"],
          },
        },
      },
    },
    data: {
      status: "CANCELLED",
    },
  });

  await args.tx.showDay.update({
    where: { id: args.showDayId },
    data: { status: "CANCELLED" },
  });

  return true;
}

function mapPersistedResult(result: {
  showEntryId: string;
  showDayId: string;
  judgingBlockId: string | null;
  dogId: string;
  breedCode2: string;
  finalRank: number | null;
  placementCode: string | null;
  baseScore: number;
  finalScore: number;
  dqCode: string | null;
}): JudgedShowResultDto {
  return {
    showEntryId: result.showEntryId,
    showDayId: result.showDayId,
    judgingBlockId: result.judgingBlockId,
    dogId: result.dogId,
    breedCode2: result.breedCode2,
    finalRank: result.finalRank,
    placementCode: result.placementCode,
    baseScore: result.baseScore,
    finalScore: result.finalScore,
  };
}

async function listPersistedBlockResults(
  tx: Prisma.TransactionClient,
  judgingBlockId: string
): Promise<JudgedShowResultDto[]> {
  const results = await tx.showResult.findMany({
    where: { judgingBlockId },
    orderBy: [{ finalRank: "asc" }],
    select: {
      showEntryId: true,
      showDayId: true,
      judgingBlockId: true,
      dogId: true,
      breedCode2: true,
      finalRank: true,
      placementCode: true,
      baseScore: true,
      finalScore: true,
      dqCode: true,
    },
  });

  return results.sort(compareCompetitiveResults).map(mapPersistedResult);
}

async function repairPublishedBlockState(args: {
  tx: Prisma.TransactionClient;
  block: ShowBlockForJudging;
  currentEpoch: number;
}): Promise<JudgeShowBlockDto> {
  const { tx, block, currentEpoch } = args;
  const persistedResults = await listPersistedBlockResults(tx, block.id);
  const existingAwardCount = await tx.showAward.count({
    where: { judgingBlockId: block.id },
  });

  if (existingAwardCount === 0) {
    throw new Error(
      "Show judging block has persisted results but no persisted awards."
    );
  }

  const judgedEntryIds = persistedResults
    .map((result) => result.showEntryId)
    .filter((showEntryId): showEntryId is string => Boolean(showEntryId));
  const publishedAtEpoch = block.publishedAtEpoch ?? currentEpoch;

  if (judgedEntryIds.length > 0) {
    await tx.showEntry.updateMany({
      where: { id: { in: judgedEntryIds } },
      data: { entryStatus: "JUDGED" },
    });
  }

  await tx.showJudgingBlock.update({
    where: { id: block.id },
    data: {
      status: "RESULTS_PUBLISHED",
      publishedAtEpoch,
    },
  });

  return {
    judgingBlockId: block.id,
    showDayId: block.showDayId,
    status: ShowJudgingBlockStatus.RESULTS_PUBLISHED,
    alreadyPublished: true,
    eligibleEntryCount: persistedResults.length,
    ineligibleEntryCount: block.showEntries.filter(
      (entry) => entry.entryStatus === "INELIGIBLE"
    ).length,
    results: persistedResults,
  };
}

async function getAlreadyPublishedBlockResult(
  block: ShowBlockForJudging
): Promise<JudgeShowBlockDto> {
  return db.$transaction(
    async (tx) => ({
      judgingBlockId: block.id,
      showDayId: block.showDayId,
      status: block.status,
      alreadyPublished: true,
      eligibleEntryCount: block.showEntries.filter(
        (entry) => entry.entryStatus === "JUDGED"
      ).length,
      ineligibleEntryCount: block.showEntries.filter(
        (entry) => entry.entryStatus === "INELIGIBLE"
      ).length,
      results: await listPersistedBlockResults(tx, block.id),
    }),
    { timeout: BREED_BLOCK_TRANSACTION_TIMEOUT_MS }
  );
}

async function maybeCompleteCluster(
  tx: Prisma.TransactionClient,
  clusterId: string
): Promise<boolean> {
  const remainingDays = await tx.showDay.count({
    where: {
      clusterId,
      status: {
        notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
      },
    },
  });

  if (remainingDays === 0) {
    await tx.showCluster.update({
      where: { id: clusterId },
      data: { status: "COMPLETE" },
    });

    return true;
  }

  return false;
}

async function maybePublishShowDay(args: {
  tx: Prisma.TransactionClient;
  showDayId: string;
}): Promise<void> {
  const { tx, showDayId } = args;

  const showDay = await tx.showDay.findUnique({
    where: { id: showDayId },
    select: { clusterId: true, status: true },
  });

  if (!showDay || showDay.status === "CANCELLED" || showDay.status === "RESULTS_PUBLISHED") {
    return;
  }

  const totalBlocks = await tx.showJudgingBlock.count({
    where: { showDayId },
  });
  const remainingBlocks = await tx.showJudgingBlock.count({
    where: {
      showDayId,
      status: {
        notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
      },
    },
  });

  if (totalBlocks > 0 && remainingBlocks === 0) {
    if (showDay.status !== "JUDGING") {
      await tx.showDay.update({
        where: { id: showDayId },
        data: { status: "JUDGING" },
      });
    }

    return;
  }

  if (showDay.status !== "JUDGING") {
    await tx.showDay.update({
      where: { id: showDayId },
      data: { status: "JUDGING" },
    });
  }
}

export async function judgeShowBlock(args: {
  judgingBlockId: string;
  currentEpoch: number;
}): Promise<JudgeShowBlockDto> {
  const { judgingBlockId, currentEpoch } = args;
  const initialBlock = await db.showJudgingBlock.findUnique({
    where: { id: judgingBlockId },
    select: { status: true, showDay: { select: { status: true } } },
  });

  if (!initialBlock) {
    throw new Error("Show judging block not found.");
  }

  if (initialBlock.status === "RESULTS_PUBLISHED" || initialBlock.showDay.status === "RESULTS_PUBLISHED") {
    const publishedBlock = await db.showJudgingBlock.findUnique({
      where: { id: judgingBlockId },
      ...showBlockForJudgingArgs,
    });
    if (!publishedBlock) {
      throw new Error("Show judging block not found.");
    }
    return getAlreadyPublishedBlockResult(publishedBlock);
  }

  if (initialBlock.status === "CANCELLED") {
    throw new Error("Cancelled judging blocks cannot be judged.");
  }

  const priorStatus = initialBlock.status;
  const claim = await db.showJudgingBlock.updateMany({
    where: {
      id: judgingBlockId,
      status: { in: CLAIMABLE_JUDGING_BLOCK_STATUSES },
    },
    data: { status: "JUDGING" },
  });

  if (claim.count === 0) {
    const currentBlock = await db.showJudgingBlock.findUnique({
      where: { id: judgingBlockId },
      select: { status: true, showDayId: true },
    });
    if (!currentBlock) {
      throw new Error("Show judging block not found.");
    }
    if (currentBlock.status === "RESULTS_PUBLISHED") {
      const publishedBlock = await db.showJudgingBlock.findUnique({
        where: { id: judgingBlockId },
        ...showBlockForJudgingArgs,
      });
      if (!publishedBlock) {
        throw new Error("Show judging block not found.");
      }
      return getAlreadyPublishedBlockResult(publishedBlock);
    }
    if (currentBlock.status === "JUDGING") {
      return {
        judgingBlockId,
        showDayId: currentBlock.showDayId,
        status: ShowJudgingBlockStatus.JUDGING,
        // Existing callers treat an idempotent no-op as not newly judged.
        alreadyPublished: true,
        alreadyProcessing: true,
        eligibleEntryCount: 0,
        ineligibleEntryCount: 0,
        results: [],
      };
    }
    if (currentBlock.status === "CANCELLED") {
      throw new Error("Cancelled judging blocks cannot be judged.");
    }
    throw new Error("Show judging block is not ready for judging.");
  }

  try {
  const block = await db.showJudgingBlock.findUnique({
    where: { id: judgingBlockId },
    ...showBlockForJudgingArgs,
  });

  if (!block) {
    throw new Error("Show judging block not found.");
  }

  const preparedEntryStatuses = new Map(
    block.showEntries.map((entry) => [entry.id, entry.entryStatus])
  );
  const preparedEligibleEntries = block.showEntries
    .map((entry) => ({ entry, disposition: getBlockJudgingEntryDisposition(entry, block) }))
    .filter((candidate): candidate is { entry: EntryForJudging; disposition: Extract<BlockJudgingEntryDisposition, { isEligible: true }> } => candidate.disposition.isEligible)
    .map((candidate) => candidate.entry);
  const colorReference = loadColorComplianceReference();
  const colorBreed = await db.breed.findUnique({ where: { code2: block.breedCode2 }, select: { colorActivationState: true } });
  if (!colorBreed) throw new Error("Breed missing during Color judging preparation.");
  const preparedColor = { activationState: colorBreed.colorActivationState, dogs: preparedEligibleEntries.map(({ dog }) => ({ id: dog.id, breedCode2: dog.breedCode2, colorPhenotype: dog.colorPhenotype, colorDatasetRevision: dog.colorDatasetRevision })) };
  const colorPartition = partitionBreedJudgingColor(preparedEligibleEntries, preparedColor.activationState, colorReference);
  const preparedHealthTruthsByDogId = await ensureAndLoadBreedJudgingHealthTruths(db, preparedEligibleEntries.map((entry) => entry.dogId));
  const preparedEngineJudge = toEngineJudge(block.judge);
  const preparedShouldAwardChampionshipPoints = awardsChampionshipPoints(block.showDay.cluster.id);
  const preparedChampionshipPointThresholds: Partial<Record<"M" | "F", { onePointThreshold: number; twoPointThreshold: number; threePointThreshold: number; fourPointThreshold: number; fivePointThreshold: number }>> = {};
  if (preparedShouldAwardChampionshipPoints && block.showDay.cluster.year >= 17) {
    const requiredSexes = (["M", "F"] as const).filter((sex) => preparedEligibleEntries.some((entry) => !isChampionEntry(entry) && entry.dog.sex === sex));
    const schedules = await Promise.all(requiredSexes.map((sex) => getPublishedAnnualChampionshipPointSchedule({ client: db as never, effectiveYear: block.showDay.cluster.year, district: block.showDay.cluster.district, breedCode2: block.breedCode2, sex })));
    for (const schedule of schedules) preparedChampionshipPointThresholds[schedule.sex] = schedule;
  }
  const preparedBreedConformationProfile = await getBreedConformationProfileForJudging({ client: db, breedCode2: block.breedCode2 });
  const preparedConformationCategoryWeights = combineBreedAndJudgeConformationWeights({ breedWeights: preparedBreedConformationProfile.conformationWeights, judgeWeights: { TYPE_EXPRESSION: preparedEngineJudge.categoryWeights.TYPE_EXPRESSION, STRUCTURE_BALANCE: preparedEngineJudge.categoryWeights.STRUCTURE_BALANCE, MOVEMENT: preparedEngineJudge.categoryWeights.MOVEMENT, COAT_PRESENTATION: preparedEngineJudge.categoryWeights.COAT_PRESENTATION, TEMPERAMENT_RING_BEHAVIOR: preparedEngineJudge.categoryWeights.TEMPERAMENT_RING_BEHAVIOR } });
  const preparedJudgedBlock = judgeBreedBlock({ judge: preparedEngineJudge, conformationCategoryWeights: preparedConformationCategoryWeights, showEpoch: block.startEpoch, entries: colorPartition.competitive.map((entry) => ({ showEntryId: entry.id, dog: toEngineDog(entry, preparedHealthTruthsByDogId.get(entry.dogId)), isChampion: isChampionEntry(entry) })), championshipPointThresholds: preparedChampionshipPointThresholds });

  return await db.$transaction(async (tx) => {
    const currentBlock = await tx.showJudgingBlock.findUnique({
      where: { id: judgingBlockId },
      select: {
        status: true,
        startEpoch: true,
        showDayId: true,
        showDay: { select: { status: true, cluster: { select: { status: true } } } },
        showEntries: { select: { id: true, entryStatus: true } },
      },
    });

    if (!currentBlock) {
      throw new Error("Show judging block not found.");
    }

    const preparationIsCurrent =
      currentBlock.status === "JUDGING" &&
      currentBlock.startEpoch === block.startEpoch &&
      currentBlock.showDayId === block.showDayId &&
      currentBlock.showEntries.length === preparedEntryStatuses.size &&
      currentBlock.showEntries.every(
        (entry) => preparedEntryStatuses.get(entry.id) === entry.entryStatus
      );

    if (!preparationIsCurrent) {
      throw new Error("Show judging block changed during preparation; retry judging.");
    }

    // Match the activation barrier, then lock and refresh all relevant Dog Color inputs.
    const currentBreed = await tx.$queryRaw<Array<{ colorActivationState: string }>>`SELECT "colorActivationState" FROM "Breed" WHERE "code2" = ${block.breedCode2} FOR SHARE`;
    const dogIds = [...new Set(preparedColor.dogs.map((dog) => dog.id))];
    const currentDogs = dogIds.length ? await tx.$queryRaw<Array<{ id: string; breedCode2: string; colorPhenotype: unknown; colorDatasetRevision: string | null }>>(Prisma.sql`SELECT "id", "breedCode2", "colorPhenotype", "colorDatasetRevision" FROM "Dog" WHERE "id" IN (${Prisma.join(dogIds)}) ORDER BY "id" FOR SHARE`) : [];
    if (currentBreed.length !== 1 || !colorJudgingInputsAreCurrent(preparedColor, { activationState: currentBreed[0].colorActivationState, dogs: currentDogs })) throw new Error("Color judging inputs changed during preparation; retry judging.");

    if (block.showDay.cluster.status === "CANCELLED") {
      throw new Error("Blocks in cancelled clusters cannot be judged.");
    }

    if (block.showDay.status === "CANCELLED") {
      throw new Error("Blocks in cancelled show days cannot be judged.");
    }

    if (block.status === "CANCELLED") {
      throw new Error("Cancelled judging blocks cannot be judged.");
    }

    if (block.status === "RESULTS_PUBLISHED") {
      return {
        judgingBlockId,
        showDayId: block.showDayId,
        status: block.status,
        alreadyPublished: true,
        eligibleEntryCount: block.showEntries.filter(
          (entry) => entry.entryStatus === "JUDGED"
        ).length,
        ineligibleEntryCount: block.showEntries.filter(
          (entry) => entry.entryStatus === "INELIGIBLE"
        ).length,
        results: await listPersistedBlockResults(tx, judgingBlockId),
      };
    }

    if (!canBlockMoveToJudging(block, currentEpoch)) {
      throw new Error("Show judging block is not ready for judging.");
    }

    const existingResultCount = await tx.showResult.count({
      where: { judgingBlockId },
    });

    if (existingResultCount > 0) {
      return repairPublishedBlockState({ tx, block, currentEpoch });
    }

    if (block.showEntries.every((entry) => entry.entryStatus !== "ENTERED")) {
      await tx.showJudgingBlock.update({
        where: { id: judgingBlockId },
        data: { status: "CANCELLED" },
      });
      await cancelReadyEmptyShowDay({
        tx,
        showDayId: block.showDayId,
        currentEpoch,
      });

      return {
        judgingBlockId,
        showDayId: block.showDayId,
        status: ShowJudgingBlockStatus.CANCELLED,
        alreadyPublished: false,
        eligibleEntryCount: 0,
        ineligibleEntryCount: 0,
        results: [],
      };
    }

    await tx.showDay.update({
      where: { id: block.showDayId },
      data: { status: "JUDGING" },
    });

    const evaluatedEntries = block.showEntries.map((entry) => ({
      entry,
      disposition: getBlockJudgingEntryDisposition(entry, block),
    }));
    const eligibleEntries = evaluatedEntries
      .filter(
        (candidate): candidate is {
          entry: EntryForJudging;
          disposition: Extract<BlockJudgingEntryDisposition, { isEligible: true }>;
        } => candidate.disposition.isEligible
      )
      .map((candidate) => candidate.entry);
    const automaticAbsentEntries = evaluatedEntries
      .filter(
        (candidate) => candidate.disposition.statusToPersist === "ABSENT"
      )
      .map((candidate) => ({
        entryId: candidate.entry.id,
        absenceReason: candidate.disposition.absenceReason,
      }))
      .filter(
        (
          candidate
        ): candidate is {
          entryId: string;
          absenceReason: ShowEntryAbsenceReason;
        } => candidate.absenceReason !== null
      );
    const ineligibleEntryIds = evaluatedEntries
      .filter(
        (candidate) => candidate.disposition.statusToPersist === "INELIGIBLE"
      )
      .map((candidate) => candidate.entry.id);

    if (automaticAbsentEntries.length > 0) {
      const absentEntryIdsByReason = new Map<ShowEntryAbsenceReason, string[]>();
      for (const absentEntry of automaticAbsentEntries) {
        const entryIds = absentEntryIdsByReason.get(absentEntry.absenceReason) ?? [];
        entryIds.push(absentEntry.entryId);
        absentEntryIdsByReason.set(absentEntry.absenceReason, entryIds);
      }
      for (const [absenceReason, entryIds] of absentEntryIdsByReason) {
        await tx.showEntry.updateMany({
          where: { id: { in: entryIds }, entryStatus: "ENTERED" },
          data: {
            entryStatus: "ABSENT",
            absenceReason,
          },
        });
      }
    }

    if (ineligibleEntryIds.length > 0) {
      await tx.showEntry.updateMany({
        where: { id: { in: ineligibleEntryIds }, entryStatus: "ENTERED" },
        data: { entryStatus: "INELIGIBLE", absenceReason: null },
      });
    }

    if (eligibleEntries.length === 0) {
      await tx.showJudgingBlock.update({
        where: { id: judgingBlockId },
        data: { status: "CANCELLED" },
      });
      await cancelReadyEmptyShowDay({
        tx,
        showDayId: block.showDayId,
        currentEpoch,
      });

      return {
        judgingBlockId,
        showDayId: block.showDayId,
        status: ShowJudgingBlockStatus.CANCELLED,
        alreadyPublished: false,
        eligibleEntryCount: 0,
        ineligibleEntryCount: ineligibleEntryIds.length,
        results: [],
      };
    }

    const uniqueKennelsInCompetition = new Set(
      colorPartition.competitive.map((entry) => entry.kennelId)
    ).size;
    const healthTruthsByDogId = preparedHealthTruthsByDogId;
    const engineJudge = preparedEngineJudge;
    const shouldAwardChampionshipPoints = preparedShouldAwardChampionshipPoints;
    const championshipPointThresholds = preparedChampionshipPointThresholds;
    const breedConformationProfile = preparedBreedConformationProfile;
    const conformationCategoryWeights = preparedConformationCategoryWeights;
    const judgedBlock = preparedJudgedBlock;
    const resultIdByShowEntryId = new Map<string, string>();
    const judgedEntryIds: string[] = [];
    const pointsByShowEntryId = new Map<string, number>();
    const entryById = new Map(eligibleEntries.map((entry) => [entry.id, entry]));
    for (const award of judgedBlock.awards) {
      if (
        !shouldAwardChampionshipPoints ||
        !award.showEntryId ||
        award.pointsAwarded <= 0
      ) {
        continue;
      }

      pointsByShowEntryId.set(
        award.showEntryId,
        Math.max(
          pointsByShowEntryId.get(award.showEntryId) ?? 0,
          award.pointsAwarded
        )
      );
    }

    const resultsToCreate: Prisma.ShowResultCreateManyInput[] = [];
    for (const { entry, outcome } of colorPartition.disqualified) {
      judgedEntryIds.push(entry.id);
      resultsToCreate.push(makeColorDqResult({ entry, outcome, showDayId: block.showDayId, judgingBlockId, breedCode2: block.breedCode2, judgeId: block.judgeId, uniqueKennelsInCompetition, currentEpoch, scoringVersion: BREED_WEIGHTED_JUDGING_SCORING_VERSION, profileId: breedConformationProfile.profileId, rulesVersion: breedConformationProfile.rulesVersion }));
    }
    for (const result of judgedBlock.results) {
      if (!result.showEntryId) {
        continue;
      }

      judgedEntryIds.push(result.showEntryId);
      const sourceEntry = entryById.get(result.showEntryId);
      const pointsAwarded = pointsByShowEntryId.get(result.showEntryId) ?? 0;
      const breedJudgingAudit = createBreedJudgingResultAudit({
        effectiveConformationWeights: conformationCategoryWeights,
        judge: engineJudge,
        result,
      });
      resultsToCreate.push({
        showEntryId: result.showEntryId,
        showDayId: block.showDayId,
        judgingBlockId,
        dogId: result.dogId,
        enteredKennelId: sourceEntry?.enteredKennelId ?? sourceEntry?.kennelId,
        enteredKennelName: sourceEntry?.enteredKennelName,
        enteredKennelSlug: sourceEntry?.enteredKennelSlug,
        breedCode2: block.breedCode2,
        judgeId: block.judgeId,
        finalRank: result.finalRank,
        placementCode: result.placementCode,
        baseScore: result.baseScore,
        finalScore: result.finalScore,
        pointsAwarded,
        isMajor: pointsAwarded >= 3,
        uniqueKennelsInCompetition,
        publishedAtEpoch: currentEpoch,
        scoringVersion: BREED_WEIGHTED_JUDGING_SCORING_VERSION,
        breedJudgingProfileId: breedConformationProfile.profileId,
        breedJudgingRulesVersion: breedConformationProfile.rulesVersion,
        breedJudgingAudit: breedJudgingAudit as Prisma.InputJsonValue,
      });
    }

    if (resultsToCreate.length > 0) {
      const candidateShowEntryIds = [
        ...new Set(resultsToCreate.map((result) => result.showEntryId)),
      ];
      const existingResults = await tx.showResult.findMany({
        where: { showEntryId: { in: candidateShowEntryIds } },
        select: { id: true, showEntryId: true, judgingBlockId: true },
      });
      const crossBlockResult = existingResults.find(
        (result) => result.judgingBlockId !== judgingBlockId
      );
      if (crossBlockResult) {
        throw new Error(
          `ShowResult consistency error: showEntryId=${crossBlockResult.showEntryId}, existingShowResultId=${crossBlockResult.id}, existingJudgingBlockId=${crossBlockResult.judgingBlockId}, requestedJudgingBlockId=${judgingBlockId}.`
        );
      }
      await tx.showResult.createMany({ data: resultsToCreate });
      const expectedShowEntryIds = new Set(resultsToCreate.map((result) => result.showEntryId));
      const persistedResults = await tx.showResult.findMany({
        where: { showEntryId: { in: [...expectedShowEntryIds] } },
        select: { id: true, showEntryId: true },
      });
      if (persistedResults.length !== expectedShowEntryIds.size) {
        throw new Error("Bulk ShowResult persistence did not return exact ShowEntry coverage.");
      }
      for (const persistedResult of persistedResults) {
        if (!expectedShowEntryIds.delete(persistedResult.showEntryId) || resultIdByShowEntryId.has(persistedResult.showEntryId)) {
          throw new Error("Bulk ShowResult persistence returned an ambiguous ShowEntry mapping.");
        }
        resultIdByShowEntryId.set(persistedResult.showEntryId, persistedResult.id);
      }
      if (expectedShowEntryIds.size > 0) {
        throw new Error("Bulk ShowResult persistence is missing a ShowEntry mapping.");
      }
    }

    const awardsToCreate: Prisma.ShowAwardCreateManyInput[] = [];

    for (const award of judgedBlock.awards) {
      if (!award.showEntryId) {
        continue;
      }

      awardsToCreate.push({
        showResultId: resultIdByShowEntryId.get(award.showEntryId),
        showEntryId: award.showEntryId,
        showDayId: block.showDayId,
        judgingBlockId,
        dogId: award.dogId,
        breedCode2: block.breedCode2,
        judgeId: block.judgeId,
        awardCode: award.awardCode,
        awardGroup: award.awardGroup,
        sex: award.sex,
        rank: award.rank,
        pointsAwarded: shouldAwardChampionshipPoints ? award.pointsAwarded : 0,
        isMajor: shouldAwardChampionshipPoints ? award.isMajor : false,
        dogsInCompetition: award.dogsInCompetition,
        uniqueKennelsInCompetition,
        publishedAtEpoch: currentEpoch,
      });
    }

    if (awardsToCreate.length > 0) {
      await tx.showAward.createMany({ data: awardsToCreate });

      await recalculateDogTitleProgressForDogs({
        tx,
        dogIds: awardsToCreate
          .filter((award) => (award.pointsAwarded ?? 0) > 0)
          .map((award) => award.dogId),
      });
    }

    if (judgedEntryIds.length > 0) {
      await tx.showEntry.updateMany({
        where: { id: { in: judgedEntryIds } },
        data: { entryStatus: "JUDGED" },
      });
    }

    await tx.showJudgingBlock.update({
      where: { id: judgingBlockId },
      data: {
        status: "RESULTS_PUBLISHED",
        publishedAtEpoch: currentEpoch,
      },
    });

    await maybePublishShowDay({
      tx,
      showDayId: block.showDayId,
    });

    return {
      judgingBlockId,
      showDayId: block.showDayId,
      status: ShowJudgingBlockStatus.RESULTS_PUBLISHED,
      alreadyPublished: false,
      eligibleEntryCount: eligibleEntries.length,
      ineligibleEntryCount: ineligibleEntryIds.length,
      results: await listPersistedBlockResults(tx, judgingBlockId),
    };
  }, {
    timeout: BREED_BLOCK_TRANSACTION_TIMEOUT_MS,
  });
  } catch (error) {
    await db.showJudgingBlock.updateMany({
      where: { id: judgingBlockId, status: "JUDGING" },
      data: { status: priorStatus },
    });
    throw error;
  }
}

export async function judgeShowDay(args: {
  showDayId: string;
  currentEpoch: number;
}): Promise<JudgeShowDayDto> {
  const { showDayId, currentEpoch } = args;

  const showDay = await db.showDay.findUnique({
    where: { id: showDayId },
    select: {
      id: true,
      status: true,
      judgingBlocks: {
        orderBy: [
          { startEpoch: "asc" },
          { ringNumber: "asc" },
          { blockOrder: "asc" },
        ],
        select: { id: true },
      },
    },
  });

  if (!showDay) {
    throw new Error("Show day not found.");
  }

  if (showDay.status === "RESULTS_PUBLISHED" && showDay.judgingBlocks.length === 0) {
    return { showDayId, status: showDay.status, blocks: [] };
  }

  if (showDay.judgingBlocks.length === 0) {
    throw new Error("Show day has no judging blocks.");
  }

  const blocks: JudgeShowBlockDto[] = [];

  for (const block of showDay.judgingBlocks) {
    blocks.push(
      await judgeShowBlock({
        judgingBlockId: block.id,
        currentEpoch,
      })
    );
  }

  const updatedShowDay = await db.showDay.findUnique({
    where: { id: showDayId },
    select: { status: true },
  });

  return {
    showDayId,
    status: updatedShowDay?.status ?? showDay.status,
    blocks,
  };
}

async function ensureShowDayBreedBlock(args: {
  showDayId: string;
  breedCode2: string;
  currentEpoch: number;
}): Promise<string> {
  const { showDayId, breedCode2, currentEpoch } = args;

  return db.$transaction(async (tx) => {
    const existingBlock = await tx.showJudgingBlock.findFirst({
      where: {
        showDayId,
        breedCode2,
      },
      select: { id: true, judgeId: true },
    });

    if (existingBlock) {
      const scheduled = await resolveScheduledGroupJudgeForBreed({ tx, showDayId, breedCode2 });
      if (existingBlock.judgeId !== scheduled.judgeId) throw new Error(`Breed block judge mismatch for showDay=${showDayId}, breed=${breedCode2}, group=${scheduled.groupCode}.`);
      await tx.showEntry.updateMany({
        where: {
          showDayId,
          breedCode2,
          judgingBlockId: null,
        },
        data: { judgingBlockId: existingBlock.id },
      });

      return existingBlock.id;
    }

    const showDay = await tx.showDay.findUnique({
      where: { id: showDayId },
      include: { cluster: true },
    });

    if (!showDay) {
      throw new Error("Show day not found.");
    }

    const entryCount = await tx.showEntry.count({
      where: {
        showDayId,
        breedCode2,
        entryStatus: "ENTERED",
      },
    });

    if (entryCount === 0) {
      throw new Error("No entries exist for this breed on this show day.");
    }

    const lastBlock = await tx.showJudgingBlock.findFirst({
      where: { showDayId },
      orderBy: [{ blockOrder: "desc" }],
      select: { blockOrder: true },
    });
    const status =
      showDay.status === "JUDGING" || showDay.status === "ENTRY_LOCKED"
        ? showDay.status
        : currentEpoch >= showDay.scheduledEpoch
          ? "ENTRY_OPEN"
          : "SCHEDULED";
    const scheduled = await resolveScheduledGroupJudgeForBreed({ tx, showDayId, breedCode2 });
    const createdBlock = await tx.showJudgingBlock.create({
      data: {
        showDayId,
        judgeId: scheduled.judgeId,
        breedCode2,
        ringNumber: 1,
        ringName: "Breed Judging",
        startEpoch: showDay.scheduledEpoch,
        classType: "REGULAR",
        blockOrder: (lastBlock?.blockOrder ?? 0) + 1,
        entryCountHint: entryCount,
        status,
      },
      select: { id: true },
    });

    await tx.showEntry.updateMany({
      where: {
        showDayId,
        breedCode2,
        judgingBlockId: null,
      },
      data: { judgingBlockId: createdBlock.id },
    });

    return createdBlock.id;
  });
}

export async function judgeShowDayBreed(args: {
  showDayId: string;
  breedCode2: string;
  currentEpoch: number;
}): Promise<JudgeShowBlockDto> {
  const showDay = await db.showDay.findUnique({
    where: { id: args.showDayId },
    select: { status: true },
  });
  if (showDay?.status === "RESULTS_PUBLISHED") {
    const block = await db.showJudgingBlock.findFirst({
      where: { showDayId: args.showDayId, breedCode2: args.breedCode2.trim().toUpperCase() },
      ...showBlockForJudgingArgs,
    });
    if (!block) throw new Error("No judging block exists for this breed on this finalized show day.");
    return getAlreadyPublishedBlockResult(block);
  }
  const judgingBlockId = await ensureShowDayBreedBlock({
    showDayId: args.showDayId,
    breedCode2: args.breedCode2.trim().toUpperCase(),
    currentEpoch: args.currentEpoch,
  });

  return judgeShowBlock({
    judgingBlockId,
    currentEpoch: args.currentEpoch,
  });
}

function normalizeGroupName(groupName: string | null): string {
  return groupName?.trim() || "Other Breeds";
}

// Finals recalculate championship progress after creating awards. As show history
// grows, that work can exceed Prisma's five-second interactive transaction default.
const FINALS_TRANSACTION_TIMEOUT_MS = 30_000;
// Finalization also refreshes yearly prestige standings. Historical recovery
// can be more expensive than a newly completed show day.
const SHOW_DAY_FINALIZATION_TIMEOUT_MS = 30_000;

type GrandChampionProcessingResult = {
  status: "EXECUTED" | "SKIPPED";
  showDayId: string;
  durationMs: number;
  creditsProcessed: number;
  dogsRecalculated: number;
  promotionsApplied: number;
  skippedReason: string | null;
};

export class ShowDayFinalizationPhaseError extends Error {
  finalizationPhase: string;
  phaseDurationMs: number;
  cause: unknown;

  constructor(args: {
    phaseName: string;
    durationMs: number;
    cause: unknown;
  }) {
    const causeMessage =
      args.cause instanceof Error ? args.cause.message : String(args.cause);

    super(`Show day finalization failed during ${args.phaseName}: ${causeMessage}`);
    this.name = "ShowDayFinalizationPhaseError";
    this.finalizationPhase = args.phaseName;
    this.phaseDurationMs = args.durationMs;
    this.cause = args.cause;
  }
}

async function runShowDayFinalizationPhase<T>(
  args: {
    showDayId: string;
    phaseName: string;
    action: () => Promise<T>;
    getCompletionLogFields?: (result: T) => Record<string, unknown>;
  }
): Promise<T> {
  const startedAtMs = Date.now();
  console.info("publish-show-results finalization phase start", {
    showDayId: args.showDayId,
    phase: args.phaseName,
  });

  try {
    const result = await args.action();
    const durationMs = Date.now() - startedAtMs;
    console.info("publish-show-results finalization phase complete", {
      showDayId: args.showDayId,
      phase: args.phaseName,
      durationMs,
      ...(args.getCompletionLogFields?.(result) ?? {}),
    });
    return result;
  } catch (error) {
    throw new ShowDayFinalizationPhaseError({
      phaseName: args.phaseName,
      durationMs: Date.now() - startedAtMs,
      cause: error,
    });
  }
}

function skippedGrandChampionProcessing(args: {
  showDayId: string;
  skippedReason: string;
  durationMs?: number;
}): GrandChampionProcessingResult {
  return {
    status: "SKIPPED",
    showDayId: args.showDayId,
    durationMs: args.durationMs ?? 0,
    creditsProcessed: 0,
    dogsRecalculated: 0,
    promotionsApplied: 0,
    skippedReason: args.skippedReason,
  };
}

async function processGrandChampionCreditsForFinalizedShowDay(args: {
  showDayId: string;
  currentEpoch: number;
}): Promise<GrandChampionProcessingResult> {
  const startedAtMs = Date.now();
  const remainingEntryBlocks = await db.showJudgingBlock.count({
    where: {
      showDayId: args.showDayId,
      status: {
        notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
      },
      showEntries: {
        some: {},
      },
    },
  });

  if (remainingEntryBlocks > 0) {
    return skippedGrandChampionProcessing({
      showDayId: args.showDayId,
      skippedReason: "show day not fully judged yet",
      durationMs: Date.now() - startedAtMs,
    });
  }

  const grandChampionCredits = await processGrandChampionCreditsForShowDay({
    showDayId: args.showDayId,
    currentEpoch: args.currentEpoch,
  });
  const promotions = [];

  // The batched GCH snapshot filters dogs whose persisted title state is
  // already current. Keep actual promotions sequential to avoid interactive
  // transaction-start contention, and revalidate each one in its transaction.
  for (const promotionCandidate of grandChampionCredits.promotionCandidates) {
    const promotion = await db.$transaction((tx) =>
      promoteGrandChampionTitleForDog({
        tx,
        dogId: promotionCandidate.dogId,
        showDayId: args.showDayId,
        currentEpoch: args.currentEpoch,
        qualification: promotionCandidate.qualification,
      })
    );

    if (promotion) {
      promotions.push(promotion);
    }
  }

  return {
    status: "EXECUTED",
    showDayId: args.showDayId,
    durationMs: Date.now() - startedAtMs,
    creditsProcessed: grandChampionCredits.creditsProcessed,
    dogsRecalculated: grandChampionCredits.dogIds.length,
    promotionsApplied: promotions.length,
    skippedReason: null,
  };
}

async function createGroupAwardsForShowDay(args: {
  showDayId: string;
  judgeId: string;
  judge: EngineJudge;
  currentEpoch: number;
}): Promise<number> {
  return db.$transaction(async (tx) => {
    const existingGroupAwards = await tx.showAward.count({
      where: {
        showDayId: args.showDayId,
        awardGroup: "GROUP",
      },
    });

    if (existingGroupAwards > 0) {
      return 0;
    }

    const showDayTiming = await tx.showDay.findUnique({
      where: { id: args.showDayId },
      select: {
        scheduledEpoch: true,
        judgeId: true,
        cluster: { select: { id: true, year: true } },
        _count: { select: { groupJudgeAssignments: true } },
      },
    });

    if (!showDayTiming) {
      throw new Error("Show day not found.");
    }
    const legacyFinalizationJudge = isProtectedLegacyYear14OrdinaryShowDay({
      cluster: showDayTiming.cluster,
      assignmentCount: showDayTiming._count.groupJudgeAssignments,
    })
      ? requireProtectedLegacyYear14FinalizationJudge({
          cluster: showDayTiming.cluster,
          showDayId: args.showDayId,
          assignmentCount: showDayTiming._count.groupJudgeAssignments,
          judgeId: showDayTiming.judgeId,
          judge: await tx.judge.findUnique({ where: { id: showDayTiming.judgeId } }),
        })
      : null;

    const bobAwards = await tx.showAward.findMany({
      where: {
        showDayId: args.showDayId,
        awardGroup: "BREED",
        awardCode: "BOB",
      },
      select: {
        showEntryId: true,
        showResultId: true,
        dogId: true,
        breedCode2: true,
        showResult: { select: { pointsAwarded: true } },
        showEntry: {
          select: {
            kennelId: true,
            conditioningSnapshot: true,
            fatigueSnapshot: true,
          },
        },
        dog: {
          select: {
            id: true,
            regNumber: true,
            breedCode2: true,
            birthEpoch: true,
            sex: true,
            litterId: true,
            litterOrder: true,
            sireId: true,
            damId: true,
            traitHead: true,
            traitForequarters: true,
            traitHindquarters: true,
            traitGait: true,
            traitCoat: true,
            traitSize: true,
            traitTemperament: true,
            traitShowShine: true,
            traitFeet: true,
            traitTopline: true,
            breedingAttemptsAsDam: {
              where: {
                OR: [
                  { status: "PREGNANT" },
                  { status: "WHELPED", whelpedEpoch: { not: null } },
                ],
              },
              orderBy: {
                whelpedEpoch: "desc",
              },
              select: {
                status: true,
                dueEpoch: true,
                whelpedEpoch: true,
              },
            },
            healthConditionTruths: {
              select: {
                conditionCode: true,
                geneticLiability: true,
                environmentModifier: true,
              },
            },
            breed: {
              select: {
                groupName: true,
              },
            },
          },
        },
      },
    });
    const healthTruthsByDogId = await ensureAndLoadGroupJudgingHealthTruths(
      tx,
      bobAwards.map((award) => award.dogId)
    );
    const winnersPointFacts = await loadShowDayWinnersPointFacts({
      tx,
      showDayId: args.showDayId,
    });
    const awardsByGroup = new Map<ShowGroupCode, typeof bobAwards>();

    for (const award of bobAwards) {
      const groupCode = resolveBreedGroupNameToCanonicalShowGroupCode(
        award.dog.breed.groupName
      );
      const groupAwards = awardsByGroup.get(groupCode) ?? [];
      groupAwards.push(award);
      awardsByGroup.set(groupCode, groupAwards);
    }

    const awardsToCreate: Prisma.ShowAwardCreateManyInput[] = [];
    const shouldAwardChampionshipPoints =
      await showDayAwardsChampionshipPoints({
        tx,
        showDayId: args.showDayId,
      });
    const classDogIds = await getClassDogIdsForShowDay({
      tx,
      showDayId: args.showDayId,
      dogIds: bobAwards.map((award) => award.dogId),
    });

    for (const [groupCode, groupAwards] of awardsByGroup) {
      const groupAssignment = legacyFinalizationJudge ? null : await tx.showDayGroupJudgeAssignment.findUnique({ where: { showDayId_groupCode: { showDayId: args.showDayId, groupCode } }, select: { judgeId: true } });
      const groupJudge = legacyFinalizationJudge ?? (groupAssignment ? await tx.judge.findUnique({ where: { id: groupAssignment.judgeId } }) : null);
      if (!groupJudge || (!legacyFinalizationJudge && !groupAssignment)) {
        throw new Error(`Scheduled group judge assignment is missing for showDay=${args.showDayId}, group=${groupCode}.`);
      }
      const awardByEntryId = new Map(
        groupAwards.map((award) => [award.showEntryId, award])
      );
      const uniqueKennelsInCompetition = new Set(
        groupAwards.map((award) => award.showEntry.kennelId)
      ).size;
      const judgedGroupAwards = judgeGroup({
        judge: toEngineJudge(groupJudge),
        showEpoch: showDayTiming.scheduledEpoch,
        entries: groupAwards.map((award) => ({
          showEntryId: award.showEntryId,
          dog: toEngineDogRecord(
            {
              ...award.dog,
              healthConditionTruths:
                healthTruthsByDogId.get(award.dogId) ??
                award.dog.healthConditionTruths,
            },
            {
              conditioningSnapshot: award.showEntry.conditioningSnapshot,
              fatigueSnapshot: award.showEntry.fatigueSnapshot,
            }
          ),
        })),
      });
      const representedBreedCodes = new Set(
        groupAwards.map((award) => award.breedCode2)
      );
      const eligibleBreedRatings = winnersPointFacts.filter(
        (fact) =>
          fact.pointsAwarded > 0 &&
          fact.groupCode === groupCode &&
          representedBreedCodes.has(fact.breedCode2)
      );
      const higherPlacedBreedCodes = new Set<string>();

      for (const judgedAward of judgedGroupAwards) {
        if (!judgedAward.showEntryId) {
          continue;
        }

        const sourceAward = awardByEntryId.get(judgedAward.showEntryId);

        if (!sourceAward) {
          continue;
        }

        const pointsAwarded = !shouldAwardChampionshipPoints
          ? 0
          : showDayTiming.cluster.year >= 17
            ? calculateHigherLevelChampionshipUpgrade({
                recipientWasWinners: winnersPointFacts.some(
                  (fact) => fact.dogId === sourceAward.dogId
                ),
                existingPoints: sourceAward.showResult?.pointsAwarded ?? 0,
                eligibleBreedRatings,
                excludedBreedCodes: higherPlacedBreedCodes,
              }).pointsAwarded
            : getFinalsPointsForClassDog({
                isClassDog: classDogIds.has(sourceAward.dogId),
                rank: judgedAward.rank,
                dogsInCompetition: judgedAward.dogsInCompetition,
              });

        awardsToCreate.push({
          showResultId: sourceAward.showResultId,
          showEntryId: sourceAward.showEntryId,
          showDayId: args.showDayId,
          judgingBlockId: null,
          dogId: sourceAward.dogId,
          breedCode2: sourceAward.breedCode2,
          judgeId: legacyFinalizationJudge?.id ?? groupAssignment!.judgeId,
          awardCode: judgedAward.awardCode,
          awardGroup: judgedAward.awardGroup,
          finalizationKey: `${args.showDayId}:GROUP:${groupCode}:${judgedAward.awardCode}`,
          sex: judgedAward.sex,
          rank: judgedAward.rank,
          pointsAwarded,
          isMajor: pointsAwarded >= 3,
          dogsInCompetition: judgedAward.dogsInCompetition,
          uniqueKennelsInCompetition,
          publishedAtEpoch: args.currentEpoch,
        });
        higherPlacedBreedCodes.add(sourceAward.breedCode2);
      }
    }

    if (awardsToCreate.length === 0) {
      return 0;
    }

    const created = await tx.showAward.createMany({
      data: awardsToCreate,
      skipDuplicates: true,
    });

    return created.count;
  }, {
    timeout: FINALS_TRANSACTION_TIMEOUT_MS,
  });
}

async function createBestInShowAwardsForShowDay(args: {
  showDayId: string;
  currentEpoch: number;
}): Promise<number> {
  return db.$transaction(async (tx) => {
    const existingBestInShowAwards = await tx.showAward.count({
      where: {
        showDayId: args.showDayId,
        awardGroup: "BEST_IN_SHOW",
      },
    });

    if (existingBestInShowAwards > 0) {
      return 0;
    }

    const showDayTiming = await tx.showDay.findUnique({
      where: { id: args.showDayId },
      select: {
        scheduledEpoch: true,
        judgeId: true,
        cluster: { select: { id: true, year: true } },
        _count: { select: { groupJudgeAssignments: true } },
      },
    });

    if (!showDayTiming) {
      throw new Error("Show day not found.");
    }

    const legacyBisJudge = isProtectedLegacyYear14OrdinaryShowDay({ cluster: showDayTiming.cluster, assignmentCount: showDayTiming._count.groupJudgeAssignments })
      ? requireProtectedLegacyYear14FinalizationJudge({ cluster: showDayTiming.cluster, showDayId: args.showDayId, assignmentCount: showDayTiming._count.groupJudgeAssignments, judgeId: showDayTiming.judgeId, judge: await tx.judge.findUnique({ where: { id: showDayTiming.judgeId } }) })
      : null;
    const strictBisJudge = legacyBisJudge ? null : await requirePersistedCompleteShowDayJudgePanelForBis({ tx, showDayId: args.showDayId, bisJudgeId: showDayTiming.judgeId });
    const bisJudgeId = legacyBisJudge?.id ?? strictBisJudge!.bisJudgeId;
    const bisJudge = legacyBisJudge ?? await tx.judge.findUnique({ where: { id: bisJudgeId } });
    if (!bisJudge) {
      throw new Error(`Scheduled BIS judge is missing for showDay=${args.showDayId}, judgeId=${bisJudgeId}.`);
    }

    const groupOneAwards = await tx.showAward.findMany({
      where: {
        showDayId: args.showDayId,
        awardGroup: "GROUP",
        awardCode: "G1",
      },
      select: {
        showEntryId: true,
        showResultId: true,
        showResult: { select: { pointsAwarded: true } },
        pointsAwarded: true,
        dogId: true,
        breedCode2: true,
        showEntry: {
          select: {
            kennelId: true,
            conditioningSnapshot: true,
            fatigueSnapshot: true,
          },
        },
        dog: {
          select: {
            id: true,
            regNumber: true,
            breedCode2: true,
            birthEpoch: true,
            sex: true,
            litterId: true,
            litterOrder: true,
            sireId: true,
            damId: true,
            traitHead: true,
            traitForequarters: true,
            traitHindquarters: true,
            traitGait: true,
            traitCoat: true,
            traitSize: true,
            traitTemperament: true,
            traitShowShine: true,
            traitFeet: true,
            traitTopline: true,
            breedingAttemptsAsDam: {
              where: {
                OR: [
                  { status: "PREGNANT" },
                  { status: "WHELPED", whelpedEpoch: { not: null } },
                ],
              },
              orderBy: {
                whelpedEpoch: "desc",
              },
              select: {
                status: true,
                dueEpoch: true,
                whelpedEpoch: true,
              },
            },
            healthConditionTruths: {
              select: {
                conditionCode: true,
                geneticLiability: true,
                environmentModifier: true,
              },
            },
            breed: { select: { groupName: true } },
          },
        },
      },
    });

    if (groupOneAwards.length === 0) {
      return 0;
    }

    const [winnersPointFacts, bobFinalists] = await Promise.all([
      loadShowDayWinnersPointFacts({ tx, showDayId: args.showDayId }),
      tx.showAward.findMany({
        where: {
          showDayId: args.showDayId,
          awardGroup: "BREED",
          awardCode: "BOB",
        },
        select: { breedCode2: true },
      }),
    ]);
    const representedBreedCodes = new Set(
      bobFinalists.map((award) => award.breedCode2)
    );
    const eligibleBreedRatings = winnersPointFacts.filter(
      (fact) => fact.pointsAwarded > 0 && representedBreedCodes.has(fact.breedCode2)
    );

    const healthTruthsByDogId =
      await ensureAndLoadBestInShowJudgingHealthTruths(
        tx,
        groupOneAwards.map((award) => award.dogId)
      );
    const awardByEntryId = new Map(
      groupOneAwards.map((award) => [award.showEntryId, award])
    );
    const uniqueKennelsInCompetition = new Set(
      groupOneAwards.map((award) => award.showEntry.kennelId)
    ).size;
    const judgedBestInShowAwards = judgeBestInShow({
      judge: toEngineJudge(bisJudge),
      showEpoch: showDayTiming.scheduledEpoch,
      entries: groupOneAwards.map((award) => ({
        showEntryId: award.showEntryId,
        dog: toEngineDogRecord(
          {
            ...award.dog,
            healthConditionTruths:
              healthTruthsByDogId.get(award.dogId) ??
              award.dog.healthConditionTruths,
          },
          {
            conditioningSnapshot: award.showEntry.conditioningSnapshot,
            fatigueSnapshot: award.showEntry.fatigueSnapshot,
          }
        ),
      })),
    });
    const awardsToCreate: Prisma.ShowAwardCreateManyInput[] = [];
    const shouldAwardChampionshipPoints =
      await showDayAwardsChampionshipPoints({
        tx,
        showDayId: args.showDayId,
      });
    const classDogIds = await getClassDogIdsForShowDay({
      tx,
      showDayId: args.showDayId,
      dogIds: groupOneAwards.map((award) => award.dogId),
    });
    const bisSourceAward = judgedBestInShowAwards
      .filter((award) => award.awardCode === "BIS")
      .map((award) => awardByEntryId.get(award.showEntryId ?? ""))
      .find((award) => Boolean(award));
    const bisGroupCode = bisSourceAward
      ? resolveBreedGroupNameToCanonicalShowGroupCode(
          bisSourceAward.dog.breed.groupName
        )
      : null;

    for (const judgedAward of judgedBestInShowAwards) {
      if (!judgedAward.showEntryId) {
        continue;
      }

      const sourceAward = awardByEntryId.get(judgedAward.showEntryId);

      if (!sourceAward) {
        continue;
      }

      const pointsAwarded = !shouldAwardChampionshipPoints
        ? 0
        : showDayTiming.cluster.year >= 17
          ? calculateHigherLevelChampionshipUpgrade({
              recipientWasWinners: winnersPointFacts.some(
                (fact) => fact.dogId === sourceAward.dogId
              ),
              existingPoints: Math.max(
                sourceAward.showResult?.pointsAwarded ?? 0,
                sourceAward.pointsAwarded
              ),
              eligibleBreedRatings,
              excludedGroupCodes:
                judgedAward.awardCode === "RBIS" && bisGroupCode
                  ? new Set([bisGroupCode])
                  : undefined,
            }).pointsAwarded
          : getFinalsPointsForClassDog({
              isClassDog: classDogIds.has(sourceAward.dogId),
              rank: judgedAward.rank,
              dogsInCompetition: judgedAward.dogsInCompetition,
            });

      awardsToCreate.push({
        showResultId: sourceAward.showResultId,
        showEntryId: sourceAward.showEntryId,
        showDayId: args.showDayId,
        judgingBlockId: null,
        dogId: sourceAward.dogId,
        breedCode2: sourceAward.breedCode2,
        judgeId: bisJudgeId,
        awardCode: judgedAward.awardCode,
        awardGroup: judgedAward.awardGroup,
        finalizationKey: `${args.showDayId}:BEST_IN_SHOW:${judgedAward.awardCode}`,
        sex: judgedAward.sex,
        rank: judgedAward.rank,
        pointsAwarded,
        isMajor: pointsAwarded >= 3,
        dogsInCompetition: judgedAward.dogsInCompetition,
        uniqueKennelsInCompetition,
        publishedAtEpoch: args.currentEpoch,
      });
    }

    if (awardsToCreate.length === 0) {
      return 0;
    }

    const created = await tx.showAward.createMany({
      data: awardsToCreate,
      skipDuplicates: true,
    });

    return created.count;
  }, {
    timeout: FINALS_TRANSACTION_TIMEOUT_MS,
  });
}

async function syncFinalsTitleProgressForShowDay(args: {
  showDayId: string;
}): Promise<{ dogsRecalculated: number; pointAwardCount: number }> {
  const pointAwards = await db.showAward.findMany({
    where: {
      showDayId: args.showDayId,
      awardGroup: {
        in: ["GROUP", "BEST_IN_SHOW"],
      },
      pointsAwarded: {
        gt: 0,
      },
    },
    select: {
      showResultId: true,
      dogId: true,
      pointsAwarded: true,
    },
  });

  await updateShowResultsAndTitleProgressForAwards({
    client: db,
    awards: pointAwards,
  });

  return {
    dogsRecalculated: new Set(pointAwards.map((award) => award.dogId)).size,
    pointAwardCount: pointAwards.length,
  };
}

export async function publishReadyShowDayResults(args: {
  showDayId: string;
  currentEpoch: number;
}): Promise<{
  showDayId: string;
  breedBlocksJudged: number;
  eligibleEntryCount: number;
  groupAwardsCreated: number;
  bestInShowAwardsCreated: number;
}> {
  const showDay = await db.showDay.findUnique({
    where: { id: args.showDayId },
    include: {
      cluster: true,
      judge: true,
      judgingBlocks: {
        orderBy: [
          { startEpoch: "asc" },
          { ringNumber: "asc" },
          { blockOrder: "asc" },
        ],
        select: {
          id: true,
          status: true,
          _count: {
            select: {
              showEntries: true,
            },
          },
        },
      },
    },
  });

  if (!showDay) {
    throw new Error("Show day not found.");
  }

  if (
    showDay.status === "RESULTS_PUBLISHED" ||
    showDay.status === "CANCELLED" ||
    showDay.cluster.status === "CANCELLED" ||
    args.currentEpoch < showDay.scheduledEpoch
  ) {
    return {
      showDayId: args.showDayId,
      breedBlocksJudged: 0,
      eligibleEntryCount: 0,
      groupAwardsCreated: 0,
      bestInShowAwardsCreated: 0,
    };
  }

  let breedBlocksJudged = 0;
  let eligibleEntryCount = 0;

  for (const block of showDay.judgingBlocks) {
    if (block._count.showEntries === 0 || block.status === "CANCELLED") {
      continue;
    }

    const result = await judgeShowBlock({
      judgingBlockId: block.id,
      currentEpoch: args.currentEpoch,
    });

    breedBlocksJudged += result.alreadyPublished ? 0 : 1;
    eligibleEntryCount += result.eligibleEntryCount;
  }

  const finalized = await finalizeReadyShowDayResults({
    showDayId: args.showDayId,
    currentEpoch: args.currentEpoch,
  });

  return {
    showDayId: args.showDayId,
    breedBlocksJudged,
    eligibleEntryCount,
    groupAwardsCreated: finalized.groupAwardsCreated,
    bestInShowAwardsCreated: finalized.bestInShowAwardsCreated,
  };
}

export async function finalizeReadyShowDayResults(args: {
  showDayId: string;
  currentEpoch: number;
}): Promise<{
  showDayId: string;
  readyToFinalize: boolean;
  groupAwardsCreated: number;
  bestInShowAwardsCreated: number;
  finalsTitleProgress: {
    dogsRecalculated: number;
    pointAwardCount: number;
  };
  grandChampionProcessing: GrandChampionProcessingResult;
}> {
  const showDay = await db.showDay.findUnique({
    where: { id: args.showDayId },
    include: {
      cluster: true,
      judge: true,
    },
  });

  if (!showDay) {
    throw new Error("Show day not found.");
  }

  if (showDay.status === "RESULTS_PUBLISHED") {
    return {
      showDayId: args.showDayId,
      readyToFinalize: true,
      groupAwardsCreated: 0,
      bestInShowAwardsCreated: 0,
      finalsTitleProgress: { dogsRecalculated: 0, pointAwardCount: 0 },
      grandChampionProcessing: skippedGrandChampionProcessing({
        showDayId: args.showDayId,
        skippedReason: "show day already published",
      }),
    };
  }

  if (
    showDay.status === "CANCELLED" ||
    showDay.cluster.status === "CANCELLED" ||
    args.currentEpoch < showDay.scheduledEpoch
  ) {
    return {
      showDayId: args.showDayId,
      readyToFinalize: false,
      groupAwardsCreated: 0,
      bestInShowAwardsCreated: 0,
      finalsTitleProgress: {
        dogsRecalculated: 0,
        pointAwardCount: 0,
      },
      grandChampionProcessing: skippedGrandChampionProcessing({
        showDayId: args.showDayId,
        skippedReason: "show day is cancelled, cluster is cancelled, or show day is future",
      }),
    };
  }

  await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "closeEmptyShowDay",
    action: () =>
      db.$transaction((tx) =>
        cancelReadyEmptyShowDay({
          tx,
          showDayId: args.showDayId,
          currentEpoch: args.currentEpoch,
        })
      ),
  });

  const remainingEntryBlocks = await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "remainingJudgingBlocks",
    action: () =>
      db.showJudgingBlock.count({
        where: {
          showDayId: args.showDayId,
          status: {
            notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
          },
          showEntries: {
            some: {},
          },
        },
      }),
    getCompletionLogFields: (count) => ({ remainingEntryBlocks: count }),
  });

  if (remainingEntryBlocks > 0) {
    return {
      showDayId: args.showDayId,
      readyToFinalize: false,
      groupAwardsCreated: 0,
      bestInShowAwardsCreated: 0,
      finalsTitleProgress: {
        dogsRecalculated: 0,
        pointAwardCount: 0,
      },
      grandChampionProcessing: skippedGrandChampionProcessing({
        showDayId: args.showDayId,
        skippedReason: "show day not fully judged yet",
      }),
    };
  }

  const engineJudge = toEngineJudge(showDay.judge);
  const groupAwardsCreated = await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "groupAwards",
    action: () =>
      createGroupAwardsForShowDay({
        showDayId: args.showDayId,
        judgeId: showDay.judgeId,
        judge: engineJudge,
        currentEpoch: args.currentEpoch,
      }),
    getCompletionLogFields: (created) => ({ groupAwardsCreated: created }),
  });
  const bestInShowAwardsCreated = await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "bestInShowAwards",
    action: () =>
      createBestInShowAwardsForShowDay({
        showDayId: args.showDayId,
        currentEpoch: args.currentEpoch,
      }),
    getCompletionLogFields: (created) => ({ bestInShowAwardsCreated: created }),
  });
  const finalsTitleProgress = await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "finalsTitleProgress",
    action: () => syncFinalsTitleProgressForShowDay({ showDayId: args.showDayId }),
    getCompletionLogFields: (result) => result,
  });
  const grandChampionProcessing = await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "grandChampionProcessing",
    action: () =>
      processGrandChampionCreditsForFinalizedShowDay({
        showDayId: args.showDayId,
        currentEpoch: args.currentEpoch,
      }),
    getCompletionLogFields: (result) => ({
      creditsProcessed: result.creditsProcessed,
      dogsRecalculated: result.dogsRecalculated,
      promotionsApplied: result.promotionsApplied,
      status: result.status,
    }),
  });

  if (grandChampionProcessing.status !== "EXECUTED") {
    throw new ShowDayFinalizationPhaseError({
      phaseName: "grandChampionProcessing",
      durationMs: grandChampionProcessing.durationMs,
      cause: new Error(
        grandChampionProcessing.skippedReason ?? "Grand Champion processing skipped."
      ),
    });
  }

  await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "prestigeRefresh",
    action: () =>
      refreshPrestigeStatsForShowDay({
        tx: db,
        showDayId: args.showDayId,
        currentEpoch: args.currentEpoch,
      }),
  });

  const publishStatus = await runShowDayFinalizationPhase({
    showDayId: args.showDayId,
    phaseName: "publishStatus",
    action: () =>
      db.$transaction(async (tx) => {
      const publishableShowDay = await tx.showDay.findUnique({
        where: { id: args.showDayId },
        select: {
          clusterId: true,
          status: true,
          prestigeCalculatedAtEpoch: true,
        },
      });
      const remainingBlocksBeforePublish = await tx.showJudgingBlock.count({
        where: {
          showDayId: args.showDayId,
          status: {
            notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
          },
          showEntries: {
            some: {},
          },
        },
      });

      if (
        !publishableShowDay ||
        publishableShowDay.status === "CANCELLED" ||
        remainingBlocksBeforePublish > 0 ||
        publishableShowDay.prestigeCalculatedAtEpoch == null
      ) {
        throw new Error("Show day did not pass final publish guards.");
      }

      await tx.showDay.update({
        where: { id: args.showDayId },
        data: {
          status: "RESULTS_PUBLISHED",
          publishedAtEpoch: args.currentEpoch,
        },
      });

      const clusterCompleted = await maybeCompleteCluster(
        tx,
        publishableShowDay.clusterId
      );

      return {
        clusterCompleted,
      };
      }, {
        timeout: SHOW_DAY_FINALIZATION_TIMEOUT_MS,
      }),
    getCompletionLogFields: (result) => ({
      status: "RESULTS_PUBLISHED",
      clusterCompleted: result.clusterCompleted,
    }),
  });

  if (publishStatus.clusterCompleted) {
    const invitationalClusterId = getInvitationalClusterId(showDay.cluster.year);

    if (
      isInvitationalClusterId(showDay.cluster.id) &&
      showDay.cluster.id === invitationalClusterId
    ) {
      try {
        await createInvitationalResultsPublishedNotices({
          clusterId: showDay.cluster.id,
          clusterName: showDay.cluster.name,
          invitationalYear: showDay.cluster.year,
          currentEpoch: args.currentEpoch,
        });
      } catch (error) {
        console.error(
          "Unable to create invitational results published notices:",
          error
        );
      }
      try {
        await ensureAnnualChampionshipPointSchedulesForEffectiveYear({
          sourceYear: showDay.cluster.year,
          effectiveYear: showDay.cluster.year + 1,
        });
      } catch (error) {
        console.error("Unable to ensure Annual Championship Point Schedules:", error);
      }
    }
  }

  return {
    showDayId: args.showDayId,
    readyToFinalize: true,
    groupAwardsCreated,
    bestInShowAwardsCreated,
    finalsTitleProgress,
    grandChampionProcessing,
  };
}

export async function closeReadyEmptyShowDays(args: {
  currentEpoch: number;
  batchSize?: number;
  statuses?: ShowDayStatus[];
}): Promise<{
  closedShowDayIds: string[];
}> {
  const showDays = await db.showDay.findMany({
    where: {
      scheduledEpoch: { lte: args.currentEpoch },
      status: args.statuses
        ? { in: args.statuses }
        : {
            notIn: ["RESULTS_PUBLISHED", "CANCELLED"],
          },
      showEntries: {
        none: {
          entryStatus: {
            in: ["ENTERED", "JUDGED"],
          },
        },
      },
      showResults: {
        none: {},
      },
      cluster: {
        status: { not: "CANCELLED" },
      },
    },
    orderBy: [{ scheduledEpoch: "asc" }, { dayIndex: "asc" }],
    select: { id: true },
    take: args.batchSize ?? 24,
  });
  const closedShowDayIds: string[] = [];

  for (const showDay of showDays) {
    const closed = await db.$transaction((tx) =>
      cancelReadyEmptyShowDay({
        tx,
        showDayId: showDay.id,
        currentEpoch: args.currentEpoch,
      })
    );

    if (closed) {
      closedShowDayIds.push(showDay.id);
    }
  }

  return { closedShowDayIds };
}

export async function publishReadyShowResultsForCluster(args: {
  showId: string;
  currentEpoch: number;
}): Promise<{
  showDaysVisited: number;
  breedBlocksJudged: number;
  eligibleEntryCount: number;
  groupAwardsCreated: number;
  bestInShowAwardsCreated: number;
}> {
  const showDays = await db.showDay.findMany({
    where: {
      clusterId: args.showId,
      scheduledEpoch: { lte: args.currentEpoch },
      status: { not: "CANCELLED" },
      showEntries: {
        some: {},
      },
    },
    orderBy: [{ dayIndex: "asc" }],
    select: { id: true },
  });
  const summary = {
    showDaysVisited: 0,
    breedBlocksJudged: 0,
    eligibleEntryCount: 0,
    groupAwardsCreated: 0,
    bestInShowAwardsCreated: 0,
  };

  for (const showDay of showDays) {
    const result = await publishReadyShowDayResults({
      showDayId: showDay.id,
      currentEpoch: args.currentEpoch,
    });

    summary.showDaysVisited += 1;
    summary.breedBlocksJudged += result.breedBlocksJudged;
    summary.eligibleEntryCount += result.eligibleEntryCount;
    summary.groupAwardsCreated += result.groupAwardsCreated;
    summary.bestInShowAwardsCreated += result.bestInShowAwardsCreated;
  }

  return summary;
}

export async function publishReadyBreedResultsForCluster(args: {
  showId: string;
  breedCode2: string;
  currentEpoch: number;
}): Promise<{
  showDayCount: number;
  judgedBlockCount: number;
  eligibleEntryCount: number;
}> {
  const breedCode2 = args.breedCode2.trim().toUpperCase();
  const showDays = await db.showDay.findMany({
    where: {
      clusterId: args.showId,
      scheduledEpoch: { lte: args.currentEpoch },
      status: { not: "CANCELLED" },
      showEntries: {
        some: {
          breedCode2,
          entryStatus: "ENTERED",
        },
      },
    },
    orderBy: [{ dayIndex: "asc" }],
    select: { id: true },
  });

  let judgedBlockCount = 0;
  let eligibleEntryCount = 0;

  for (const showDay of showDays) {
    const result = await judgeShowDayBreed({
      showDayId: showDay.id,
      breedCode2,
      currentEpoch: args.currentEpoch,
    });

    judgedBlockCount += result.alreadyPublished ? 0 : 1;
    eligibleEntryCount += result.eligibleEntryCount;
  }

  return {
    showDayCount: showDays.length,
    judgedBlockCount,
    eligibleEntryCount,
  };
}
