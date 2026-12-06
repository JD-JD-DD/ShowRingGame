import assert from "node:assert/strict";
import { COLOR_PHENOTYPE_V1, normalizeColorPhenotype, normalizeMerleDepigmentation, normalizeVisibleEumelanin } from "../engines/colorNormalization.engine";
import { resolveColorPhenotypeWithTickingRoaning, type BaseCoatPattern, type ColorPhenotypeWithTickingRoaning, type EumelaninPigment, type WhiteSpottingState, type WhiteSpottingExpressionContext } from "../engines/colorExpression.engine";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, serializeColorGenotype, type ColorGenotypeV1, type ColorLocusV1 } from "../engines/colorGenotype.engine";

const pigments: readonly EumelaninPigment[] = ["BLACK", "BROWN", "DILUTED_BLACK", "DILUTED_BROWN"];
const patterns: readonly BaseCoatPattern[] = ["RECESSIVE_RED", "SOLID_EUMELANIN", "DOMINANT_YELLOW", "SHADED_YELLOW", "AGOUTI", "BLACK_SADDLE", "BLACK_BACK"];
const spotting: readonly WhiteSpottingState[] = ["NONE", "MINIMAL", "IRISH", "PIEBALD", "EXTREME_WHITE"];
const fixture: ColorPhenotypeWithTickingRoaning = {
  eumelaninPigment: "BLACK", pattern: "AGOUTI", maskApplicable: false, brindleApplicable: false,
  phaeomelaninIntensity: "MEDIUM", merleExpression: "MERLE", doubleMerlePotential: false,
  harlequinApplicable: true, whiteSpotting: "NONE", tickingRoaning: "NONE",
};
for (const eumelaninPigment of pigments) for (const pattern of patterns) for (const whiteSpotting of spotting) {
  const input = Object.freeze({ ...fixture, eumelaninPigment, pattern, whiteSpotting });
  const before = JSON.stringify(input);
  const expected = pattern === "RECESSIVE_RED" || pattern === "DOMINANT_YELLOW" ? null : eumelaninPigment;
  assert.deepEqual(normalizeVisibleEumelanin(input), { visibleEumelaninPigment: expected });
  assert.deepEqual(normalizeVisibleEumelanin(input), normalizeVisibleEumelanin(input));
  assert.equal(JSON.stringify(input), before);
}
for (const eumelaninPigment of pigments) for (const maskApplicable of [false, true]) for (const brindleApplicable of [false, true]) {
  const input = { ...fixture, pattern: "DOMINANT_YELLOW" as const, eumelaninPigment, maskApplicable, brindleApplicable, whiteSpotting: "EXTREME_WHITE" as const };
  assert.deepEqual(normalizeVisibleEumelanin(input), { visibleEumelaninPigment: maskApplicable || brindleApplicable ? eumelaninPigment : null });
  assert.deepEqual(normalizeVisibleEumelanin({ ...input, pattern: "RECESSIVE_RED" }), { visibleEumelaninPigment: null });
}
assert.throws(() => normalizeVisibleEumelanin({ ...fixture, pattern: "INVALID" } as unknown as ColorPhenotypeWithTickingRoaning), /Unsupported base coat pattern/);

