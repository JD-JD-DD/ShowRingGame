import assert from "node:assert/strict";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, serializeColorGenotype, type ColorGenotypeV1, type ColorLocusV1 } from "../engines/colorGenotype.engine";
import { resolveBaseCoatPattern, resolveBaseColorPhenotype, resolveColorPhenotypeWithIntensity, resolveColorPhenotypeWithMerle, resolveColorPhenotypeWithWhiteSpotting, resolveColorPhenotypeWithTickingRoaning, resolveEumelaninPigment, type WhiteSpottingExpressionContext, type WhiteSpottingState } from "../engines/colorExpression.engine";

const pairs: Record<ColorLocusV1, readonly [string, string]> = {
  A: ["DY", "a"], B: ["B", "b"], D: ["D", "d"], E: ["E", "e"], K: ["KB", "ky"],
  M: ["M", "m"], S: ["S", "sp"], I: ["IH", "IL"], "T/R": ["T", "t"], H: ["H", "h"],
};
const genotype: ColorGenotypeV1 = { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: pairs[locus] })) };
function replace(input: ColorGenotypeV1, locus: ColorLocusV1, alleles: readonly [string, string]): ColorGenotypeV1 {
  return { ...input, loci: input.loci.map((entry) => entry.locus === locus ? { ...entry, alleles } : entry) };
}
const bPairs = [["B", "B"], ["B", "b"], ["b", "B"], ["b", "b"]] as const;
const dPairs = [["D", "D"], ["D", "d"], ["d", "D"], ["d", "d"]] as const;
const seen = new Set<string>();
for (const b of bPairs) for (const d of dPairs) {
  const current = replace(replace(genotype, "B", b), "D", d);
  const before = serializeColorGenotype(current);
  const expected = b[0] === "b" && b[1] === "b"
    ? d[0] === "d" && d[1] === "d" ? "DILUTED_BROWN" : "BROWN"
    : d[0] === "d" && d[1] === "d" ? "DILUTED_BLACK" : "BLACK";
  const result = resolveEumelaninPigment(current);
  assert.equal(result, expected);
  assert.equal(resolveEumelaninPigment(replace(replace(current, "B", [b[1], b[0]]), "D", [d[1], d[0]])), result);
  assert.equal(resolveEumelaninPigment(replace(current, "E", ["e", "e"])), result);
  assert.equal(serializeColorGenotype(current), before);
  seen.add(result);
}
assert.deepEqual([...seen].sort(), ["BLACK", "BROWN", "DILUTED_BLACK", "DILUTED_BROWN"].sort());
const others: Partial<Record<ColorLocusV1, readonly [string, string]>> = {
  A: ["a", "a"], E: ["e", "e"], K: ["ky", "ky"], M: ["m", "m"], H: ["h", "h"],
  S: ["sw", "sw"], I: ["IL", "IL"], "T/R": ["TR", "TR"],
};
for (const [locus, alleles] of Object.entries(others) as Array<[ColorLocusV1, readonly [string, string]]>) {
  assert.equal(resolveEumelaninPigment(replace(genotype, locus, alleles)), resolveEumelaninPigment(genotype));
}
assert.throws(() => resolveEumelaninPigment(replace(genotype, "B", ["B", "X"])), /Unsupported allele/);
assert.throws(() => resolveEumelaninPigment(replace(genotype, "E", ["e", "X"])), /Unsupported allele/);
assert.throws(() => resolveEumelaninPigment({ ...genotype, loci: genotype.loci.filter((entry) => entry.locus !== "D") }), /Missing Color locus/);
assert.throws(() => resolveEumelaninPigment({ ...genotype, version: "future" } as unknown as ColorGenotypeV1), /Unsupported/);

