import { assertColorGenotype, COLOR_GENOTYPE_V1_LOCI, type ColorGenotypeV1, type ColorLocusV1 } from "./colorGenotype.engine";

/** Must return a stable, independent uniform [0, 1) value for each address. */
export type ColorInheritanceRandom = (locus: ColorLocusV1, parent: "sire" | "dam") => number;

/** Pure diploid segregation. The supplied random source must be keyed, not sequential. */
export function inheritColorGenotype(input: {
  sire: ColorGenotypeV1;
  dam: ColorGenotypeV1;
  random01: ColorInheritanceRandom;
}): ColorGenotypeV1 {
  assertColorGenotype(input.sire);
  assertColorGenotype(input.dam);
  if (input.sire.version !== input.dam.version) throw new Error("Incompatible Color genotype versions.");
  if (typeof input.random01 !== "function") throw new Error("A keyed Color random source is required.");

  const sire = new Map(input.sire.loci.map(({ locus, alleles }) => [locus, alleles]));
  const dam = new Map(input.dam.loci.map(({ locus, alleles }) => [locus, alleles]));
  const choose = (locus: ColorLocusV1, parent: "sire" | "dam", alleles: readonly [string, string]): string => {
    const roll = input.random01(locus, parent);
    if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new Error(`Invalid Color random value for ${locus} ${parent}: expected [0, 1).`);
    return alleles[roll < 0.5 ? 0 : 1];
  };
  const offspring: ColorGenotypeV1 = {
    version: input.sire.version,
    loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({
      locus,
      alleles: [choose(locus, "sire", sire.get(locus)!), choose(locus, "dam", dam.get(locus)!)],
    })),
  };
  assertColorGenotype(offspring);
  return offspring;
}
