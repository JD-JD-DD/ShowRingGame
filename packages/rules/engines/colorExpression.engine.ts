import { assertDefinedColorAlleles, COLOR_ALLELES_V1, resolveColorLocusV1 } from "./colorAlleles.engine";
import type { ColorGenotypeV1 } from "./colorGenotype.engine";

export type EumelaninPigment = "BLACK" | "BROWN" | "DILUTED_BLACK" | "DILUTED_BROWN";
export type BaseCoatPattern = "RECESSIVE_RED" | "SOLID_EUMELANIN" | "DOMINANT_YELLOW" | "SHADED_YELLOW" | "AGOUTI" | "BLACK_SADDLE" | "BLACK_BACK";
export type BaseCoatPatternResult = { pattern: BaseCoatPattern; maskApplicable: boolean; brindleApplicable: boolean };
export type BaseColorPhenotype = BaseCoatPatternResult & { eumelaninPigment: EumelaninPigment };
export type PhaeomelaninIntensity = "VERY_LOW" | "LOW" | "MEDIUM" | "HIGH" | "VERY_HIGH";
export type ColorPhenotypeWithIntensity = BaseColorPhenotype & { phaeomelaninIntensity: PhaeomelaninIntensity | null };
export type MerleExpression = "NONE" | "MERLE" | "DOUBLE_MERLE";
export type ColorPhenotypeWithMerle = ColorPhenotypeWithIntensity & { merleExpression: MerleExpression; doubleMerlePotential: boolean; harlequinApplicable: boolean };
export type WhiteSpottingState = "NONE" | "MINIMAL" | "IRISH" | "PIEBALD" | "EXTREME_WHITE";
export type SpottingGeneticState = "S/S" | "S/si" | "S/sp" | "S/sw" | "si/si" | "si/sp" | "si/sw" | "sp/sp" | "sp/sw" | "sw/sw";
export type WhiteSpottingExpressionContext = { spottingByGenotype: Readonly<Record<SpottingGeneticState, WhiteSpottingState>> };
export type ColorPhenotypeWithWhiteSpotting = ColorPhenotypeWithMerle & { whiteSpotting: WhiteSpottingState };
export type TickingRoaningExpression = "NONE" | "TICKING" | "ROANING";
export type ColorPhenotypeWithTickingRoaning = ColorPhenotypeWithWhiteSpotting & { tickingRoaning: TickingRoaningExpression };

/** Applies simplified T/R expression only to S-derived white spotting regions. */
export function resolveColorPhenotypeWithTickingRoaning(genotype: ColorGenotypeV1, context: WhiteSpottingExpressionContext): ColorPhenotypeWithTickingRoaning {
  const base = resolveColorPhenotypeWithWhiteSpotting(genotype, context);
  const tr = genotype.loci.find((entry) => entry.locus === "T/R")!;
  const state = resolveColorLocusV1(genotype.version, "T/R", tr.alleles);
  let potential: TickingRoaningExpression;
  switch (state) {
    case "t/t": potential = "NONE"; break;
    case "T/t": case "T/T": potential = "TICKING"; break;
    case "TR/t": case "TR/T": case "TR/TR": potential = "ROANING"; break;
    default: throw new Error("Unexpected T/R locus resolution.");
  }
  return { ...base, tickingRoaning: base.whiteSpotting === "NONE" ? "NONE" : potential };
}

export const SPOTTING_GENOTYPES: readonly SpottingGeneticState[] = ["S/S", "S/si", "S/sp", "S/sw", "si/si", "si/sp", "si/sw", "sp/sp", "sp/sw", "sw/sw"];
export const WHITE_SPOTTING_STATES: readonly WhiteSpottingState[] = ["NONE", "MINIMAL", "IRISH", "PIEBALD", "EXTREME_WHITE"];

/** Uses an explicit complete context; S spotting remains separate from M/H depigmentation. */
export function resolveColorPhenotypeWithWhiteSpotting(genotype: ColorGenotypeV1, context: WhiteSpottingExpressionContext): ColorPhenotypeWithWhiteSpotting {
  const base = resolveColorPhenotypeWithMerle(genotype);
  const mappings = context?.spottingByGenotype;
  if (!mappings || typeof mappings !== "object" || Array.isArray(mappings)) throw new Error("Invalid white spotting expression context.");
  for (const state of SPOTTING_GENOTYPES) {
    if (!Object.hasOwn(mappings, state) || !WHITE_SPOTTING_STATES.includes(mappings[state])) throw new Error(`Missing or invalid white spotting mapping for ${state}.`);
  }
  if (Object.keys(mappings).some((key) => !SPOTTING_GENOTYPES.includes(key as SpottingGeneticState))) throw new Error("Unsupported white spotting genetic state mapping.");
  const s = genotype.loci.find((entry) => entry.locus === "S")!;
  const geneticState = resolveColorLocusV1(genotype.version, "S", s.alleles);
  if (typeof geneticState !== "string" || !SPOTTING_GENOTYPES.includes(geneticState as SpottingGeneticState)) throw new Error("Unexpected S locus resolution.");
  return { ...base, whiteSpotting: mappings[geneticState as SpottingGeneticState] };
}

