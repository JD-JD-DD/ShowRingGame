import { COLOR_PHENOTYPE_V1, type NormalizedColorPhenotypeV1 } from "./colorNormalization.engine";

const pigments = ["BLACK", "BROWN", "DILUTED_BLACK", "DILUTED_BROWN"] as const satisfies readonly NonNullable<NormalizedColorPhenotypeV1["visibleEumelaninPigment"]>[];
const patterns = ["RECESSIVE_RED", "SOLID_EUMELANIN", "DOMINANT_YELLOW", "SHADED_YELLOW", "AGOUTI", "BLACK_SADDLE", "BLACK_BACK"] as const satisfies readonly NormalizedColorPhenotypeV1["pattern"][];
const intensities = ["VERY_LOW", "LOW", "MEDIUM", "HIGH", "VERY_HIGH"] as const satisfies readonly NonNullable<NormalizedColorPhenotypeV1["phaeomelaninIntensity"]>[];
const merlePatterns = ["NONE", "MERLE", "HARLEQUIN"] as const satisfies readonly NormalizedColorPhenotypeV1["merlePattern"][];
const depigmentations = ["NONE", "HARLEQUIN_PATTERN", "EXTENSIVE_WHITE"] as const satisfies readonly NormalizedColorPhenotypeV1["merleDepigmentation"][];
const spotting = ["NONE", "MINIMAL", "IRISH", "PIEBALD", "EXTREME_WHITE"] as const satisfies readonly NormalizedColorPhenotypeV1["whiteSpotting"][];
const ticking = ["NONE", "TICKING", "ROANING"] as const satisfies readonly NormalizedColorPhenotypeV1["tickingRoaning"][];

function isMember(value: unknown, options: readonly string[]): boolean {
  return typeof value === "string" && options.includes(value);
}

/** Canonical v1 JSON tuple; explicitly selected fields exclude unrelated data. */
export function identifyColor(phenotype: NormalizedColorPhenotypeV1): string {
  if (!phenotype || typeof phenotype !== "object" || Array.isArray(phenotype)) throw new Error("Invalid normalized Color phenotype.");
  if (phenotype.version !== COLOR_PHENOTYPE_V1) throw new Error("Unsupported Color phenotype version.");
  if (!(phenotype.visibleEumelaninPigment === null || isMember(phenotype.visibleEumelaninPigment, pigments)) ||
      !isMember(phenotype.pattern, patterns) ||
      !(phenotype.phaeomelaninIntensity === null || isMember(phenotype.phaeomelaninIntensity, intensities)) ||
      typeof phenotype.maskApplicable !== "boolean" || typeof phenotype.brindleApplicable !== "boolean" ||
      !isMember(phenotype.merlePattern, merlePatterns) || !isMember(phenotype.merleDepigmentation, depigmentations) ||
      !isMember(phenotype.whiteSpotting, spotting) || !isMember(phenotype.tickingRoaning, ticking)) {
    throw new Error("Invalid normalized Color phenotype component.");
  }
  return JSON.stringify([phenotype.version, phenotype.visibleEumelaninPigment, phenotype.pattern,
    phenotype.phaeomelaninIntensity, phenotype.maskApplicable, phenotype.brindleApplicable,
    phenotype.merlePattern, phenotype.merleDepigmentation, phenotype.whiteSpotting, phenotype.tickingRoaning]);
}
