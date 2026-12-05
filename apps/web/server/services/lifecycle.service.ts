import { db } from "@/lib/db";
import { formatDogDisplayName } from "@/lib/dogNames";
import {
  createPendingEmergencyForAccidentIllnessDeath,
  getAccidentIllnessEmergencySourceKey,
  getEmergencyVetCareNoticeSourceKey,
} from "@/server/services/emergencyVetCare.service";
import { createKennelNotice } from "@/server/services/kennelNotice.service";
import { reconcileSelectedStudContractPuppyDeath } from "@/server/services/studContractPuppySelection.service";
import { createStudContractReturnService, extinguishStudContractReturnServicesForDog } from "@/server/services/studContractReturnService.service";
import {
  ACCIDENT_ILLNESS_LIFETIME_DEATH_RATE,
  AGE_DEATH_START_HOURS,
  deriveCardiacLongevityModifiers,
  NEONATAL_PUPPY_DEATH_RATE,
  NEONATAL_PUPPY_DEATH_WINDOW_HOURS,
  projectedDeathEpoch,
} from "@showring/rules";
import { Prisma } from "@prisma/client";

type DbClient = typeof db | Prisma.TransactionClient;
export type DogDeathCause =
  | "AGE"
  | "ACCIDENT_ILLNESS"
  | "NEONATAL_PUPPY"
  | "WHELPING_DAM";
const MAX_DEATHS_PER_RESOLUTION = 3;
const MORTALITY_SCAN_PAGE_SIZE = 250;
const MORTALITY_SCAN_STATE_ID = "global";

type DeathCandidate = {
  id: string;
  regNumber: string;
  registeredName: string | null;
  callName: string | null;
  visibleTitlePrefix: string | null;
  visibleTitleSuffix: string | null;
  ownerKennelId: string | null;
  birthEpoch: number;
  deathEpoch: number | null;
  lifecycleState: string;
  marketState: string;
  originType: string;
  litterId: string | null;
  healthConditionTruths?: Array<{
    conditionCode: string;
    geneticLiability: number;
    environmentModifier: number;
  }>;
  healthTests?: Array<{
    testTypeCode: string;
    resultCode: string;
  }>;
};

export type ResolvedDogDeath = {
  dogId: string;
  regNumber: string;
  deathEpoch: number;
  cause: DogDeathCause;
};

type DueDeathCandidate = {
  dog: DeathCandidate;
  projected: { deathEpoch: number; cause: DogDeathCause };
};

function seeded01(seed: string): number {
  let hash = 2166136261;

  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;

  return (hash >>> 0) / 0x100000000;
}

function getBaseProjectedDogDeathEpoch(dog: {
  id: string;
  birthEpoch: number;
  deathEpoch?: number | null;
}): number {
  return (
    dog.deathEpoch ??
    projectedDeathEpoch({
      birthEpoch: dog.birthEpoch,
      random01: () => seeded01(`${dog.id}:death-age`),
    })
  );
}

export function getProjectedDogDeathEpoch(dog: {
  id: string;
  birthEpoch: number;
  deathEpoch?: number | null;
  healthConditionTruths?: Array<{
    conditionCode: string;
    geneticLiability: number;
    environmentModifier: number;
  }>;
  healthTests?: Array<{
    testTypeCode: string;
    resultCode: string;
  }>;
}): number {
  if (dog.deathEpoch != null) {
    return dog.deathEpoch;
  }

  const baseDeathEpoch = getBaseProjectedDogDeathEpoch(dog);
  const cardiacModifiers = deriveCardiacLongevityModifiers({
    phenotypeHealthTruths: dog.healthConditionTruths,
    phenotypeHealthResults: dog.healthTests,
  });
  const adjustedAgeHours = Math.max(
    AGE_DEATH_START_HOURS,
    Math.floor(
      (baseDeathEpoch - dog.birthEpoch) * cardiacModifiers.ageDeathMultiplier
    )
  );

  return dog.birthEpoch + adjustedAgeHours;
}

function getProjectedAccidentIllnessDeathEpoch(dog: {
  id: string;
  birthEpoch: number;
  deathEpoch?: number | null;
}): number | null {
  if (
    seeded01(`${dog.id}:accident-illness:will-die`) >=
    ACCIDENT_ILLNESS_LIFETIME_DEATH_RATE
  ) {
    return null;
  }

  const ageDeathEpoch = getBaseProjectedDogDeathEpoch(dog);
  const activeLifespanHours = Math.max(1, ageDeathEpoch - dog.birthEpoch);
  const deathOffset = Math.max(
    1,
    Math.floor(
      seeded01(`${dog.id}:accident-illness:death-epoch`) *
        activeLifespanHours
    )
  );

  return dog.birthEpoch + deathOffset;
}

