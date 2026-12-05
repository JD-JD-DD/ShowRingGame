import { db } from "@/lib/db";
import { getCurrentEpoch } from "@/lib/gameClock";
import { hasAllGreenPhenotypeHealthTests } from "@/lib/dogHealth";
import { CONFORMATION_CHAMPION_OF_RECORD_TITLE_CODES } from "@/lib/dogTitles";
import { createPerfTimer } from "@/lib/perf";
import { SHOW_YEAR_HOURS } from "@showring/rules";

const CHAMPION_TITLE_CODE = "CH";
const CHAMPION_OF_RECORD_TITLE_CODES = [
  ...CONFORMATION_CHAMPION_OF_RECORD_TITLE_CODES,
];
const GRAND_CHAMPION_TITLE_CODES = CHAMPION_OF_RECORD_TITLE_CODES.filter(
  (titleCode) => titleCode !== CHAMPION_TITLE_CODE
);
const GRAND_CHAMPION_TITLE_CODE_SET = new Set<string>(
  GRAND_CHAMPION_TITLE_CODES
);
const CHAMPIONSHIP_POINTS_REQUIRED = 15;
const CHAMPIONSHIP_MAJORS_REQUIRED = 2;
const GRAND_CHAMPIONSHIP_POINTS_REQUIRED = 25;
const GRAND_CHAMPIONSHIP_MAJORS_REQUIRED = 3;
const GRAND_CHAMPIONSHIP_DEFEAT_SHOWS_REQUIRED = 3;
const GRAND_CHAMPION_OWNER_HANDLED_PRESTIGE = 45;
const GRAND_CHAMPION_HANDLER_PRESTIGE = 30;
const GRAND_CHAMPION_UNKNOWN_HANDLING_PRESTIGE = 30;
const GRAND_CHAMPION_MILESTONE_PRESTIGE = [
  { titleCode: "GCHB", pointsRequired: 100, prestige: 20 },
  { titleCode: "GCHS", pointsRequired: 200, prestige: 30 },
  { titleCode: "GCHG", pointsRequired: 400, prestige: 40 },
  { titleCode: "GCHP", pointsRequired: 800, prestige: 50 },
  { titleCode: "GCHP2", pointsRequired: 1600, prestige: 25 },
  { titleCode: "GCHP3", pointsRequired: 2400, prestige: 25 },
  { titleCode: "GCHP4", pointsRequired: 3200, prestige: 25 },
  { titleCode: "GCHP5", pointsRequired: 4000, prestige: 25 },
] as const;

const GROUP_AWARD_CODES = ["G1", "G2", "G3", "G4"] as const;
const BIS_AWARD_CODES = ["BIS", "RBIS"] as const;
// Matches the conservative bounded-read precedent used by championship schedule work.
const GRAND_CHAMPION_COMPLETION_ENTRY_PAIR_BATCH_SIZE = 200;

type PrestigeTier = {
  label: string;
  nextLabel: string | null;
  nextScore: number | null;
};

type PointAwardRow = {
  dogId: string;
  showDayId: string;
  pointsAwarded: number;
  isMajor: boolean;
  showDay: {
    scheduledEpoch: number;
  };
  showEntry: {
    kennelId: string;
    handlerUsed: boolean;
  };
};

export type GrandChampionCompletionPair = {
  dogId: string;
  showDayId: string;
};

type GrandChampionCompletionDog = {
  id: string;
  titleProgress: {
    grandCompletedAtShowDayId: string | null;
  } | null;
};

type KennelMeta = {
  id: string;
  name: string;
  slug: string;
};

type KennelPrestigeAccumulator = {
  categories: {
    breeding: number;
    show: number;
    legacy: number;
    care: number;
  };
  metrics: {
    championsBred: number;
    championProducingLitters: number;
    championsFinishedOwnerHandled: number;
    championsFinishedWithHandler: number;
    grandChampionsCompletedOwnerHandled: number;
    grandChampionsCompletedWithHandler: number;
    grandChampionsCompletedHandlingUnknown: number;
    grandChampionMilestoneTitles: number;
    grandChampionMilestonePrestige: number;
    allGreenChampionsBred: number;
    currentBreedTopTenOwned: number;
    currentBreedTopTenBred: number;
    currentAllBreedTopTenOwned: number;
    currentAllBreedTopTenBred: number;
    currentBreedNumberOnes: number;
    currentAllBreedNumberOnes: number;
    bestInShowWins: number;
    reserveBestInShowWins: number;
    groupOneWins: number;
    groupPlacements: number;
  };
};