/** Merle affects eumelanin regions; double-merle potential remains available for later white-pattern rules. */
export function resolveColorPhenotypeWithMerle(genotype: ColorGenotypeV1): ColorPhenotypeWithMerle {
  const base = resolveColorPhenotypeWithIntensity(genotype);
  const m = genotype.loci.find((entry) => entry.locus === "M")!;
  const h = genotype.loci.find((entry) => entry.locus === "H")!;
  const merleState = resolveColorLocusV1(genotype.version, "M", m.alleles);
  const harlequinState = resolveColorLocusV1(genotype.version, "H", h.alleles);
  if (!COLOR_ALLELES_V1.M.states.some((state) => state === merleState)) throw new Error("Unexpected M locus resolution.");
  if (!COLOR_ALLELES_V1.H.states.some((state) => state === harlequinState)) throw new Error("Unexpected H locus resolution.");
  const doubleMerlePotential = merleState === COLOR_ALLELES_V1.M.states[2];
  const merleExpression: MerleExpression = base.pattern === "RECESSIVE_RED" || merleState === COLOR_ALLELES_V1.M.states[0]
    ? "NONE" : doubleMerlePotential ? "DOUBLE_MERLE" : "MERLE";
  const harlequinApplicable = merleExpression !== "NONE" && harlequinState !== COLOR_ALLELES_V1.H.states[0];
  return { ...base, merleExpression, doubleMerlePotential, harlequinApplicable };
}

/** Intensity applies to phaeomelanin regions, not eumelanin, masks, or brindle stripes. */
export function resolveColorPhenotypeWithIntensity(genotype: ColorGenotypeV1): ColorPhenotypeWithIntensity {
  const base = resolveBaseColorPhenotype(genotype);
  if (base.pattern === "SOLID_EUMELANIN") return { ...base, phaeomelaninIntensity: null };
  const intensity = genotype.loci.find((entry) => entry.locus === "I")!;
  const state = resolveColorLocusV1(genotype.version, "I", intensity.alleles);
  if (typeof state !== "object") throw new Error("Unexpected I locus resolution.");
  const labels: Record<typeof COLOR_ALLELES_V1.I.levels[number], PhaeomelaninIntensity> = {
    "Very low": "VERY_LOW", Low: "LOW", Medium: "MEDIUM", High: "HIGH", "Very high": "VERY_HIGH",
  };
  return { ...base, phaeomelaninIntensity: labels[state.level] };
}

/** Composes underlying pigment and pattern potential without exposing genotype. */
export function resolveBaseColorPhenotype(genotype: ColorGenotypeV1): BaseColorPhenotype {
  return { eumelaninPigment: resolveEumelaninPigment(genotype), ...resolveBaseCoatPattern(genotype) };
}

/** Resolves E/K/A pattern potential; it is not a final visible Color. */
export function resolveBaseCoatPattern(genotype: ColorGenotypeV1): BaseCoatPatternResult {
  assertDefinedColorAlleles(genotype);
  const e = genotype.loci.find((entry) => entry.locus === "E")!;
  const k = genotype.loci.find((entry) => entry.locus === "K")!;
  const a = genotype.loci.find((entry) => entry.locus === "A")!;
  const eState = resolveColorLocusV1(genotype.version, "E", e.alleles);
  if (eState === "e") return { pattern: "RECESSIVE_RED", maskApplicable: false, brindleApplicable: false };
  if (eState !== "E" && eState !== "Em") throw new Error("Unexpected E locus resolution.");
  const kState = resolveColorLocusV1(genotype.version, "K", k.alleles);
  if (kState === "KB") return { pattern: "SOLID_EUMELANIN", maskApplicable: false, brindleApplicable: false };
  if (kState !== "ky" && kState !== "kbr") throw new Error("Unexpected K locus resolution.");
  const aState = resolveColorLocusV1(genotype.version, "A", a.alleles);
  let pattern: BaseCoatPattern;
  switch (aState) {
    case "DY": pattern = "DOMINANT_YELLOW"; break;
    case "SY": pattern = "SHADED_YELLOW"; break;
    case "AG": pattern = "AGOUTI"; break;
    case "BS": pattern = "BLACK_SADDLE"; break;
    case "BB": pattern = "BLACK_BACK"; break;
    case "a": pattern = "SOLID_EUMELANIN"; break;
    default: throw new Error("Unexpected A locus resolution.");
  }
  const hasPhaeomelanin = pattern !== "SOLID_EUMELANIN";
  return { pattern, maskApplicable: hasPhaeomelanin && eState === "Em", brindleApplicable: hasPhaeomelanin && kState === "kbr" };
}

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
