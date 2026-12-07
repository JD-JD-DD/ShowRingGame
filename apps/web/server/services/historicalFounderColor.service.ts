import { Prisma } from "@prisma/client";
import { buildRegNumber } from "@showring/rules";
import type { assembleBreedColorProfile } from "./breedColorReferenceData.service";
import { sampleFounderColor } from "./colorFounderSampling.service";
import { validatePersistedColor, type PersistedColorState } from "./colorPersistence.service";
import { loadBreedColorProfile } from "./foundationColor.service";

type Profile = ReturnType<typeof assembleBreedColorProfile>;
export type HistoricalFounder = PersistedColorState & {
  id: string; regNumber: string; breedCode2: string; originType: string;
  isFoundation: boolean; sireId: string | null; damId: string | null;
};

function assertFounder(dog: HistoricalFounder, breedCode2: string): void {
  if (typeof dog.id !== "string" || !dog.id.trim() || dog.id !== dog.id.trim()) throw new Error("Historical founder Color: invalid dog identity.");
  if (dog.breedCode2 !== breedCode2 || dog.originType !== "FOUNDATION" || dog.isFoundation !== true || dog.sireId !== null || dog.damId !== null) throw new Error("Historical founder Color: inconsistent foundation identity or pedigree.");
  const match = typeof dog.regNumber === "string" ? /^([A-Z]{2})(\d{7})(\d{2})$/.exec(dog.regNumber) : null;
  if (!match || match[1] !== breedCode2 || Number(match[3]) < 1 || buildRegNumber(match[1], match[2], Number(match[3])) !== dog.regNumber) throw new Error("Historical founder Color: invalid registration number.");
}

/** Caller supplies a transaction; this operation neither creates dogs nor changes activation state. */
export async function initializeHistoricalFounderColor(args: {
  tx: Prisma.TransactionClient;
  dog: HistoricalFounder;
  profile: Profile;
  profileLoader?: (breedCode2: string, revision: string) => Profile;
}): Promise<"INITIALIZED" | "ALREADY_INITIALIZED"> {
  const { tx, dog, profile } = args;
  assertFounder(dog, profile.breed.breedCode2);
  const rows = await tx.$queryRaw<Array<{ colorActivationState: string; colorDatasetRevision: string | null }>>`
    SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${dog.breedCode2} FOR SHARE
  `;
  if (rows.length !== 1 || rows[0].colorActivationState !== "INITIALIZING" || rows[0].colorDatasetRevision !== profile.datasetRevision) throw new Error("Historical founder Color: breed is not initializing with the selected revision.");
  const select = { id: true, regNumber: true, breedCode2: true, originType: true, isFoundation: true, sireId: true, damId: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } as const;
  const read = async () => {
    const current = await tx.dog.findUnique({ where: { id: dog.id }, select });
    if (!current) throw new Error("Historical founder Color: dog not found.");
    assertFounder(current, dog.breedCode2);
    if (current.regNumber !== dog.regNumber) throw new Error("Historical founder Color: registration changed.");
    return current;
  };
  const current = await read();
  const validate = (state: HistoricalFounder) => {
    const revision = state.colorDatasetRevision;
    const recordedProfile = typeof revision === "string" ? (revision === profile.datasetRevision ? profile : (args.profileLoader ?? loadBreedColorProfile)(dog.breedCode2, revision)) : undefined;
    return validatePersistedColor({ breedCode2: dog.breedCode2, state, profile: recordedProfile });
  };
  if (validate(current) === "INITIALIZED") return "ALREADY_INITIALIZED";
  const persistence = sampleFounderColor({ founderId: current.regNumber, breedCode2: current.breedCode2, profile, purpose: "HISTORICAL" }).persistence;
  const updated = await tx.dog.updateMany({
    where: { id: current.id, regNumber: current.regNumber, breedCode2: current.breedCode2, originType: "FOUNDATION", isFoundation: true, sireId: null, damId: null, colorGenotype: null, colorPhenotype: { equals: Prisma.DbNull }, colorDatasetRevision: null },
    data: persistence,
  });
  if (updated.count === 1) return "INITIALIZED";
  if (updated.count !== 0) throw new Error("Historical founder Color: unexpected update count.");
  if (validate(await read()) === "INITIALIZED") return "ALREADY_INITIALIZED";
  throw new Error("Historical founder Color: concurrent change prevented initialization; retry.");
}