export type KennelPrestigeSummary = {
  score: number;
  tier: PrestigeTier;
  currentYear: number;
  categories: KennelPrestigeAccumulator["categories"];
  metrics: KennelPrestigeAccumulator["metrics"];
};

export type KennelPrestigeLeaderboardRow = {
  rank: number;
  kennel: KennelMeta;
  prestige: KennelPrestigeSummary;
};

type KennelPrestigeOptions = {
  breedCode2?: string | null;
};

type KennelPrestigeBuildPerformance = {
  eligibleKennelCount: number;
  championDogCount: number;
  championHealthTestRecordCount: number;
  historicalPointAwardCount: number;
  majorAwardCount: number;
  annualPrestigeStatCount: number;
  grandChampionCount: number;
  grandChampionCompletionEntryCount: number;
  grandChampionCompletionEntryBatchCount: number;
  inMemoryPrestigeCalculationMs: number;
};

/**
 * Compile-time contract for the future module-level calculation boundary.
 * Per-invocation accumulators and litter sets are intentionally excluded:
 * they must be freshly created by each calculation invocation.
 */
type KennelPrestigeLoadedCalculationInput<
  ChampionDog,
  PointAward,
  MajorAward,
  AnnualStat,
  GrandChampionDog,
  CompletionEntry
> = {
  currentYear: number;
  kennels: KennelMeta[];
  championDogs: ChampionDog[];
  pointAwards: PointAward[];
  majorAwards: MajorAward[];
  currentYearStats: AnnualStat[];
  grandChampionDogs: GrandChampionDog[];
  grandChampionCompletionEntries: CompletionEntry[];
  grandChampionCompletionPairs: GrandChampionCompletionPair[];
  grandChampionCompletionEntryByDogAndShowDay: Map<string, CompletionEntry>;
};

function getPrestigeTier(score: number): PrestigeTier {
  const tiers = [
    { min: 0, label: "New Kennel" },
    { min: 100, label: "Rising Kennel" },
    { min: 300, label: "Established Kennel" },
    { min: 750, label: "Respected Kennel" },
    { min: 1500, label: "Premier Kennel" },
    { min: 3000, label: "Elite Kennel" },
    { min: 6000, label: "Hallmark Kennel" },
  ];
  const currentIndex = tiers.findLastIndex((tier) => score >= tier.min);
  const current = tiers[Math.max(0, currentIndex)];
  const next = tiers[currentIndex + 1] ?? null;

  return {
    label: current.label,
    nextLabel: next?.label ?? null,
    nextScore: next?.min ?? null,
  };
}

