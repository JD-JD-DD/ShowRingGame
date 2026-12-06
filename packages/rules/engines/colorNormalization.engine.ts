import type { BaseColorPhenotype, ColorPhenotypeWithMerle, EumelaninPigment } from "./colorExpression.engine";

export type VisibleEumelaninComponent = { visibleEumelaninPigment: EumelaninPigment | null };
export type NormalizedMerlePattern = "NONE" | "MERLE" | "HARLEQUIN";
export type MerleDepigmentation = "NONE" | "HARLEQUIN_PATTERN" | "EXTENSIVE_WHITE";
export type NormalizedMerleComponent = { merlePattern: NormalizedMerlePattern; merleDepigmentation: MerleDepigmentation };

/** Broad simulation classes, not predictions of exact white coverage. */
export function normalizeMerleDepigmentation(phenotype: ColorPhenotypeWithMerle): NormalizedMerleComponent {
  const merlePattern: NormalizedMerlePattern = phenotype.harlequinApplicable ? "HARLEQUIN" : phenotype.merleExpression !== "NONE" ? "MERLE" : "NONE";
  const merleDepigmentation: MerleDepigmentation = phenotype.doubleMerlePotential ? "EXTENSIVE_WHITE" : phenotype.harlequinApplicable ? "HARLEQUIN_PATTERN" : "NONE";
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