const pairs: Record<ColorLocusV1, readonly [string, string]> = { A: ["DY", "a"], B: ["B", "b"], D: ["D", "d"], E: ["E", "e"], K: ["KB", "ky"], M: ["m", "m"], S: ["S", "S"], I: ["IH", "IL"], "T/R": ["TR", "t"], H: ["h", "h"] };
const genotype: ColorGenotypeV1 = { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: pairs[locus] })) };
const replace = (input: ColorGenotypeV1, locus: ColorLocusV1, alleles: readonly [string, string]): ColorGenotypeV1 => ({ ...input, loci: input.loci.map((entry) => entry.locus === locus ? { ...entry, alleles } : entry) });
const context: WhiteSpottingExpressionContext = { spottingByGenotype: { "S/S": "NONE", "S/si": "MINIMAL", "S/sp": "PIEBALD", "S/sw": "EXTREME_WHITE", "si/si": "IRISH", "si/sp": "PIEBALD", "si/sw": "EXTREME_WHITE", "sp/sp": "PIEBALD", "sp/sw": "EXTREME_WHITE", "sw/sw": "EXTREME_WHITE" } };
const patternInputs = [
  { pattern: "RECESSIVE_RED", e: ["e", "e"], k: ["ky", "ky"], a: ["a", "a"] },
  { pattern: "SOLID_EUMELANIN", e: ["E", "E"], k: ["KB", "ky"], a: ["DY", "DY"] },
  ...([["DY", "DOMINANT_YELLOW"], ["SY", "SHADED_YELLOW"], ["AG", "AGOUTI"], ["BS", "BLACK_SADDLE"], ["BB", "BLACK_BACK"]] as const).map(([a, pattern]) => ({ pattern, e: ["Em", "e"] as const, k: ["kbr", "ky"] as const, a: [a, a] as const })),
] as const;
const mCases = [{ alleles: ["m", "m"], double: false, expressed: false }, { alleles: ["M", "m"], double: false, expressed: true }, { alleles: ["M", "M"], double: true, expressed: true }] as const;
const hCases = [{ alleles: ["h", "h"], modifier: false }, { alleles: ["H", "h"], modifier: true }, { alleles: ["H", "H"], modifier: true }] as const;
let count = 0;
for (const pattern of patternInputs) for (const m of mCases) for (const h of hCases) {
  let current = replace(replace(replace(genotype, "E", pattern.e), "K", pattern.k), "A", pattern.a);
  current = replace(replace(current, "M", m.alleles), "H", h.alleles);
  const before = serializeColorGenotype(current);
  const expression = resolveColorPhenotypeWithTickingRoaning(current, context);
  const expressionBefore = JSON.stringify(expression);
  const merleVisible = m.expressed && pattern.pattern !== "RECESSIVE_RED";
  const harlequinVisible = merleVisible && h.modifier;
  const expected = { merlePattern: harlequinVisible ? "HARLEQUIN" : merleVisible ? "MERLE" : "NONE", merleDepigmentation: m.double ? "EXTENSIVE_WHITE" : harlequinVisible ? "HARLEQUIN_PATTERN" : "NONE" };
  const normalized = normalizeMerleDepigmentation(expression);
  assert.equal(expression.pattern, pattern.pattern);
  assert.deepEqual(normalized, expected);
  const complete = normalizeColorPhenotype(expression);
  assert.deepEqual(complete, {
    version: COLOR_PHENOTYPE_V1, ...normalizeVisibleEumelanin(expression),
    pattern: expression.pattern, phaeomelaninIntensity: expression.phaeomelaninIntensity,
    maskApplicable: expression.maskApplicable, brindleApplicable: expression.brindleApplicable,
    ...normalized, whiteSpotting: expression.whiteSpotting, tickingRoaning: expression.tickingRoaning,
  });
  assert.deepEqual(Object.keys(complete).sort(), ["version", "visibleEumelaninPigment", "pattern", "phaeomelaninIntensity", "maskApplicable", "brindleApplicable", "merlePattern", "merleDepigmentation", "whiteSpotting", "tickingRoaning"].sort());
  assert.deepEqual(normalizeColorPhenotype(expression), complete);
  assert.deepEqual(normalizeMerleDepigmentation(expression), normalized);
  assert.deepEqual(Object.keys(normalized).sort(), ["merleDepigmentation", "merlePattern"]);
  assert.equal(expression.whiteSpotting, "NONE");
  assert.equal(expression.tickingRoaning, "NONE");
  assert.equal(JSON.stringify(expression), expressionBefore);
  assert.equal(serializeColorGenotype(current), before);
  count++;
}
assert.equal(count, 63);
// Audit matrix: six base cases × three M × three H genotypes.
const auditedPatterns = [
  { name: "red", e: ["e", "e"], k: ["ky", "ky"], a: ["DY", "DY"] },
  { name: "yellow", e: ["E", "E"], k: ["ky", "ky"], a: ["DY", "DY"] },
  { name: "mask", e: ["Em", "Em"], k: ["ky", "ky"], a: ["DY", "DY"] },
  { name: "brindle", e: ["E", "E"], k: ["kbr", "kbr"], a: ["DY", "DY"] },
  { name: "shaded", e: ["E", "E"], k: ["ky", "ky"], a: ["SY", "SY"] },
  { name: "solid", e: ["E", "E"], k: ["KB", "KB"], a: ["DY", "DY"] },
] as const;
let changed = 0; let unchanged = 0;
for (const pattern of auditedPatterns) for (const m of mCases) for (const h of hCases) {
  let current = replace(replace(replace(genotype, "E", pattern.e), "K", pattern.k), "A", pattern.a);
  current = replace(replace(current, "M", m.alleles), "H", h.alleles);
  const expression = resolveColorPhenotypeWithTickingRoaning(current, context);
  const before = JSON.stringify(expression);
  const originalVisible = m.expressed && pattern.name !== "red";
  const originalHarlequin = originalVisible && h.modifier;
  const previous = { merlePattern: originalHarlequin ? "HARLEQUIN" : originalVisible ? "MERLE" : "NONE", merleDepigmentation: m.double ? "EXTENSIVE_WHITE" : originalHarlequin ? "HARLEQUIN_PATTERN" : "NONE" };
  const hidden = pattern.name === "yellow" && m.expressed;
  const expected = hidden ? { merlePattern: "NONE", merleDepigmentation: m.double ? "EXTENSIVE_WHITE" : "NONE" } : previous;
  const direct = normalizeMerleDepigmentation(expression);
  assert.deepEqual(direct, expected);
  const complete = normalizeColorPhenotype(expression);
  assert.deepEqual({ merlePattern: complete.merlePattern, merleDepigmentation: complete.merleDepigmentation }, expected);
  assert.equal(JSON.stringify(expression), before);
  assert.equal(complete.whiteSpotting, expression.whiteSpotting);
  assert.equal(complete.tickingRoaning, expression.tickingRoaning);
  if (hidden) { assert.notDeepEqual(direct, previous); changed++; } else { assert.deepEqual(direct, previous); unchanged++; }
}
assert.equal(changed, 6);
assert.equal(unchanged, 48);
const red = replace(genotype, "E", ["e", "e"]);
const redSingle = normalizeMerleDepigmentation(resolveColorPhenotypeWithTickingRoaning(replace(red, "M", ["M", "m"]), context));
const redNonMerle = normalizeMerleDepigmentation(resolveColorPhenotypeWithTickingRoaning(replace(red, "M", ["m", "m"]), context));
assert.deepEqual(redSingle, redNonMerle);
const normalizedRedSingle = normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(replace(red, "M", ["M", "m"]), context));
const normalizedRedNonMerle = normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(replace(red, "M", ["m", "m"]), context));
assert.deepEqual(normalizedRedSingle, normalizedRedNonMerle);
const redBrown = replace(replace(red, "B", ["b", "b"]), "D", ["d", "d"]);
assert.deepEqual(normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(redBrown, context)), normalizedRedNonMerle);
assert.equal(normalizedRedNonMerle.visibleEumelaninPigment, null);
const dominantSolid = replace(replace(genotype, "K", ["KB", "ky"]), "A", ["DY", "DY"]);
const recessiveSolid = replace(replace(genotype, "K", ["ky", "ky"]), "A", ["a", "a"]);
assert.deepEqual(normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(dominantSolid, context)), normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(recessiveSolid, context)));
const intensityBase = replace(genotype, "K", ["ky", "ky"]);
const intensityMixed = replace(intensityBase, "I", ["IH", "IL"]);
const intensityEven = replace(intensityBase, "I", ["IM", "IM"]);
assert.notEqual(serializeColorGenotype(intensityMixed), serializeColorGenotype(intensityEven));
assert.deepEqual(normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(intensityMixed, context)), normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(intensityEven, context)));
assert.equal(normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(intensityMixed, context)).phaeomelaninIntensity, "MEDIUM");
const withSpotting = replace(replace(genotype, "S", ["S", "sp"]), "M", ["M", "m"]);
const spottedExpression = resolveColorPhenotypeWithTickingRoaning(withSpotting, context);
assert.equal(spottedExpression.whiteSpotting, "PIEBALD");
assert.equal(spottedExpression.tickingRoaning, "ROANING");
assert.deepEqual(normalizeMerleDepigmentation(spottedExpression), { merlePattern: "MERLE", merleDepigmentation: "NONE" });
assert.equal(spottedExpression.whiteSpotting, "PIEBALD");
assert.equal(spottedExpression.tickingRoaning, "ROANING");
console.log("Versioned Color phenotype normalization checks passed.");