function rankTopTen<T>(
  rows: T[],
  compare: (a: T, b: T) => number
): Array<T & { rank: number }> {
  return [...rows]
    .sort(compare)
    .slice(0, 10)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

function compareAllBreedPrestige(
  a: {
    allBreedDogsBeaten: number;
    bestInShowWinCount: number;
    groupWinCount: number;
    breedDogsBeaten: number;
  },
  b: {
    allBreedDogsBeaten: number;
    bestInShowWinCount: number;
    groupWinCount: number;
    breedDogsBeaten: number;
  }
) {
  return (
    b.allBreedDogsBeaten - a.allBreedDogsBeaten ||
    b.bestInShowWinCount - a.bestInShowWinCount ||
    b.groupWinCount - a.groupWinCount ||
    b.breedDogsBeaten - a.breedDogsBeaten
  );
}

function compareBreedPrestige(
  a: {
    breedDogsBeaten: number;
    breedWinCount: number;
    allBreedDogsBeaten: number;
  },
  b: {
    breedDogsBeaten: number;
    breedWinCount: number;
    allBreedDogsBeaten: number;
  }
) {
  return (
    b.breedDogsBeaten - a.breedDogsBeaten ||
    b.breedWinCount - a.breedWinCount ||
    b.allBreedDogsBeaten - a.allBreedDogsBeaten
  );
}

function findFinishingAwards(pointAwards: PointAwardRow[]) {
  const awardsByDog = new Map<string, PointAwardRow[]>();

  for (const award of pointAwards) {
    const awards = awardsByDog.get(award.dogId) ?? [];
    awards.push(award);
    awardsByDog.set(award.dogId, awards);
  }

  const finishingAwards: PointAwardRow[] = [];

  for (const awards of awardsByDog.values()) {
    const bestAwardByShowDay = new Map<string, PointAwardRow>();

    for (const award of awards) {
      const existing = bestAwardByShowDay.get(award.showDayId);

      if (!existing || award.pointsAwarded > existing.pointsAwarded) {
        bestAwardByShowDay.set(award.showDayId, award);
      }
    }

    let points = 0;
    let majors = 0;
    const sortedAwards = [...bestAwardByShowDay.values()].sort(
      (a, b) => a.showDay.scheduledEpoch - b.showDay.scheduledEpoch
    );

    for (const award of sortedAwards) {
      points += award.pointsAwarded;

      if (award.isMajor || award.pointsAwarded >= 3) {
        majors += 1;
      }

      if (
        points >= CHAMPIONSHIP_POINTS_REQUIRED &&
        majors >= CHAMPIONSHIP_MAJORS_REQUIRED
      ) {
        finishingAwards.push(award);
        break;
      }
    }
  }

  return finishingAwards;
}

function isGrandChampionTitleCode(titleCode: string | null | undefined): boolean {
  return GRAND_CHAMPION_TITLE_CODE_SET.has(
    titleCode?.trim().toUpperCase() ?? ""
  );
}

export function isGrandChampionPrestigeComplete(progress: {
  currentTitleCode: string | null;
  grandPoints: number;
  grandMajorCount: number;
  grandChampionDefeatShowCount: number;
}): boolean {
  return (
    isGrandChampionTitleCode(progress.currentTitleCode) &&
    progress.grandPoints >= GRAND_CHAMPIONSHIP_POINTS_REQUIRED &&
    progress.grandMajorCount >= GRAND_CHAMPIONSHIP_MAJORS_REQUIRED &&
    progress.grandChampionDefeatShowCount >=
      GRAND_CHAMPIONSHIP_DEFEAT_SHOWS_REQUIRED
  );
}

export function getGrandChampionCompletionPrestigeForHandling(
  handlerUsed: boolean | null | undefined
): number {
  if (handlerUsed === false) {
    return GRAND_CHAMPION_OWNER_HANDLED_PRESTIGE;
  }

  if (handlerUsed === true) {
    return GRAND_CHAMPION_HANDLER_PRESTIGE;
  }

  return GRAND_CHAMPION_UNKNOWN_HANDLING_PRESTIGE;
}

export function getGrandChampionMilestonePrestige(grandPoints: number): {
  milestoneCount: number;
  prestige: number;
} {
  const achievedMilestones = GRAND_CHAMPION_MILESTONE_PRESTIGE.filter(
    (milestone) => grandPoints >= milestone.pointsRequired
  );

  return {
    milestoneCount: achievedMilestones.length,
    prestige: achievedMilestones.reduce(
      (total, milestone) => total + milestone.prestige,
      0
    ),
  };
}

export function getGrandChampionCompletionPairs(
  dogs: GrandChampionCompletionDog[]
): GrandChampionCompletionPair[] {
  return dogs.flatMap((dog) => {
    const showDayId = dog.titleProgress?.grandCompletedAtShowDayId;

    return showDayId ? [{ dogId: dog.id, showDayId }] : [];
  });
}

export function deduplicateGrandChampionCompletionPairs(
  pairs: GrandChampionCompletionPair[]
): GrandChampionCompletionPair[] {
  return [
    ...new Map(
      pairs.map((pair) => [`${pair.dogId}:${pair.showDayId}`, pair])
    ).values(),
  ];
}

async function loadGrandChampionCompletionEntries(
  requestedPairs: GrandChampionCompletionPair[]
) {
  const startedAtMs = Date.now();
  const completionPairs = deduplicateGrandChampionCompletionPairs(requestedPairs);
  const entries: Array<{
    dogId: string;
    showDayId: string;
    handlerUsed: boolean;
  }> = [];

  for (
    let index = 0;
    index < completionPairs.length;
    index += GRAND_CHAMPION_COMPLETION_ENTRY_PAIR_BATCH_SIZE
  ) {
    const pairBatch = completionPairs.slice(
      index,
      index + GRAND_CHAMPION_COMPLETION_ENTRY_PAIR_BATCH_SIZE
    );
    entries.push(
      ...(await db.showEntry.findMany({
        where: {
          OR: pairBatch,
        },
        select: {
          dogId: true,
          showDayId: true,
          handlerUsed: true,
        },
      }))
    );
  }

  console.info("service-perf", {
    route: "service:kennelPrestige.grandChampionCompletionEntries",
    requestedExactPairCount: requestedPairs.length,
    deduplicatedExactPairCount: completionPairs.length,
    batchCount: Math.ceil(
      completionPairs.length / GRAND_CHAMPION_COMPLETION_ENTRY_PAIR_BATCH_SIZE
    ),
    rowsReturned: entries.length,
    elapsedMs: Date.now() - startedAtMs,
  });

  return entries;
}

function createEmptyAccumulator(): KennelPrestigeAccumulator {
  return {
    categories: {
      breeding: 0,
      show: 0,
      legacy: 0,
      care: 0,
    },
    metrics: {
      championsBred: 0,
      championProducingLitters: 0,
      championsFinishedOwnerHandled: 0,
      championsFinishedWithHandler: 0,
      grandChampionsCompletedOwnerHandled: 0,
      grandChampionsCompletedWithHandler: 0,
      grandChampionsCompletedHandlingUnknown: 0,
      grandChampionMilestoneTitles: 0,
      grandChampionMilestonePrestige: 0,
      allGreenChampionsBred: 0,
      currentBreedTopTenOwned: 0,
      currentBreedTopTenBred: 0,
      currentAllBreedTopTenOwned: 0,
      currentAllBreedTopTenBred: 0,
      currentBreedNumberOnes: 0,
      currentAllBreedNumberOnes: 0,
      bestInShowWins: 0,
      reserveBestInShowWins: 0,
      groupOneWins: 0,
      groupPlacements: 0,
    },
  };
}

function finalizeSummary(
  accumulator: KennelPrestigeAccumulator,
  currentYear: number
): KennelPrestigeSummary {
  accumulator.categories.breeding =
    accumulator.metrics.championsBred * 120 +
    accumulator.metrics.championProducingLitters * 35;
  accumulator.categories.show =
    accumulator.metrics.championsFinishedOwnerHandled * 90 +
    accumulator.metrics.championsFinishedWithHandler * 65 +
    accumulator.metrics.grandChampionsCompletedOwnerHandled *
      GRAND_CHAMPION_OWNER_HANDLED_PRESTIGE +
    accumulator.metrics.grandChampionsCompletedWithHandler *
      GRAND_CHAMPION_HANDLER_PRESTIGE +
    accumulator.metrics.grandChampionsCompletedHandlingUnknown *
      GRAND_CHAMPION_UNKNOWN_HANDLING_PRESTIGE +
    accumulator.metrics.grandChampionMilestonePrestige +
    accumulator.metrics.bestInShowWins * 90 +
    accumulator.metrics.reserveBestInShowWins * 60 +
    accumulator.metrics.groupOneWins * 35 +
    (accumulator.metrics.groupPlacements - accumulator.metrics.groupOneWins) *
      12;
  accumulator.categories.legacy =
    accumulator.metrics.currentBreedTopTenOwned * 25 +
    accumulator.metrics.currentBreedTopTenBred * 35 +
    accumulator.metrics.currentAllBreedTopTenOwned * 60 +
    accumulator.metrics.currentAllBreedTopTenBred * 75 +
    accumulator.metrics.currentBreedNumberOnes * 50 +
    accumulator.metrics.currentAllBreedNumberOnes * 100;
  accumulator.categories.care =
    accumulator.metrics.allGreenChampionsBred * 30;

  const score =
    accumulator.categories.breeding +
    accumulator.categories.show +
    accumulator.categories.legacy +
    accumulator.categories.care;

  return {
    score,
    tier: getPrestigeTier(score),
    currentYear,
    categories: accumulator.categories,
    metrics: accumulator.metrics,
  };
}

async function buildKennelPrestigeSummaries(
  options: KennelPrestigeOptions = {},
  kennelIds?: string[],
  perf = createPerfTimer({ route: "service:kennelPrestige.summaries" })
) {
  const currentYear = Math.floor(getCurrentEpoch() / SHOW_YEAR_HOURS) + 1;
  const breedCode2 = options.breedCode2?.trim().toUpperCase() || null;
  const kennelFilter = kennelIds?.length ? { id: { in: kennelIds } } : {};
  const kennels = await perf.measure("eligibleKennelLookupMs", () =>
    db.kennel.findMany({
      where: {
        isNpc: false,
        userId: {
          not: null,
        },
        ...kennelFilter,
      },
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
      },
    })
  );

  const kennelMetaById = new Map(kennels.map((kennel) => [kennel.id, kennel]));
  const playerKennelIds = kennels.map((kennel) => kennel.id);
  const summariesByKennelId = new Map<string, KennelPrestigeAccumulator>();
  const championLittersByKennelId = new Map<string, Set<string>>();

  for (const kennel of kennels) {
    summariesByKennelId.set(kennel.id, createEmptyAccumulator());
    championLittersByKennelId.set(kennel.id, new Set<string>());
  }

  if (playerKennelIds.length === 0) {
    return {
      currentYear,
      kennelMetaById,
      summariesByKennelId,
      performance: {
        eligibleKennelCount: 0,
        championDogCount: 0,
        championHealthTestRecordCount: 0,
        historicalPointAwardCount: 0,
        majorAwardCount: 0,
        annualPrestigeStatCount: 0,
        grandChampionCount: 0,
        grandChampionCompletionEntryCount: 0,
        grandChampionCompletionEntryBatchCount: 0,
        inMemoryPrestigeCalculationMs: 0,
      } satisfies KennelPrestigeBuildPerformance,
    };
  }

  const [
    championDogs,
    pointAwards,
    majorAwards,
    currentYearStats,
    grandChampionDogs,
  ] =
    await Promise.all([
      perf.measure("championDogsAndHealthTestsMs", () => db.dog.findMany({
        where: {
          ...(breedCode2 ? { breedCode2 } : {}),
          breederKennelId: {
            in: playerKennelIds,
          },
          OR: [
            { visibleTitlePrefix: { in: CHAMPION_OF_RECORD_TITLE_CODES } },
            {
              titleProgress: {
                is: {
                  currentTitleCode: { in: CHAMPION_OF_RECORD_TITLE_CODES },
                },
              },
            },
          ],
        },
        select: {
          breedCode2: true,
          breederKennelId: true,
          litterId: true,
          healthTests: {
            where: {
              isPublic: true,
            },
            orderBy: [{ testedAtEpoch: "desc" }, { createdAt: "desc" }],
            select: {
              testTypeCode: true,
              resultCode: true,
            },
          },
        },
      })),
      perf.measure("historicalChampionPointAwardsMs", () => db.showAward.findMany({
        where: {
          ...(breedCode2 ? { breedCode2 } : {}),
          pointsAwarded: {
            gt: 0,
          },
          showEntry: {
            kennelId: {
              in: playerKennelIds,
            },
          },
          dog: {
            OR: [
              { visibleTitlePrefix: { in: CHAMPION_OF_RECORD_TITLE_CODES } },
              {
                titleProgress: {
                  is: {
                    currentTitleCode: { in: CHAMPION_OF_RECORD_TITLE_CODES },
                  },
                },
              },
            ],
          },
        },
        select: {
          breedCode2: true,
          dogId: true,
          showDayId: true,
          pointsAwarded: true,
          isMajor: true,
          showDay: {
            select: {
              scheduledEpoch: true,
            },
          },
          showEntry: {
            select: {
              kennelId: true,
              handlerUsed: true,
            },
          },
        },
      })),
      perf.measure("majorAwardsMs", () => db.showAward.findMany({
        where: {
          ...(breedCode2 ? { breedCode2 } : {}),
          awardCode: {
            in: [...BIS_AWARD_CODES, ...GROUP_AWARD_CODES],
          },
          showEntry: {
            kennelId: {
              in: playerKennelIds,
            },
          },
        },
        select: {
          breedCode2: true,
          awardCode: true,
          showEntry: {
            select: {
              kennelId: true,
            },
          },
        },
      })),
      perf.measure("currentYearPrestigeStatsMs", () => db.dogYearlyPrestigeStat.findMany({
        where: {
          gameYear: currentYear,
          ...(breedCode2 ? { breedCode2 } : {}),
          OR: [
            {
              breedDogsBeaten: {
                gt: 0,
              },
            },
            {
              allBreedDogsBeaten: {
                gt: 0,
              },
            },
          ],
        },
        select: {
          dogId: true,
          breedCode2: true,
          breedDogsBeaten: true,
          allBreedDogsBeaten: true,
          breedWinCount: true,
          groupWinCount: true,
          bestInShowWinCount: true,
          dog: {
            select: {
              ownerKennelId: true,
              breederKennelId: true,
            },
          },
        },
      })),
      perf.measure("grandChampionDogsMs", () => db.dog.findMany({
        where: {
          ...(breedCode2 ? { breedCode2 } : {}),
          ownerKennelId: {
            in: playerKennelIds,
          },
          titleProgress: {
            is: {
              currentTitleCode: { in: GRAND_CHAMPION_TITLE_CODES },
            },
          },
        },
        select: {
          id: true,
          breedCode2: true,
          ownerKennelId: true,
          titleProgress: {
            select: {
              currentTitleCode: true,
              grandPoints: true,
              grandMajorCount: true,
              grandChampionDefeatShowCount: true,
              grandCompletedAtShowDayId: true,
            },
          },
        },
      })),
    ]);
  const grandChampionCompletionPairs = getGrandChampionCompletionPairs(
    grandChampionDogs
  );
  const grandChampionCompletionEntries =
    await perf.measure("grandChampionCompletionEntryLookupMs", () =>
      loadGrandChampionCompletionEntries(grandChampionCompletionPairs)
    );
  const grandChampionCompletionEntryByDogAndShowDay = new Map(
    grandChampionCompletionEntries.map((entry) => [
      `${entry.dogId}:${entry.showDayId}`,
      entry,
    ])
  );

  type ExistingLoadedCalculationInput = KennelPrestigeLoadedCalculationInput<
    (typeof championDogs)[number],
    (typeof pointAwards)[number],
    (typeof majorAwards)[number],
    (typeof currentYearStats)[number],
    (typeof grandChampionDogs)[number],
    (typeof grandChampionCompletionEntries)[number]
  >;

  return calculateKennelPrestigeSummariesFromLoadedData();

  function calculateKennelPrestigeSummariesFromLoadedData(
    _loadedInput?: ExistingLoadedCalculationInput
  ) {
  void _loadedInput;

  const inMemoryPrestigeCalculationStartedAtMs = Date.now();

  for (const dog of championDogs) {
    if (!dog.breederKennelId) {
      continue;
    }

    const accumulator = summariesByKennelId.get(dog.breederKennelId);
    const litterIds = championLittersByKennelId.get(dog.breederKennelId);

    if (!accumulator || !litterIds) {
      continue;
    }

    accumulator.metrics.championsBred += 1;

    if (dog.litterId) {
      litterIds.add(dog.litterId);
    }

    if (hasAllGreenPhenotypeHealthTests(dog.healthTests, dog.breedCode2)) {
      accumulator.metrics.allGreenChampionsBred += 1;
    }
  }

  for (const [kennelId, litterIds] of championLittersByKennelId.entries()) {
    const accumulator = summariesByKennelId.get(kennelId);

    if (accumulator) {
      accumulator.metrics.championProducingLitters = litterIds.size;
    }
  }

  for (const award of findFinishingAwards(pointAwards)) {
    const accumulator = summariesByKennelId.get(award.showEntry.kennelId);

    if (!accumulator) {
      continue;
    }

    if (award.showEntry.handlerUsed) {
      accumulator.metrics.championsFinishedWithHandler += 1;
    } else {
      accumulator.metrics.championsFinishedOwnerHandled += 1;
    }
  }

  for (const dog of grandChampionDogs) {
    if (!dog.ownerKennelId || !dog.titleProgress) {
      continue;
    }

    const accumulator = summariesByKennelId.get(dog.ownerKennelId);

    if (!accumulator || !isGrandChampionPrestigeComplete(dog.titleProgress)) {
      continue;
    }

    const completionShowDayId = dog.titleProgress.grandCompletedAtShowDayId;
    const completionEntry = completionShowDayId
      ? grandChampionCompletionEntryByDogAndShowDay.get(
          `${dog.id}:${completionShowDayId}`
        )
      : null;

    if (!completionEntry) {
      accumulator.metrics.grandChampionsCompletedHandlingUnknown += 1;
    } else if (completionEntry.handlerUsed) {
      accumulator.metrics.grandChampionsCompletedWithHandler += 1;
    } else {
      accumulator.metrics.grandChampionsCompletedOwnerHandled += 1;
    }

    const milestonePrestige = getGrandChampionMilestonePrestige(
      dog.titleProgress.grandPoints
    );
    accumulator.metrics.grandChampionMilestoneTitles +=
      milestonePrestige.milestoneCount;
    accumulator.metrics.grandChampionMilestonePrestige +=
      milestonePrestige.prestige;
  }

  for (const award of majorAwards) {
    const accumulator = summariesByKennelId.get(award.showEntry.kennelId);

    if (!accumulator) {
      continue;
    }

    if (award.awardCode === "BIS") {
      accumulator.metrics.bestInShowWins += 1;
    } else if (award.awardCode === "RBIS") {
      accumulator.metrics.reserveBestInShowWins += 1;
    } else if (award.awardCode === "G1") {
      accumulator.metrics.groupOneWins += 1;
      accumulator.metrics.groupPlacements += 1;
    } else if (GROUP_AWARD_CODES.includes(award.awardCode as (typeof GROUP_AWARD_CODES)[number])) {
      accumulator.metrics.groupPlacements += 1;
    }
  }

  const allBreedTopTen = rankTopTen(
    currentYearStats.filter((stat) => stat.allBreedDogsBeaten > 0),
    compareAllBreedPrestige
  );
  const breedStatsByBreed = new Map<string, typeof currentYearStats>();

  for (const stat of currentYearStats) {
    if (stat.breedDogsBeaten <= 0) {
      continue;
    }

    const stats = breedStatsByBreed.get(stat.breedCode2) ?? [];
    stats.push(stat);
    breedStatsByBreed.set(stat.breedCode2, stats);
  }

  const breedTopTen = [...breedStatsByBreed.values()].flatMap((stats) =>
    rankTopTen(stats, compareBreedPrestige)
  );

  for (const stat of allBreedTopTen) {
    const ownerAccumulator = stat.dog.ownerKennelId
      ? summariesByKennelId.get(stat.dog.ownerKennelId)
      : null;
    const breederAccumulator = stat.dog.breederKennelId
      ? summariesByKennelId.get(stat.dog.breederKennelId)
      : null;

    if (ownerAccumulator) {
      ownerAccumulator.metrics.currentAllBreedTopTenOwned += 1;
    }

    if (breederAccumulator) {
      breederAccumulator.metrics.currentAllBreedTopTenBred += 1;
    }

    if (stat.rank === 1) {
      const numberOneKennelIds = new Set(
        [stat.dog.ownerKennelId, stat.dog.breederKennelId].filter(
          (value): value is string => Boolean(value)
        )
      );

      for (const kennelId of numberOneKennelIds) {
        const accumulator = summariesByKennelId.get(kennelId);

        if (accumulator) {
          accumulator.metrics.currentAllBreedNumberOnes += 1;
        }
      }
    }
  }

  for (const stat of breedTopTen) {
    const ownerAccumulator = stat.dog.ownerKennelId
      ? summariesByKennelId.get(stat.dog.ownerKennelId)
      : null;
    const breederAccumulator = stat.dog.breederKennelId
      ? summariesByKennelId.get(stat.dog.breederKennelId)
      : null;

    if (ownerAccumulator) {
      ownerAccumulator.metrics.currentBreedTopTenOwned += 1;
    }

    if (breederAccumulator) {
      breederAccumulator.metrics.currentBreedTopTenBred += 1;
    }

    if (stat.rank === 1) {
      const numberOneKennelIds = new Set(
        [stat.dog.ownerKennelId, stat.dog.breederKennelId].filter(
          (value): value is string => Boolean(value)
        )
      );

      for (const kennelId of numberOneKennelIds) {
        const accumulator = summariesByKennelId.get(kennelId);

        if (accumulator) {
          accumulator.metrics.currentBreedNumberOnes += 1;
        }
      }
    }
  }

  const performance: KennelPrestigeBuildPerformance = {
    eligibleKennelCount: kennels.length,
    championDogCount: championDogs.length,
    championHealthTestRecordCount: championDogs.reduce(
      (count, dog) => count + dog.healthTests.length,
      0
    ),
    historicalPointAwardCount: pointAwards.length,
    majorAwardCount: majorAwards.length,
    annualPrestigeStatCount: currentYearStats.length,
    grandChampionCount: grandChampionDogs.length,
    grandChampionCompletionEntryCount: grandChampionCompletionEntries.length,
    grandChampionCompletionEntryBatchCount: Math.ceil(
      deduplicateGrandChampionCompletionPairs(grandChampionCompletionPairs)
        .length / GRAND_CHAMPION_COMPLETION_ENTRY_PAIR_BATCH_SIZE
    ),
    inMemoryPrestigeCalculationMs:
      Date.now() - inMemoryPrestigeCalculationStartedAtMs,
  };

    return { currentYear, kennelMetaById, summariesByKennelId, performance };
  }
}

