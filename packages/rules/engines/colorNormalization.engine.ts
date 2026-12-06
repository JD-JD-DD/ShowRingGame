import type { BaseColorPhenotype, ColorPhenotypeWithMerle, ColorPhenotypeWithTickingRoaning, EumelaninPigment } from "./colorExpression.engine";

export type VisibleEumelaninComponent = { visibleEumelaninPigment: EumelaninPigment | null };
export type NormalizedMerlePattern = "NONE" | "MERLE" | "HARLEQUIN";
export type MerleDepigmentation = "NONE" | "HARLEQUIN_PATTERN" | "EXTENSIVE_WHITE";
export type NormalizedMerleComponent = { merlePattern: NormalizedMerlePattern; merleDepigmentation: MerleDepigmentation };
export const COLOR_PHENOTYPE_V1 = "showring-color-phenotype-v1" as const;
export type NormalizedColorPhenotypeV1 = {
  version: typeof COLOR_PHENOTYPE_V1;
  visibleEumelaninPigment: EumelaninPigment | null;
  pattern: ColorPhenotypeWithTickingRoaning["pattern"];
  phaeomelaninIntensity: ColorPhenotypeWithTickingRoaning["phaeomelaninIntensity"];
  maskApplicable: boolean;
  brindleApplicable: boolean;
  merlePattern: NormalizedMerlePattern;
  merleDepigmentation: MerleDepigmentation;
  whiteSpotting: ColorPhenotypeWithTickingRoaning["whiteSpotting"];
  tickingRoaning: ColorPhenotypeWithTickingRoaning["tickingRoaning"];
};

/** Versioned descriptive boundary; not a canonical Color key. */
export function normalizeColorPhenotype(phenotype: ColorPhenotypeWithTickingRoaning): NormalizedColorPhenotypeV1 {
  const { visibleEumelaninPigment } = normalizeVisibleEumelanin(phenotype);
  const { merlePattern, merleDepigmentation } = normalizeMerleDepigmentation(phenotype);
  return {
    version: COLOR_PHENOTYPE_V1,
    visibleEumelaninPigment,
    pattern: phenotype.pattern,
    phaeomelaninIntensity: phenotype.phaeomelaninIntensity,
    maskApplicable: phenotype.maskApplicable,
    brindleApplicable: phenotype.brindleApplicable,
    merlePattern,
    merleDepigmentation,
    whiteSpotting: phenotype.whiteSpotting,
    tickingRoaning: phenotype.tickingRoaning,
  };
}

/** Broad simulation classes, not predictions of exact white coverage. */
export function normalizeMerleDepigmentation(phenotype: ColorPhenotypeWithMerle): NormalizedMerleComponent {
  const visible = normalizeVisibleEumelanin(phenotype).visibleEumelaninPigment !== null;
  const merlePattern: NormalizedMerlePattern = !visible ? "NONE" : phenotype.harlequinApplicable ? "HARLEQUIN" : phenotype.merleExpression !== "NONE" ? "MERLE" : "NONE";
  const merleDepigmentation: MerleDepigmentation = phenotype.doubleMerlePotential ? "EXTENSIVE_WHITE" : visible && phenotype.harlequinApplicable ? "HARLEQUIN_PATTERN" : "NONE";
  return { merlePattern, merleDepigmentation };
}

/** Broad coat pigment applicability before exact marking coverage or placement. */
export function normalizeVisibleEumelanin(phenotype: BaseColorPhenotype): VisibleEumelaninComponent {
  switch (phenotype.pattern) {
    case "RECESSIVE_RED": return { visibleEumelaninPigment: null };
    case "DOMINANT_YELLOW": return { visibleEumelaninPigment: phenotype.maskApplicable || phenotype.brindleApplicable ? phenotype.eumelaninPigment : null };
    case "SOLID_EUMELANIN":
    case "SHADED_YELLOW":
    case "AGOUTI":
    case "BLACK_SADDLE":
    case "BLACK_BACK": return { visibleEumelaninPigment: phenotype.eumelaninPigment };
    default: {
      const unrecognized: never = phenotype.pattern;
      throw new Error(`Unsupported base coat pattern: ${String(unrecognized)}.`);
    }
  }
}