const eStates = ["Em", "E", "e"] as const;
const kStates = ["KB", "kbr", "ky"] as const;
const aPatterns = { DY: "DOMINANT_YELLOW", SY: "SHADED_YELLOW", AG: "AGOUTI", BS: "BLACK_SADDLE", BB: "BLACK_BACK", a: "SOLID_EUMELANIN" } as const;
let matrixCount = 0;
for (const e of eStates) for (const k of kStates) for (const [a, mapped] of Object.entries(aPatterns)) {
  const current = replace(replace(replace(genotype, "E", [e, e]), "K", [k, k]), "A", [a, a]);
  const before = serializeColorGenotype(current);
  const pattern = e === "e" ? "RECESSIVE_RED" : k === "KB" ? "SOLID_EUMELANIN" : mapped;
  const hasPhaeomelanin = pattern !== "RECESSIVE_RED" && pattern !== "SOLID_EUMELANIN";
  assert.deepEqual(resolveBaseCoatPattern(current), { pattern, maskApplicable: hasPhaeomelanin && e === "Em", brindleApplicable: hasPhaeomelanin && k === "kbr" });
  assert.equal(serializeColorGenotype(current), before);
  matrixCount++;
}
assert.equal(matrixCount, 54);
const heterozygous = replace(replace(replace(genotype, "E", ["Em", "e"]), "K", ["kbr", "ky"]), "A", ["AG", "a"]);
assert.deepEqual(resolveBaseCoatPattern(heterozygous), { pattern: "AGOUTI", maskApplicable: true, brindleApplicable: true });
const reversed = replace(replace(replace(heterozygous, "E", ["e", "Em"]), "K", ["ky", "kbr"]), "A", ["a", "AG"]);
assert.deepEqual(resolveBaseCoatPattern(reversed), resolveBaseCoatPattern(heterozygous));
const unaffected: Partial<Record<ColorLocusV1, readonly [string, string]>> = {
  B: ["b", "b"], D: ["d", "d"], M: ["m", "m"], H: ["h", "h"], S: ["sw", "sw"], I: ["IL", "IL"], "T/R": ["TR", "TR"],
};
for (const [locus, alleles] of Object.entries(unaffected) as Array<[ColorLocusV1, readonly [string, string]]>) {
  assert.deepEqual(resolveBaseCoatPattern(replace(heterozygous, locus, alleles)), resolveBaseCoatPattern(heterozygous));
}
assert.deepEqual(resolveBaseCoatPattern(replace(replace(heterozygous, "K", ["KB", "ky"]), "A", ["DY", "DY"])), resolveBaseCoatPattern(replace(replace(heterozygous, "K", ["ky", "ky"]), "A", ["a", "a"])));
assert.throws(() => resolveBaseCoatPattern(replace(heterozygous, "A", ["invalid", "a"])), /Unsupported allele/);
assert.throws(() => resolveBaseCoatPattern(replace(heterozygous, "D", ["invalid", "d"])), /Unsupported allele/);
assert.throws(() => resolveBaseCoatPattern({ ...heterozygous, loci: heterozygous.loci.filter((entry) => entry.locus !== "E") }), /Missing Color locus/);

const pigmentCases = [
  { b: ["B", "b"], d: ["D", "d"], pigment: "BLACK" },
  { b: ["b", "b"], d: ["D", "d"], pigment: "BROWN" },
  { b: ["B", "b"], d: ["d", "d"], pigment: "DILUTED_BLACK" },
  { b: ["b", "b"], d: ["d", "d"], pigment: "DILUTED_BROWN" },
] as const;
const patternCases = [
  { e: ["e", "e"], k: ["ky", "ky"], a: ["a", "a"], pattern: "RECESSIVE_RED" },
  { e: ["E", "E"], k: ["KB", "ky"], a: ["DY", "DY"], pattern: "SOLID_EUMELANIN" },
  ...Object.entries(aPatterns).filter(([a]) => a !== "a").map(([a, pattern]) => ({ e: ["Em", "e"] as const, k: ["kbr", "ky"] as const, a: [a, a] as const, pattern })),
] as const;
assert.equal(patternCases.length, 7);
for (const pigment of pigmentCases) for (const pattern of patternCases) {
  let current = replace(replace(genotype, "B", pigment.b), "D", pigment.d);
  current = replace(replace(replace(current, "E", pattern.e), "K", pattern.k), "A", pattern.a);
  const before = serializeColorGenotype(current);
  const resolved = resolveBaseColorPhenotype(current);
  assert.deepEqual(resolved, { eumelaninPigment: resolveEumelaninPigment(current), ...resolveBaseCoatPattern(current) });
  assert.equal(resolved.eumelaninPigment, pigment.pigment);
  assert.equal(resolved.pattern, pattern.pattern);
  assert.deepEqual(Object.keys(resolved).sort(), ["brindleApplicable", "eumelaninPigment", "maskApplicable", "pattern"]);
  assert.deepEqual(resolveBaseColorPhenotype(current), resolved);
  assert.equal(serializeColorGenotype(current), before);
}
assert.deepEqual(resolveBaseColorPhenotype(heterozygous), { eumelaninPigment: "BLACK", pattern: "AGOUTI", maskApplicable: true, brindleApplicable: true });
assert.throws(() => resolveBaseColorPhenotype(replace(genotype, "I", ["invalid", "IL"])), /Unsupported allele/);