export async function getKennelPrestigeSummary(
  kennelId: string,
  options: KennelPrestigeOptions = {}
): Promise<KennelPrestigeSummary> {
  return (await getKennelPrestigeSummaries([kennelId], options)).get(kennelId)!;
}

export async function getKennelPrestigeSummaries(
  kennelIds: string[],
  options: KennelPrestigeOptions = {}
): Promise<Map<string, KennelPrestigeSummary>> {
  const uniqueKennelIds = [...new Set(kennelIds)].filter(Boolean);
  if (uniqueKennelIds.length === 0) {
    return new Map();
  }
  const perf = createPerfTimer({ route: "service:kennelPrestige.summaries" });
  const { currentYear, summariesByKennelId, performance } =
    await buildKennelPrestigeSummaries(options, uniqueKennelIds, perf);
  const summaries = new Map<string, KennelPrestigeSummary>();

  for (const kennelId of uniqueKennelIds) {
    summaries.set(
      kennelId,
      finalizeSummary(
        summariesByKennelId.get(kennelId) ?? createEmptyAccumulator(),
        currentYear
      )
    );
  }

  perf.log({
    operation: "summaries",
    breedFilterApplied: Boolean(options.breedCode2?.trim()),
    requestedKennelCount: uniqueKennelIds.length,
    returnedSummaryCount: summaries.size,
    ...performance,
  });

  return summaries;
}

