import assert from "node:assert/strict";
import { identifyColor } from "../engines/colorIdentification.engine";
import { COLOR_PHENOTYPE_V1, normalizeColorPhenotype, type NormalizedColorPhenotypeV1 } from "../engines/colorNormalization.engine";
import { resolveColorPhenotypeWithTickingRoaning, type WhiteSpottingExpressionContext } from "../engines/colorExpression.engine";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, type ColorGenotypeV1, type ColorLocusV1 } from "../engines/colorGenotype.engine";

const phenotype: NormalizedColorPhenotypeV1 = { version: COLOR_PHENOTYPE_V1, visibleEumelaninPigment: "BLACK", pattern: "AGOUTI", phaeomelaninIntensity: "MEDIUM", maskApplicable: false, brindleApplicable: false, merlePattern: "NONE", merleDepigmentation: "NONE", whiteSpotting: "NONE", tickingRoaning: "NONE" };
const id = identifyColor(phenotype);
assert.deepEqual(JSON.parse(id), [COLOR_PHENOTYPE_V1, "BLACK", "AGOUTI", "MEDIUM", false, false, "NONE", "NONE", "NONE", "NONE"]);
const reordered = Object.fromEntries(Object.entries(phenotype).reverse()) as NormalizedColorPhenotypeV1;
assert.equal(identifyColor(reordered), id);
assert.equal(identifyColor({ ...phenotype }), id);
const changes: Partial<NormalizedColorPhenotypeV1>[] = [
  { visibleEumelaninPigment: null }, { pattern: "RECESSIVE_RED" }, { phaeomelaninIntensity: null },
  { maskApplicable: true }, { brindleApplicable: true }, { merlePattern: "MERLE" },
  { merleDepigmentation: "EXTENSIVE_WHITE" }, { whiteSpotting: "IRISH" }, { tickingRoaning: "ROANING" },
];
const variants = changes.map((change) => identifyColor({ ...phenotype, ...change }));
assert.equal(new Set([id, ...variants]).size, 10);
const nullId = identifyColor({ ...phenotype, visibleEumelaninPigment: null, phaeomelaninIntensity: null });
assert.deepEqual(JSON.parse(nullId).slice(0, 6), [COLOR_PHENOTYPE_V1, null, "AGOUTI", null, false, false]);
assert.notEqual(nullId, identifyColor({ ...phenotype, visibleEumelaninPigment: null, phaeomelaninIntensity: null, maskApplicable: true }));
for (const [field, value] of Object.entries({ visibleEumelaninPigment: "null", pattern: "INVALID", phaeomelaninIntensity: "null", maskApplicable: "false", brindleApplicable: 0, merlePattern: "DOUBLE_MERLE", merleDepigmentation: "INVALID", whiteSpotting: "INVALID", tickingRoaning: "INVALID" })) {
  assert.throws(() => identifyColor({ ...phenotype, [field]: value } as unknown as NormalizedColorPhenotypeV1), /component/);
  const missing = { ...phenotype } as Partial<NormalizedColorPhenotypeV1>; delete missing[field as keyof NormalizedColorPhenotypeV1];
  assert.throws(() => identifyColor(missing as NormalizedColorPhenotypeV1), /component/);
}
assert.throws(() => identifyColor({ ...phenotype, version: "future" } as unknown as NormalizedColorPhenotypeV1), /version/);
assert.throws(() => identifyColor(null as unknown as NormalizedColorPhenotypeV1), /phenotype/);
const withHidden = { ...phenotype, breedCode2: "XX", genotype: "secret", doubleMerlePotential: true };
assert.equal(identifyColor(withHidden), id);
assert.ok(!identifyColor(withHidden).includes("secret"));
const before = JSON.stringify(withHidden);
assert.equal(identifyColor(withHidden), identifyColor(withHidden));
assert.equal(JSON.stringify(withHidden), before);

const pairs: Record<ColorLocusV1, readonly [string, string]> = { A: ["DY", "a"], B: ["B", "b"], D: ["D", "d"], E: ["e", "e"], K: ["KB", "ky"], M: ["m", "m"], S: ["S", "S"], I: ["IH", "IL"], "T/R": ["TR", "t"], H: ["h", "h"] };
const genotype: ColorGenotypeV1 = { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: pairs[locus] })) };
const context: WhiteSpottingExpressionContext = { spottingByGenotype: { "S/S": "NONE", "S/si": "MINIMAL", "S/sp": "PIEBALD", "S/sw": "EXTREME_WHITE", "si/si": "IRISH", "si/sp": "PIEBALD", "si/sw": "EXTREME_WHITE", "sp/sp": "PIEBALD", "sp/sw": "EXTREME_WHITE", "sw/sw": "EXTREME_WHITE" } };
const equivalent = { ...genotype, loci: genotype.loci.map((entry) => entry.locus === "B" ? { ...entry, alleles: ["b", "b"] as const } : entry.locus === "M" ? { ...entry, alleles: ["M", "m"] as const } : entry) };
const identifyGenotype = (value: ColorGenotypeV1) => identifyColor(normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(value, context)));
assert.equal(identifyGenotype(genotype), identifyGenotype(equivalent));
const yellow = { ...genotype, loci: genotype.loci.map((entry) => entry.locus === "E" ? { ...entry, alleles: ["E", "E"] as const } : entry.locus === "K" ? { ...entry, alleles: ["ky", "ky"] as const } : entry) };
const hiddenYellowMerle = { ...yellow, loci: yellow.loci.map((entry) => entry.locus === "M" ? { ...entry, alleles: ["M", "m"] as const } : entry.locus === "H" ? { ...entry, alleles: ["H", "h"] as const } : entry) };
assert.equal(identifyGenotype(yellow), identifyGenotype(hiddenYellowMerle));
const yellowDouble = { ...yellow, loci: yellow.loci.map((entry) => entry.locus === "M" ? { ...entry, alleles: ["M", "M"] as const } : entry) };
assert.notEqual(identifyGenotype(yellow), identifyGenotype(yellowDouble));
assert.equal(JSON.parse(identifyGenotype(yellowDouble))[7], "EXTENSIVE_WHITE");
console.log("Canonical Color identification checks passed.");
