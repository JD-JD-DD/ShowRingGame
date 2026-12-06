import { assertColorGenotype, COLOR_GENOTYPE_V1, type ColorGenotypeV1 } from "./colorGenotype.engine";

/** Functionally equivalent molecular variants are consolidated into these symbols. */
export const COLOR_ALLELES_V1 = {
  B: { gene: "TYRP1", dominant: "B", recessive: "b", dominantState: "black eumelanin", recessiveState: "brown eumelanin" },
  D: { gene: "MLPH", dominant: "D", recessive: "d", dominantState: "dense pigment", recessiveState: "diluted pigment" },
} as const;

export type DefinedColorLocusV1 = keyof typeof COLOR_ALLELES_V1;
export type ColorLocusStateV1 = typeof COLOR_ALLELES_V1[DefinedColorLocusV1]["dominantState" | "recessiveState"];

function definition(version: string, locus: string) {
  if (version !== COLOR_GENOTYPE_V1) throw new Error("Unsupported Color genotype version.");
  if (!Object.hasOwn(COLOR_ALLELES_V1, locus)) throw new Error(`No Color allele definition for locus ${locus}.`);
  return COLOR_ALLELES_V1[locus as DefinedColorLocusV1];
}

function validatePair(version: string, locus: string, alleles: unknown) {
  const rule = definition(version, locus);
  if (!Array.isArray(alleles) || alleles.length !== 2 || !alleles.every((allele) => allele === rule.dominant || allele === rule.recessive)) {
    throw new Error(`Unsupported allele pair for Color locus ${locus}.`);
  }
  return rule;
}

/** Separately validate defined biology; other v1 loci remain structurally validated only. */
export function assertDefinedColorAlleles(value: unknown): asserts value is ColorGenotypeV1 {
  assertColorGenotype(value);
  for (const entry of value.loci) {
    if (Object.hasOwn(COLOR_ALLELES_V1, entry.locus)) validatePair(value.version, entry.locus, entry.alleles);
  }
}

/** Resolves one defined locus without changing or discarding either inherited allele. */
export function resolveColorLocusV1(version: string, locus: DefinedColorLocusV1, alleles: readonly [string, string]): ColorLocusStateV1 {
  const rule = validatePair(version, locus, alleles);
  return alleles.includes(rule.dominant) ? rule.dominantState : rule.recessiveState;
}
