import { createHash } from "node:crypto";
import { assertDefinedColorAlleles } from "../../../../packages/rules/engines/colorAlleles.engine";
import { type ColorGenotypeV1, type ColorLocusV1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import { inheritColorGenotype } from "../../../../packages/rules/engines/colorInheritance.engine";
import type { assembleBreedColorProfile } from "./breedColorReferenceData.service";
import { prepareColorPersistence } from "./colorPersistence.service";

/** Stable random-stream version; changing this changes inherited genetic truth. */
export const COLOR_OFFSPRING_RANDOM_VERSION = "showring-color-offspring-v1";
type BreedColorProfile = ReturnType<typeof assembleBreedColorProfile>;

/** Generates genetic truth only. Candidate slots are one-based and never renumbered after filtering. */
export function generateOffspringColor(args: {
  breedingAttemptId: string;
  candidateSlot: number;
  sire: ColorGenotypeV1;
  dam: ColorGenotypeV1;
  breedCode2: string;
  profile: BreedColorProfile;
}) {
  const { breedingAttemptId, candidateSlot, sire, dam, breedCode2, profile } = args;
  if (typeof breedingAttemptId !== "string" || !breedingAttemptId.trim() || breedingAttemptId.trim() !== breedingAttemptId) throw new Error("Offspring Color: durable breeding attempt identity is required.");
  if (!Number.isSafeInteger(candidateSlot) || candidateSlot < 1) throw new Error("Offspring Color: candidate slot must be a positive safe integer.");
  assertDefinedColorAlleles(sire);
  assertDefinedColorAlleles(dam);
  const random01 = (locus: ColorLocusV1, parent: "sire" | "dam") => {
    const address = JSON.stringify([COLOR_OFFSPRING_RANDOM_VERSION, breedingAttemptId, candidateSlot, locus, parent]);
    return createHash("sha256").update(address, "utf8").digest().readUInt32BE(0) / 0x100000000;
  };
  const genotype = inheritColorGenotype({ sire, dam, random01 });
  assertDefinedColorAlleles(genotype);
  return { genotype, persistence: prepareColorPersistence({ breedCode2, genotype, profile }) };
}