const intensityCases = [
  { alleles: ["IL", "IL"], value: "VERY_LOW" },
  { alleles: ["IM", "IL"], value: "LOW" },
  { alleles: ["IH", "IL"], value: "MEDIUM" },
  { alleles: ["IH", "IM"], value: "HIGH" },
  { alleles: ["IH", "IH"], value: "VERY_HIGH" },
] as const;
for (const pattern of patternCases) for (const intensity of intensityCases) {
  let current = replace(replace(replace(genotype, "E", pattern.e), "K", pattern.k), "A", pattern.a);
  current = replace(current, "I", intensity.alleles);
  const before = serializeColorGenotype(current);
  const expected = { ...resolveBaseColorPhenotype(current), phaeomelaninIntensity: pattern.pattern === "SOLID_EUMELANIN" ? null : intensity.value };
  assert.deepEqual(resolveColorPhenotypeWithIntensity(current), expected);
  assert.deepEqual(resolveColorPhenotypeWithIntensity(current), resolveColorPhenotypeWithIntensity(current));
  assert.equal(serializeColorGenotype(current), before);
}
const mediumHeterozygous = replace(heterozygous, "I", ["IH", "IL"]);
const mediumHomozygous = replace(heterozygous, "I", ["IM", "IM"]);
const beforeHeterozygous = serializeColorGenotype(mediumHeterozygous);
assert.deepEqual(resolveColorPhenotypeWithIntensity(mediumHeterozygous), resolveColorPhenotypeWithIntensity(mediumHomozygous));
assert.notEqual(beforeHeterozygous, serializeColorGenotype(mediumHomozygous));
assert.equal(serializeColorGenotype(mediumHeterozygous), beforeHeterozygous);
assert.throws(() => resolveColorPhenotypeWithIntensity(replace(genotype, "I", ["invalid", "IL"])), /Unsupported allele/);
assert.throws(() => resolveColorPhenotypeWithIntensity(replace(genotype, "B", ["invalid", "b"])), /Unsupported allele/);

const merleCases = [
  { alleles: ["m", "m"], state: "NONE", double: false },
  { alleles: ["M", "m"], state: "MERLE", double: false },
  { alleles: ["M", "M"], state: "DOUBLE_MERLE", double: true },
] as const;
const harlequinCases = [
  { alleles: ["h", "h"], potential: false },
  { alleles: ["H", "h"], potential: true },
  { alleles: ["H", "H"], potential: true },
] as const;
let modifierCases = 0;
for (const pattern of patternCases) for (const merle of merleCases) for (const harlequin of harlequinCases) {
  let current = replace(replace(replace(genotype, "E", pattern.e), "K", pattern.k), "A", pattern.a);
  current = replace(replace(current, "M", merle.alleles), "H", harlequin.alleles);
  const before = serializeColorGenotype(current);
  const expression = pattern.pattern === "RECESSIVE_RED" ? "NONE" : merle.state;
  const expected = { ...resolveColorPhenotypeWithIntensity(current), merleExpression: expression, doubleMerlePotential: merle.double, harlequinApplicable: expression !== "NONE" && harlequin.potential };
  assert.deepEqual(resolveColorPhenotypeWithMerle(current), expected);
  assert.deepEqual(resolveColorPhenotypeWithMerle(current), resolveColorPhenotypeWithMerle(current));
  assert.equal(serializeColorGenotype(current), before);
  modifierCases++;
}
assert.equal(modifierCases, 63);
const reversedModifiers = replace(replace(heterozygous, "M", ["m", "M"]), "H", ["h", "H"]);
const forwardModifiers = replace(replace(heterozygous, "M", ["M", "m"]), "H", ["H", "h"]);
assert.deepEqual(resolveColorPhenotypeWithMerle(reversedModifiers), resolveColorPhenotypeWithMerle(forwardModifiers));
assert.throws(() => resolveColorPhenotypeWithMerle(replace(genotype, "M", ["M", "invalid"])), /Unsupported allele/);
assert.throws(() => resolveColorPhenotypeWithMerle(replace(genotype, "H", ["H", "invalid"])), /Unsupported allele/);