export function rankKennelPrestigeRows(
  rows: Array<{ kennel: KennelMeta; prestige: KennelPrestigeSummary }>,
  options: { includeAll?: boolean; take?: number } = {}
): KennelPrestigeLeaderboardRow[] {
  return rows
    .filter((row) => options.includeAll || row.prestige.score >= 1)
    .sort(
      (a, b) =>
        b.prestige.score - a.prestige.score ||
        b.prestige.categories.breeding - a.prestige.categories.breeding ||
        b.prestige.categories.show - a.prestige.categories.show ||
        a.kennel.name.localeCompare(b.kennel.name)
    )
    .slice(0, options.includeAll ? undefined : options.take ?? 10)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

export async function getKennelPrestigeLeaderboard(args: {
  breedCode2?: string | null;
  take?: number;
  includeAll?: boolean;
} = {}): Promise<KennelPrestigeLeaderboardRow[]> {
  if (args.includeAll && args.breedCode2?.trim()) {
    throw new Error("Complete publication is only supported for overall prestige.");
  }
  const take = args.take ?? 10;
  const perf = createPerfTimer({ route: "service:kennelPrestige.leaderboard" });
  const { currentYear, kennelMetaById, summariesByKennelId, performance } =
    await buildKennelPrestigeSummaries({
      breedCode2: args.breedCode2,
    }, undefined, perf);
  const leaderboard = await perf.measure("inMemoryLeaderboardRankingMs", async () => {
    const rows = [...summariesByKennelId.entries()]
    .map(([kennelId, accumulator]) => {
      const kennel = kennelMetaById.get(kennelId);

      if (!kennel) {
        return null;
      }

      return {
        kennel,
        prestige: finalizeSummary(accumulator, currentYear),
      };
    })
    .filter(
      (
        row
      ): row is {
        kennel: KennelMeta;
        prestige: KennelPrestigeSummary;
      } => Boolean(row)
    );

    return rankKennelPrestigeRows(rows, { includeAll: args.includeAll, take });
  });

  perf.log({
    operation: "leaderboard",
    breedFilterApplied: Boolean(args.breedCode2?.trim()),
    requestedTake: args.includeAll ? null : take,
    includeAll: Boolean(args.includeAll),
    returnedLeaderboardRowCount: leaderboard.length,
    ...performance,
  });

  return leaderboard;
}
