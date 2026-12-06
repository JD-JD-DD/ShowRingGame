import { Prisma } from "@prisma/client";
import { assertDefinedColorAlleles } from "../../../../packages/rules/engines/colorAlleles.engine";
import { resolveColorPhenotypeWithTickingRoaning } from "../../../../packages/rules/engines/colorExpression.engine";
import { deserializeColorGenotype, serializeColorGenotype, type ColorGenotypeV1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import { identifyColor } from "../../../../packages/rules/engines/colorIdentification.engine";
import { COLOR_PHENOTYPE_V1, normalizeColorPhenotype, type NormalizedColorPhenotypeV1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import type { assembleBreedColorProfile } from "./breedColorReferenceData.service";

/** Supply a profile returned by the canonical validated reference-data assembler. */
type BreedColorProfile = ReturnType<typeof assembleBreedColorProfile>;
export type ColorPersistenceTuple = {
  colorGenotype: string;
  colorPhenotype: NormalizedColorPhenotypeV1;
  colorDatasetRevision: string;
};
export type PersistedColorState = { colorGenotype: unknown; colorPhenotype: unknown; colorDatasetRevision: unknown };

/** No reads or writes: the caller explicitly supplies the dog's breed and assembled profile. */
export function prepareColorPersistence(args: { breedCode2: string; genotype: ColorGenotypeV1; profile: BreedColorProfile }): ColorPersistenceTuple {
  const { breedCode2, genotype, profile } = args;
  if (!breedCode2 || breedCode2 !== profile.breed.breedCode2) throw new Error("Color persistence: breed does not match the reference profile.");
  if (typeof profile.datasetRevision !== "string" || !profile.datasetRevision.trim() || profile.datasetRevision.trim() !== profile.datasetRevision) throw new Error("Color persistence: invalid dataset revision.");
  assertDefinedColorAlleles(genotype);
  if (genotype.version !== profile.genotypeVersion || profile.phenotypeVersion !== COLOR_PHENOTYPE_V1) throw new Error("Color persistence: reference profile version mismatch.");
  const colorPhenotype = normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(genotype, profile.whiteSpotting));
  identifyColor(colorPhenotype);
  return { colorGenotype: serializeColorGenotype(genotype), colorPhenotype, colorDatasetRevision: profile.datasetRevision };
}

/**
 * Plain null is SQL NULL from a Dog read, guaranteed by Dog_color_state_check.
 * For Prisma write inputs, DbNull is accepted and JsonNull/AnyNull are rejected.
 * JSON null and SQL NULL are indistinguishable in a plain Prisma JSON read, so
 * do not use this read contract for sources lacking the database constraint.
 */
export function validatePersistedColor(args: { breedCode2: string; state: PersistedColorState; profile?: BreedColorProfile }): "UNINITIALIZED" | "INITIALIZED" {
  const { state, profile, breedCode2 } = args;
  if (!breedCode2 || (profile && breedCode2 !== profile.breed.breedCode2)) throw new Error("Color persistence: breed does not match the reference profile.");
  if (state.colorPhenotype === Prisma.JsonNull || state.colorPhenotype === Prisma.AnyNull) throw new Error("Color persistence: JSON null is not SQL NULL.");
  const phenotypeNull = state.colorPhenotype === null || state.colorPhenotype === Prisma.DbNull;
  if (state.colorGenotype === null && phenotypeNull && state.colorDatasetRevision === null) return "UNINITIALIZED";
  if (typeof state.colorGenotype !== "string" || phenotypeNull || typeof state.colorDatasetRevision !== "string" || !state.colorDatasetRevision.trim() || state.colorDatasetRevision.trim() !== state.colorDatasetRevision) throw new Error("Color persistence: partial or invalid initialized state.");
  if (!profile) throw new Error("Color persistence: initialized state requires its recorded reference profile.");
  if (state.colorDatasetRevision !== profile.datasetRevision) throw new Error("Color persistence: dataset revision mismatch.");
  const genotype = deserializeColorGenotype(state.colorGenotype);
  const expected = prepareColorPersistence({ breedCode2, genotype, profile });
  const phenotype = state.colorPhenotype;
  if (!phenotype || typeof phenotype !== "object" || Array.isArray(phenotype)) throw new Error("Color persistence: invalid phenotype object.");
  const keys = Object.keys(phenotype);
  const expectedKeys = Object.keys(expected.colorPhenotype);
  if (keys.length !== expectedKeys.length || !expectedKeys.every((key) => Object.hasOwn(phenotype, key))) throw new Error("Color persistence: unexpected phenotype properties.");
  if (identifyColor(phenotype as NormalizedColorPhenotypeV1) !== identifyColor(expected.colorPhenotype)) throw new Error("Color persistence: phenotype does not match genotype and reference profile.");
  return "INITIALIZED";
}