function getProjectedNeonatalPuppyDeathEpoch(dog: {
  id: string;
  birthEpoch: number;
  originType?: string | null;
  litterId?: string | null;
}): number | null {
  if (dog.originType !== "PLAYER_BRED" || !dog.litterId) {
    return null;
  }

  if (
    seeded01(`${dog.id}:neonatal-puppy:will-die`) >=
    NEONATAL_PUPPY_DEATH_RATE
  ) {
    return null;
  }

  return (
    dog.birthEpoch +
    Math.floor(
      seeded01(`${dog.id}:neonatal-puppy:death-epoch`) *
        NEONATAL_PUPPY_DEATH_WINDOW_HOURS
    )
  );
}

export function getProjectedDogDeath(dog: {
  id: string;
  birthEpoch: number;
  deathEpoch?: number | null;
  originType?: string | null;
  litterId?: string | null;
}): { deathEpoch: number; cause: DogDeathCause } {
  const candidates: Array<{ deathEpoch: number; cause: DogDeathCause }> = [
    {
      deathEpoch: getProjectedDogDeathEpoch(dog),
      cause: "AGE",
    },
  ];

  const accidentIllnessDeathEpoch = getProjectedAccidentIllnessDeathEpoch(dog);
  if (accidentIllnessDeathEpoch !== null) {
    candidates.push({
      deathEpoch: accidentIllnessDeathEpoch,
      cause: "ACCIDENT_ILLNESS",
    });
  }

  const neonatalPuppyDeathEpoch = getProjectedNeonatalPuppyDeathEpoch(dog);
  if (neonatalPuppyDeathEpoch !== null) {
    candidates.push({
      deathEpoch: neonatalPuppyDeathEpoch,
      cause: "NEONATAL_PUPPY",
    });
  }

  return candidates.reduce((earliest, candidate) =>
    candidate.deathEpoch < earliest.deathEpoch ? candidate : earliest
  );
}

export function resolveInstantiatedAccidentCandidates(
  candidates: DueDeathCandidate[],
  instantiatedAccidentEventStatuses: ReadonlyMap<string, string>,
  currentEpoch: number
): { candidates: DueDeathCandidate[]; skippedAccidents: number } {
  let skippedAccidents = 0;
  const remainingCandidates: DueDeathCandidate[] = [];

  for (const candidate of candidates) {
    const { dog, projected } = candidate;
    const accidentSourceKey = getAccidentIllnessEmergencySourceKey({
      dogId: dog.id,
      projectedDeathEpoch: projected.deathEpoch,
    });
    const emergencyStatus = instantiatedAccidentEventStatuses.get(accidentSourceKey);
    if (projected.cause !== "ACCIDENT_ILLNESS" || !emergencyStatus) {
      remainingCandidates.push(candidate);
      continue;
    }

    skippedAccidents += 1;
    const ageDeathEpoch = getProjectedDogDeathEpoch(dog);
    if (
      emergencyStatus === "TREATED_SURVIVED" &&
      ageDeathEpoch <= currentEpoch
    ) {
      remainingCandidates.push({
        dog,
        projected: { deathEpoch: ageDeathEpoch, cause: "AGE" },
      });
    }
  }

  return { candidates: remainingCandidates, skippedAccidents };
}

function deathNoticeBody(displayName: string, cause: DogDeathCause): string {
  switch (cause) {
    case "ACCIDENT_ILLNESS":
      return `${displayName} has died after an illness or accident.`;
    case "NEONATAL_PUPPY":
      return `${displayName} died during the vulnerable first week of life.`;
    case "WHELPING_DAM":
      return `${displayName} died from whelping complications.`;
    case "AGE":
    default:
      return `${displayName} has died of old age.`;
  }
}

function possessiveName(name: string): string {
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}

async function getLitterLossNoticeBody(args: {
  client: DbClient;
  litterId: string | null | undefined;
}): Promise<string> {
  if (!args.litterId) {
    return "One puppy from a litter was lost before placement age.";
  }

  const litter = await args.client.litter.findUnique({
    where: {
      id: args.litterId,
    },
    select: {
      dam: {
        select: {
          regNumber: true,
          registeredName: true,
          callName: true,
          visibleTitlePrefix: true,
          visibleTitleSuffix: true,
        },
      },
    },
  });

  if (!litter) {
    return "One puppy from a litter was lost before placement age.";
  }

  const damName = formatDogDisplayName(litter.dam);

  return `One puppy from ${possessiveName(
    damName
  )} litter was lost before placement age.`;
}

