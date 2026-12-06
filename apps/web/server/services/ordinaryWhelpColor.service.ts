import { deserializeColorGenotype } from "../../../../packages/rules/engines/colorGenotype.engine";
import { loadBreedColorProfile } from "./foundationColor.service";
import { validatePersistedColor, type PersistedColorState } from "./colorPersistence.service";
import { filterOffspringColorCandidates } from "./geneticViability.service";
import type { Prisma } from "@prisma/client";

type Profile = ReturnType<typeof loadBreedColorProfile>;

function validatedParent(args: { breedCode2: string; state: PersistedColorState; load: (breedCode2: string, revision: string) => Profile }) {
  const { breedCode2, state, load } = args;
  if (typeof state.colorDatasetRevision !== "string" || typeof state.colorGenotype !== "string") throw new Error("Whelp Color: initialized parental Color is required.");
  const profile = load(breedCode2, state.colorDatasetRevision);
  if (validatePersistedColor({ breedCode2, state, profile }) !== "INITIALIZED") throw new Error("Whelp Color: initialized parental Color is required.");
  return deserializeColorGenotype(state.colorGenotype);
}

/** Pin the policy while holding the same Breed row lock used by foundation creation. */
export async function selectBreedingColorPolicy(args: { tx: Prisma.TransactionClient; breedCode2: string; sireId: string; damId: string; profileLoader?: (breedCode2: string, revision: string) => Profile }) {
  const { tx, breedCode2 } = args;
  const rows = await tx.$queryRaw<Array<{ colorActivationState: "PENDING" | "INITIALIZING" | "ACTIVE"; colorDatasetRevision: string | null }>>`
    SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${breedCode2} FOR SHARE
  `;
  if (rows.length !== 1) throw new Error("Breeding Color: breed was not found.");
  const { colorActivationState: state, colorDatasetRevision: revision } = rows[0];
  if (state === "PENDING") return {};
  if (state === "INITIALIZING") return { colorViabilityPolicy: "GRANDFATHERED" as const, colorDatasetRevision: null };
  if (state !== "ACTIVE" || !revision || revision.trim() !== revision) throw new Error("Breeding Color: invalid active reference revision.");
  const load = args.profileLoader ?? loadBreedColorProfile;
  const profile = load(breedCode2, revision);
  if (profile.breed.breedCode2 !== breedCode2 || profile.datasetRevision !== revision) throw new Error("Breeding Color: reference profile mismatch.");
  const parents = await tx.dog.findMany({ where: { id: { in: [args.sireId, args.damId] } }, select: { id: true, breedCode2: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } });
  for (const id of [args.sireId, args.damId]) {
    const parent = parents.find((row) => row.id === id);
    if (!parent || parent.breedCode2 !== breedCode2) throw new Error("Breeding Color: parent breed mismatch or parent missing.");
    validatedParent({ breedCode2, state: parent, load });
  }
  return { colorViabilityPolicy: "PROSPECTIVE" as const, colorDatasetRevision: revision };
}

/** Prepares Color for original candidate slots; this function does not write or assign registrations. */
export function prepareOrdinaryWhelpColor(args: {
  attemptId: string;
  breedCode2: string;
  revision: string;
  policy?: "PROSPECTIVE" | "GRANDFATHERED";
  candidateCount: number;
  sire: PersistedColorState;
  dam: PersistedColorState;
  profileLoader?: (breedCode2: string, revision: string) => Profile;
}) {
  const { attemptId, breedCode2, revision, candidateCount, sire, dam } = args;
  if (!Number.isSafeInteger(candidateCount) || candidateCount < 1) throw new Error("Whelp Color: invalid candidate count.");
  const load = args.profileLoader ?? loadBreedColorProfile;
  const profile = load(breedCode2, revision);
  if (profile.breed.breedCode2 !== breedCode2 || profile.datasetRevision !== revision) throw new Error("Whelp Color: reference profile mismatch.");
  return filterOffspringColorCandidates({ breedingAttemptId: attemptId, breedCode2, profile, sire: validatedParent({ breedCode2, state: sire, load }), dam: validatedParent({ breedCode2, state: dam, load }), policy: args.policy ?? "PROSPECTIVE", candidateSlots: Array.from({ length: candidateCount }, (_, index) => index + 1) });
}

/** Resolve the attempt's fixed viability policy against a transactionally locked Breed row. */
export async function prepareWhelpColorForAttempt(args: { tx: Prisma.TransactionClient; attempt: { id: string; sireId: string; damId: string; breedCode2: string; colorViabilityPolicy: "PROSPECTIVE" | "GRANDFATHERED" | null; colorDatasetRevision: string | null }; candidateCount: number }) {
  const { tx, attempt, candidateCount } = args;
  const rows = await tx.$queryRaw<Array<{ colorActivationState: "PENDING" | "INITIALIZING" | "ACTIVE"; colorDatasetRevision: string | null }>>`
    SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${attempt.breedCode2} FOR SHARE
  `;
  if (rows.length !== 1) throw new Error("Whelp Color: breed was not found.");
  const isProspective = attempt.colorViabilityPolicy === "PROSPECTIVE";
  const revision = isProspective ? attempt.colorDatasetRevision : rows[0].colorActivationState === "ACTIVE" ? rows[0].colorDatasetRevision : null;
  if ((isProspective || rows[0].colorActivationState === "ACTIVE") && !revision) throw new Error("Whelp Color: required reference revision is missing.");
  if (!revision) return { plan: undefined, isProspective };
  // Parent snapshots loaded before the Breed lock may predate an activation.
  const parents = await tx.dog.findMany({ where: { id: { in: [attempt.sireId, attempt.damId] } }, select: { id: true, breedCode2: true, colorGenotype: true, colorPhenotype: true, colorDatasetRevision: true } });
  const sire = parents.find((parent) => parent.id === attempt.sireId);
  const dam = parents.find((parent) => parent.id === attempt.damId);
  if (!sire || !dam || sire.breedCode2 !== attempt.breedCode2 || dam.breedCode2 !== attempt.breedCode2) throw new Error("Whelp Color: parent breed mismatch or parent missing.");
  const plan = prepareOrdinaryWhelpColor({ attemptId: attempt.id, breedCode2: attempt.breedCode2, revision, policy: isProspective ? "PROSPECTIVE" : "GRANDFATHERED", candidateCount, sire, dam });
  return { plan, isProspective };
}
