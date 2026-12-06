import { assertDefinedColorAlleles, COLOR_ALLELES_V1, resolveColorLocusV1 } from "./colorAlleles.engine";
import type { ColorGenotypeV1 } from "./colorGenotype.engine";

export type EumelaninPigment = "BLACK" | "BROWN" | "DILUTED_BLACK" | "DILUTED_BROWN";

/** Underlying pigment only: this does not determine whether it is visible. */
export function resolveEumelaninPigment(genotype: ColorGenotypeV1): EumelaninPigment {
  assertDefinedColorAlleles(genotype);
  const b = genotype.loci.find((entry) => entry.locus === "B")!;
  const d = genotype.loci.find((entry) => entry.locus === "D")!;
  const base = resolveColorLocusV1(genotype.version, "B", b.alleles);
  const density = resolveColorLocusV1(genotype.version, "D", d.alleles);
  if (base === COLOR_ALLELES_V1.B.dominantState && density === COLOR_ALLELES_V1.D.dominantState) return "BLACK";
  if (base === COLOR_ALLELES_V1.B.recessiveState && density === COLOR_ALLELES_V1.D.dominantState) return "BROWN";
  if (base === COLOR_ALLELES_V1.B.dominantState && density === COLOR_ALLELES_V1.D.recessiveState) return "DILUTED_BLACK";
  if (base === COLOR_ALLELES_V1.B.recessiveState && density === COLOR_ALLELES_V1.D.recessiveState) return "DILUTED_BROWN";
  throw new Error("Unexpected B/D locus resolution.");
}