function breedingFailureNote(regNumber: string, cause: DogDeathCause): string {
  if (cause === "ACCIDENT_ILLNESS") {
    return `Dam ${regNumber} died after an illness or accident before the breeding could be completed.`;
  }

  return `Dam ${regNumber} died before the breeding could be completed.`;
}

export async function markDogDeceased(args: {
  client: DbClient;
  dogId: string;
  regNumber: string;
  ownerKennelId: string | null;
  displayName: string;
  deathEpoch: number;
  cause: DogDeathCause;
  birthEpoch?: number;
  originType?: string | null;
  litterId?: string | null;
}): Promise<boolean> {
  const {
    client,
    dogId,
    regNumber,
    ownerKennelId,
    displayName,
    deathEpoch,
    cause,
    litterId,
  } = args;
  const isNeonatalLoss = cause === "NEONATAL_PUPPY";
  const update = await client.dog.updateMany({
    where: {
      id: dogId,
      lifecycleState: {
        in: ["ALIVE", "RETIRED"],
      },
    },
    data: {
      lifecycleState: "DECEASED",
      deathEpoch,
      visibilityState: isNeonatalLoss ? "HIDDEN_NEONATAL_LOSS" : "VISIBLE",
      isPlayerVisible: !isNeonatalLoss,
      showInMemoriam: !isNeonatalLoss,
      marketState: "NOT_FOR_SALE",
    },
  });

  if (update.count === 0) {
    return false;
  }

  await reconcileSelectedStudContractPuppyDeath({
    client,
    dogId,
    currentEpoch: deathEpoch,
  });
  await extinguishStudContractReturnServicesForDog({
    client,
    dogId,
    extinguishedAt: new Date(),
    sireReason: "SIRE_DIED",
    damReason: "DAM_DIED",
  });

  await client.dogListing.updateMany({
    where: {
      dogId,
      status: "ACTIVE",
    },
    data: {
      status: "EXPIRED",
      expiresAtEpoch: deathEpoch,
    },
  });

  await client.showEntry.updateMany({
    where: {
      dogId,
      entryStatus: "ENTERED",
      showDay: {
        status: { not: "RESULTS_PUBLISHED" },
        scheduledEpoch: {
          gte: deathEpoch,
        },
      },
    },
    data: {
      entryStatus: "INELIGIBLE",
    },
  });

  const returnServiceContracts = await client.studContract.findMany({
    where: {
      status: "ACCEPTED",
      noLitterReturnService: true,
      breedingAttempt: {
        damId: dogId,
        status: { in: ["INITIATED", "PREGNANT", "REPRODUCTIVE_EMERGENCY"] },
      },
    },
    select: { id: true },
  });
  const failureAt = new Date();
  await client.breedingAttempt.updateMany({
    where: {
      damId: dogId,
      status: {
        in: ["INITIATED", "PREGNANT", "REPRODUCTIVE_EMERGENCY"],
      },
    },
    data: {
      status: "FAILED",
      isPregnant: false,
      checkedEpoch: deathEpoch,
      notes: breedingFailureNote(regNumber, cause),
    },
  });
  for (const contract of returnServiceContracts) {
    await createStudContractReturnService({
      client,
      contractId: contract.id,
      trigger: "NO_LITTER",
      availableAt: failureAt,
    });
  }

  if (ownerKennelId) {
    const noticeBody = isNeonatalLoss
      ? await getLitterLossNoticeBody({ client, litterId })
      : deathNoticeBody(displayName, cause);

    await createKennelNotice({
      client,
      kennelId: ownerKennelId,
      type: "DOG_DEATH",
      title: isNeonatalLoss ? "Litter loss" : "Dog death",
      body: noticeBody,
      currentEpoch: deathEpoch,
      linkedDogId: isNeonatalLoss ? null : dogId,
      linkedLitterId: isNeonatalLoss ? litterId ?? null : null,
      metadataJson: {
        cause,
      },
    });
  }

  return true;
}