// Fixture mappings are illustrative, not breed data or a universal hierarchy.
const spottingContext: WhiteSpottingExpressionContext = { spottingByGenotype: {
  "S/S": "NONE", "S/si": "MINIMAL", "S/sp": "PIEBALD", "S/sw": "EXTREME_WHITE",
  "si/si": "IRISH", "si/sp": "PIEBALD", "si/sw": "EXTREME_WHITE",
  "sp/sp": "PIEBALD", "sp/sw": "EXTREME_WHITE", "sw/sw": "EXTREME_WHITE",
} };
const spottingPairs = [
  ["S", "S", "NONE"], ["S", "si", "MINIMAL"], ["S", "sp", "PIEBALD"], ["S", "sw", "EXTREME_WHITE"],
  ["si", "si", "IRISH"], ["si", "sp", "PIEBALD"], ["si", "sw", "EXTREME_WHITE"],
  ["sp", "sp", "PIEBALD"], ["sp", "sw", "EXTREME_WHITE"], ["sw", "sw", "EXTREME_WHITE"],
] as const;
for (const [first, second, expected] of spottingPairs) {
  const current = replace(genotype, "S", [first, second]);
  const before = serializeColorGenotype(current);
  const result = resolveColorPhenotypeWithWhiteSpotting(current, spottingContext);
  assert.deepEqual(result, { ...resolveColorPhenotypeWithMerle(current), whiteSpotting: expected });
  assert.deepEqual(resolveColorPhenotypeWithWhiteSpotting(replace(current, "S", [second, first]), spottingContext), result);
  assert.deepEqual(resolveColorPhenotypeWithWhiteSpotting(current, spottingContext), result);
  assert.equal(serializeColorGenotype(current), before);
}
const alternativeContext: WhiteSpottingExpressionContext = { spottingByGenotype: { ...spottingContext.spottingByGenotype, "S/S": "IRISH" } };
const solidSpotting = replace(genotype, "S", ["S", "S"]);
assert.equal(resolveColorPhenotypeWithWhiteSpotting(solidSpotting, spottingContext).whiteSpotting, "NONE");
assert.equal(resolveColorPhenotypeWithWhiteSpotting(solidSpotting, alternativeContext).whiteSpotting, "IRISH");
const { "sw/sw": omitted, ...incomplete } = spottingContext.spottingByGenotype;
void omitted;
assert.throws(() => resolveColorPhenotypeWithWhiteSpotting(solidSpotting, { spottingByGenotype: incomplete } as WhiteSpottingExpressionContext), /sw\/sw/);
assert.throws(() => resolveColorPhenotypeWithWhiteSpotting(solidSpotting, { spottingByGenotype: { ...spottingContext.spottingByGenotype, "sw/sw": "INVALID" } } as unknown as WhiteSpottingExpressionContext), /sw\/sw/);
assert.throws(() => resolveColorPhenotypeWithWhiteSpotting(solidSpotting, { spottingByGenotype: { ...spottingContext.spottingByGenotype, "si/S": "IRISH" } } as unknown as WhiteSpottingExpressionContext), /Unsupported/);
assert.throws(() => resolveColorPhenotypeWithWhiteSpotting(solidSpotting, null as unknown as WhiteSpottingExpressionContext), /context/);
assert.throws(() => resolveColorPhenotypeWithWhiteSpotting(replace(genotype, "S", ["S", "invalid"]), spottingContext), /Unsupported allele/);
const redDouble = replace(replace(replace(genotype, "E", ["e", "e"]), "M", ["M", "M"]), "H", ["H", "H"]);
const redSpotting = resolveColorPhenotypeWithWhiteSpotting(redDouble, spottingContext);
assert.equal(redSpotting.merleExpression, "NONE");
assert.equal(redSpotting.doubleMerlePotential, true);
assert.equal(redSpotting.harlequinApplicable, false);
assert.deepEqual(redSpotting, { ...resolveColorPhenotypeWithMerle(redDouble), whiteSpotting: "PIEBALD" });

