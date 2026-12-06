import { assertColorGenotype, COLOR_GENOTYPE_V1, type ColorGenotypeV1 } from "./colorGenotype.engine";

/** Functionally equivalent molecular variants are consolidated into these symbols. */
export const COLOR_ALLELES_V1 = {
  A: { gene: "ASIP", dominance: ["DY", "SY", "AG", "BS", "BB", "a"], meanings: { DY: "Dominant yellow", SY: "Shaded yellow", AG: "Agouti", BS: "Black saddle", BB: "Black back / tan-point pattern", a: "Recessive black" } },
  B: { gene: "TYRP1", dominant: "B", recessive: "b", dominantState: "black eumelanin", recessiveState: "brown eumelanin" },
  D: { gene: "MLPH", dominant: "D", recessive: "d", dominantState: "dense pigment", recessiveState: "diluted pigment" },
  E: { gene: "MC1R", dominance: ["Em", "E", "e"], meanings: { Em: "melanistic mask potential", E: "normal eumelanin expression permitted", e: "recessive red" } },
  K: { gene: "CBD103", dominance: ["KB", "kbr", "ky"], meanings: { KB: "dominant eumelanin expression", kbr: "brindle potential", ky: "Agouti pattern expression permitted" } },
  M: { gene: "PMEL", alleles: ["M", "m"], states: ["Non-merle", "Single merle", "Double merle"] },
  H: { gene: "PSMB7", alleles: ["H", "h"], states: ["No harlequin modifier", "Harlequin modifier present", "Presumed embryonic-lethal genotype"] },
  S: { gene: "MITF-associated", unorderedPairs: ["S", "si", "sp", "sw"], meanings: { S: "Solid pigmentation potential", si: "Irish spotting potential", sp: "Piebald spotting potential", sw: "Extreme white spotting potential" } },
  "T/R": { gene: "USH2A-associated", unorderedPairs: ["TR", "T", "t"], meanings: { t: "Clear white areas", T: "Ticking potential", TR: "Roaning potential" } },
  I: { alleleValues: { IH: 2, IM: 1, IL: 0 }, levels: ["Very low", "Low", "Medium", "High", "Very high"] },
} as const;

export type DefinedColorLocusV1 = keyof typeof COLOR_ALLELES_V1;
type SpottingAlleleV1 = typeof COLOR_ALLELES_V1.S.unorderedPairs[number];
type TickingAlleleV1 = (typeof COLOR_ALLELES_V1)["T/R"]["unorderedPairs"][number];
export type ColorLocusStateV1 = typeof COLOR_ALLELES_V1.B["dominantState" | "recessiveState"] | typeof COLOR_ALLELES_V1.D["dominantState" | "recessiveState"] | typeof COLOR_ALLELES_V1.A.dominance[number] | typeof COLOR_ALLELES_V1.E.dominance[number] | typeof COLOR_ALLELES_V1.K.dominance[number] | typeof COLOR_ALLELES_V1.M.states[number] | typeof COLOR_ALLELES_V1.H.states[number] | `${SpottingAlleleV1}/${SpottingAlleleV1}` | `${TickingAlleleV1}/${TickingAlleleV1}` | { score: number; level: typeof COLOR_ALLELES_V1.I.levels[number] };

function definition(version: string, locus: string) {
  if (version !== COLOR_GENOTYPE_V1) throw new Error("Unsupported Color genotype version.");
  if (!Object.hasOwn(COLOR_ALLELES_V1, locus)) throw new Error(`No Color allele definition for locus ${locus}.`);
  return COLOR_ALLELES_V1[locus as DefinedColorLocusV1];
}

/** Canonical case-sensitive allele identifiers for a supported version and locus. */
export function getColorAlleles(version: string, locus: string): readonly string[] {
  const rule = definition(version, locus);
  return "dominance" in rule ? rule.dominance : "unorderedPairs" in rule ? rule.unorderedPairs : "alleleValues" in rule ? Object.keys(rule.alleleValues) : "states" in rule ? rule.alleles : [rule.dominant, rule.recessive];
}

function validatePair(version: string, locus: string, alleles: unknown) {
  const rule = definition(version, locus);
  const allowed = getColorAlleles(version, locus);
  if (!Array.isArray(alleles) || alleles.length !== 2 || !alleles.every((allele) => allowed.includes(allele))) {
    throw new Error(`Unsupported allele pair for Color locus ${locus}.`);
  }
  return rule;
}

/** Validate the biology of every structurally valid v1 locus, failing closed on missing definitions. */
export function assertDefinedColorAlleles(value: unknown): asserts value is ColorGenotypeV1 {
  assertColorGenotype(value);
  for (const entry of value.loci) {
    validatePair(value.version, entry.locus, entry.alleles);
  }
}

/** Resolves one defined locus without changing or discarding either inherited allele. */
export function resolveColorLocusV1(version: string, locus: DefinedColorLocusV1, alleles: readonly [string, string]): ColorLocusStateV1 {
  const rule = validatePair(version, locus, alleles);
  if ("alleleValues" in rule) {
    const values: Readonly<Record<string, number>> = rule.alleleValues;
    const score = values[alleles[0]] + values[alleles[1]];
    return { score, level: rule.levels[score] };
  }
  if ("dominance" in rule) return rule.dominance.find((allele) => alleles.includes(allele))!;
  if ("unorderedPairs" in rule) {
    const order: readonly string[] = rule.unorderedPairs;
    const [first, second] = [...alleles].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return `${first}/${second}` as ColorLocusStateV1;
  }
  if ("states" in rule) return rule.states[Number(alleles[0] === rule.alleles[0]) + Number(alleles[1] === rule.alleles[0])];
  return alleles.includes(rule.dominant) ? rule.dominantState : rule.recessiveState;
}