async function resolveDogDeathsWithClient(args: {
  client: DbClient;
  currentEpoch: number;
  kennelId?: string;
  dogIds?: string[];
}): Promise<{
  deceasedDogIds: string[];
  deceasedDogs: ResolvedDogDeath[];
  candidatesEvaluated: number;
  pagesScanned: number;
  accidentCandidatesSkippedBecauseEventExists: number;
  failures: Array<{ dogId: string; message: string }>;
  dueCandidates: number;
  processedCandidates: number;
}> {
  const { client } = args;
  const dogIds = args.dogIds?.filter(Boolean);

  if (args.dogIds && (!dogIds || dogIds.length === 0)) {
    return {
      deceasedDogIds: [],
      deceasedDogs: [],
      candidatesEvaluated: 0,
      pagesScanned: 0,
      accidentCandidatesSkippedBecauseEventExists: 0,
      failures: [],
      dueCandidates: 0,
      processedCandidates: 0,
    };
  }

  const scanState =
    !args.kennelId && !dogIds
      ? await client.mortalityScanState.upsert({
          where: { id: MORTALITY_SCAN_STATE_ID },
          create: { id: MORTALITY_SCAN_STATE_ID },
          update: {},
          select: { cursorDogId: true, version: true },
        })
      : null;
  let candidates: DeathCandidate[] = await client.dog.findMany({
    where: {
      lifecycleState: {
        in: ["ALIVE", "RETIRED"],
      },
      ...(args.kennelId ? { ownerKennelId: args.kennelId } : {}),
      ...(dogIds && dogIds.length > 0 ? { id: { in: dogIds } } : {}),
      ...(scanState?.cursorDogId ? { id: { gt: scanState.cursorDogId } } : {}),
    },
    orderBy: { id: "asc" },
    ...(scanState ? { take: MORTALITY_SCAN_PAGE_SIZE } : {}),
    select: {
      id: true,
      regNumber: true,
      registeredName: true,
      callName: true,
      visibleTitlePrefix: true,
      visibleTitleSuffix: true,
      ownerKennelId: true,
      birthEpoch: true,
      deathEpoch: true,
      lifecycleState: true,
      marketState: true,
      originType: true,
      litterId: true,
      healthConditionTruths: {
        where: {
          conditionCode: "CARDIAC",
        },
        select: {
          conditionCode: true,
          geneticLiability: true,
          environmentModifier: true,
        },
      },
      healthTests: {
        where: {
          isPublic: true,
          testTypeCode: "CARDIAC",
        },
        orderBy: [{ testedAtEpoch: "desc" }, { createdAt: "desc" }],
        select: {
          testTypeCode: true,
          resultCode: true,
        },
      },
    },
  });

  if (scanState) {
    const nextCursorDogId = candidates.at(-1)?.id ?? null;
    await client.mortalityScanState.updateMany({
      where: {
        id: MORTALITY_SCAN_STATE_ID,
        version: scanState.version,
      },
      data: {
        cursorDogId: candidates.length < MORTALITY_SCAN_PAGE_SIZE ? null : nextCursorDogId,
        version: { increment: 1 },
      },
    });
  }

  const deceasedDogIds: string[] = [];
  const deceasedDogs: ResolvedDogDeath[] = [];
  const maxDeathsThisRun =
    dogIds && dogIds.length > 0
      ? Number.POSITIVE_INFINITY
      : MAX_DEATHS_PER_RESOLUTION;
  const dueCandidatesBeforeAccidentExclusion = candidates
    .map((dog) => ({
      dog,
      projected: getProjectedDogDeath(dog),
    }))
    .filter(({ projected }) => projected.deathEpoch <= args.currentEpoch)
    .sort(
      (left, right) =>
        left.projected.deathEpoch - right.projected.deathEpoch ||
        left.dog.regNumber.localeCompare(right.dog.regNumber)
    );
  const accidentSourceKeys = dueCandidatesBeforeAccidentExclusion
    .filter(({ projected }) => projected.cause === "ACCIDENT_ILLNESS")
    .map(({ dog, projected }) =>
      getAccidentIllnessEmergencySourceKey({
        dogId: dog.id,
        projectedDeathEpoch: projected.deathEpoch,
      })
    );
  const existingAccidentEvents = accidentSourceKeys.length
    ? await client.dogEmergencyCareEvent.findMany({
        where: { sourceKey: { in: accidentSourceKeys } },
        select: { sourceKey: true, status: true },
      })
    : [];
  const instantiatedAccidentEventStatuses = new Map(
    existingAccidentEvents.flatMap((event) =>
      event.sourceKey ? [[event.sourceKey, event.status] as const] : []
    )
  );
  const resolvedAccidentCandidates = resolveInstantiatedAccidentCandidates(
    dueCandidatesBeforeAccidentExclusion,
    instantiatedAccidentEventStatuses,
    args.currentEpoch
  );
  const dueCandidates = resolvedAccidentCandidates.candidates.sort(
    (left, right) =>
      left.projected.deathEpoch - right.projected.deathEpoch ||
      left.dog.regNumber.localeCompare(right.dog.regNumber)
  );
  const dueDeaths = dueCandidates.slice(0, maxDeathsThisRun);
  const failures: Array<{ dogId: string; message: string }> = [];

  for (const { dog, projected } of dueDeaths) {
    try {
      const { deathEpoch, cause } = projected;

    if (cause === "ACCIDENT_ILLNESS") {
      if (!dog.ownerKennelId || dog.marketState === "LISTED_NPC") {
        continue;
      }

      const emergencyCareEvent =
        await createPendingEmergencyForAccidentIllnessDeath({
          client,
          dogId: dog.id,
          kennelIdAtEvent: dog.ownerKennelId,
          createdAtEpoch: args.currentEpoch,
          projectedDeathEpoch: deathEpoch,
          costRollBps: Math.floor(
            seeded01(`${dog.id}:accident-illness:emergency-cost`) * 10_000
          ),
          outcomeSeed: `${dog.id}:accident-illness:${deathEpoch}`,
        });

      if (emergencyCareEvent.status === "PENDING") {
        const noticeSourceKey = getEmergencyVetCareNoticeSourceKey(
          emergencyCareEvent.id
        );
        const existingNotice = await client.kennelNotice.findFirst({
          where: {
            kennelId: dog.ownerKennelId,
            type: "KENNEL_SERVICE",
            linkedDogId: dog.id,
            OR: [
              {
                sourceKey: noticeSourceKey,
              },
              {
                metadataJson: {
                  path: ["emergencyCareEventId"],
                  equals: emergencyCareEvent.id,
                },
              },
            ],
          },
          select: { id: true },
        });

        if (!existingNotice) {
          await createKennelNotice({
            client,
            kennelId: dog.ownerKennelId,
            sourceKey: noticeSourceKey,
            type: "KENNEL_SERVICE",
            title: "Emergency vet care required",
            body: `${formatDogDisplayName(dog)} has a serious medical emergency and needs a care decision.`,
            currentEpoch: args.currentEpoch,
            linkedDogId: dog.id,
            metadataJson: {
              noticeKind: "EMERGENCY_VET_CARE",
              emergencyCareEventId: emergencyCareEvent.id,
              cause,
            },
          });
        }
      }

      continue;
    }

    const changed = await markDogDeceased({
      client,
      dogId: dog.id,
      regNumber: dog.regNumber,
      ownerKennelId: dog.ownerKennelId,
      displayName: formatDogDisplayName(dog),
      deathEpoch,
      cause,
      birthEpoch: dog.birthEpoch,
      originType: dog.originType,
      litterId: dog.litterId,
    });

      if (changed) {
        deceasedDogIds.push(dog.id);
        deceasedDogs.push({
          dogId: dog.id,
          regNumber: dog.regNumber,
          deathEpoch,
          cause,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push({ dogId: dog.id, message });
      console.error("dog mortality candidate resolution failed", {
        dogId: dog.id,
        message,
      });
    }
  }

  return {
    deceasedDogIds,
    deceasedDogs,
    candidatesEvaluated: candidates.length,
    pagesScanned: scanState ? 1 : 0,
    accidentCandidatesSkippedBecauseEventExists:
      resolvedAccidentCandidates.skippedAccidents,
    failures,
    dueCandidates: dueCandidates.length,
    processedCandidates: dueDeaths.length,
  };
}

export async function resolveDogDeaths(args: {
  currentEpoch: number;
  kennelId?: string;
  dogIds?: string[];
  tx?: Prisma.TransactionClient;
}): Promise<{
  deceasedDogIds: string[];
  deceasedDogs: ResolvedDogDeath[];
  candidatesEvaluated: number;
  pagesScanned: number;
  accidentCandidatesSkippedBecauseEventExists: number;
  failures: Array<{ dogId: string; message: string }>;
  dueCandidates: number;
  processedCandidates: number;
}> {
  if (args.tx) {
    return resolveDogDeathsWithClient({
      client: args.tx,
      currentEpoch: args.currentEpoch,
      kennelId: args.kennelId,
      dogIds: args.dogIds,
    });
  }

  return resolveDogDeathsWithClient({
    client: db,
    currentEpoch: args.currentEpoch,
    kennelId: args.kennelId,
    dogIds: args.dogIds,
  });
}