const trCases = [
  { alleles: ["t", "t"], expression: "NONE" },
  { alleles: ["T", "t"], expression: "TICKING" },
  { alleles: ["T", "T"], expression: "TICKING" },
  { alleles: ["TR", "t"], expression: "ROANING" },
  { alleles: ["TR", "T"], expression: "ROANING" },
  { alleles: ["TR", "TR"], expression: "ROANING" },
] as const;
const whiteStates: readonly WhiteSpottingState[] = ["NONE", "MINIMAL", "IRISH", "PIEBALD", "EXTREME_WHITE"];
let tickingCases = 0;
for (const white of whiteStates) for (const tr of trCases) {
  const context: WhiteSpottingExpressionContext = { spottingByGenotype: { ...spottingContext.spottingByGenotype, "S/sp": white } };
  const current = replace(genotype, "T/R", tr.alleles);
  const before = serializeColorGenotype(current);
  const result = resolveColorPhenotypeWithTickingRoaning(current, context);
  assert.deepEqual(result, { ...resolveColorPhenotypeWithWhiteSpotting(current, context), tickingRoaning: white === "NONE" ? "NONE" : tr.expression });
  assert.deepEqual(resolveColorPhenotypeWithTickingRoaning(replace(current, "T/R", [tr.alleles[1], tr.alleles[0]]), context), result);
  assert.deepEqual(resolveColorPhenotypeWithTickingRoaning(current, context), result);
  assert.equal(serializeColorGenotype(current), before);
  tickingCases++;
}
assert.equal(tickingCases, 30);
const noWhite: WhiteSpottingExpressionContext = { spottingByGenotype: { ...spottingContext.spottingByGenotype, "S/sp": "NONE" } };
const merleHarlequin = replace(replace(replace(genotype, "M", ["M", "M"]), "H", ["H", "H"]), "T/R", ["TR", "t"]);
const merleWithoutSpotting = resolveColorPhenotypeWithTickingRoaning(merleHarlequin, noWhite);
assert.equal(merleWithoutSpotting.merleExpression, "DOUBLE_MERLE");
assert.equal(merleWithoutSpotting.harlequinApplicable, true);
assert.equal(merleWithoutSpotting.tickingRoaning, "NONE");
const lowIntensity = replace(replace(replace(genotype, "E", ["e", "e"]), "I", ["IL", "IL"]), "T/R", ["TR", "T"]);
const lowWithoutSpotting = resolveColorPhenotypeWithTickingRoaning(lowIntensity, noWhite);
assert.equal(lowWithoutSpotting.phaeomelaninIntensity, "VERY_LOW");
assert.equal(lowWithoutSpotting.tickingRoaning, "NONE");
assert.throws(() => resolveColorPhenotypeWithTickingRoaning(replace(genotype, "T/R", ["T", "invalid"]), noWhite), /Unsupported allele/);
assert.throws(() => resolveColorPhenotypeWithTickingRoaning(genotype, { spottingByGenotype: incomplete } as WhiteSpottingExpressionContext), /sw\/sw/);
assert.throws(() => resolveColorPhenotypeWithTickingRoaning(genotype, { spottingByGenotype: { ...spottingContext.spottingByGenotype, "S/sp": "INVALID" } } as unknown as WhiteSpottingExpressionContext), /S\/sp/);
console.log("Color expression, white spotting and ticking/roaning checks passed.");
