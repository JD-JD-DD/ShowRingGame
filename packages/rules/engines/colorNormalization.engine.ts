import type { BaseColorPhenotype, EumelaninPigment } from "./colorExpression.engine";

export type VisibleEumelaninComponent = { visibleEumelaninPigment: EumelaninPigment | null };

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
