import assert from "node:assert/strict";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, assertColorGenotype, deserializeColorGenotype, serializeColorGenotype, type ColorGenotypeV1 } from "../engines/colorGenotype.engine";
import { COLOR_ALLELES_V1, assertDefinedColorAlleles, resolveColorLocusV1 } from "../engines/colorAlleles.engine";
import { inheritColorGenotype } from "../engines/colorInheritance.engine";

assert.equal(COLOR_ALLELES_V1.B.gene, "TYRP1");
assert.equal(COLOR_ALLELES_V1.D.gene, "MLPH");
assert.equal(COLOR_ALLELES_V1.E.gene, "MC1R");
assert.equal(COLOR_ALLELES_V1.K.gene, "CBD103");
assert.equal(COLOR_ALLELES_V1.A.gene, "ASIP");
assert.equal(COLOR_ALLELES_V1.M.gene, "PMEL");
assert.equal(COLOR_ALLELES_V1.H.gene, "PSMB7");
assert.equal(COLOR_ALLELES_V1.S.gene, "MITF-associated");
assert.equal(COLOR_ALLELES_V1["T/R"].gene, "USH2A-associated");
assert.deepEqual([...Object.keys(COLOR_ALLELES_V1)].sort(), [...COLOR_GENOTYPE_V1_LOCI].sort());
const intensityValues = { IH: 2, IM: 1, IL: 0 } as const;
const intensityLevels = ["Very low", "Low", "Medium", "High", "Very high"];
const intensityAlleles = ["IH", "IM", "IL"] as const;
const intensityScores = new Set<number>();
for (const first of intensityAlleles) for (const second of intensityAlleles) {
  const pair = [first, second] as const;
  const score = intensityValues[first] + intensityValues[second];
  assert.deepEqual(resolveColorLocusV1(COLOR_GENOTYPE_V1, "I", pair), { score, level: intensityLevels[score] });
  assert.deepEqual(resolveColorLocusV1(COLOR_GENOTYPE_V1, "I", [second, first]), { score, level: intensityLevels[score] });
  assert.deepEqual(pair, [first, second]);
  intensityScores.add(score);
}
assert.deepEqual([...intensityScores].sort(), [0, 1, 2, 3, 4]);
assert.deepEqual(resolveColorLocusV1(COLOR_GENOTYPE_V1, "I", ["IH", "IL"]), resolveColorLocusV1(COLOR_GENOTYPE_V1, "I", ["IM", "IM"]));
for (const bad of ["ih", "Ih", "im", "il", "i", "unknown"]) assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "I", ["IH", bad]), /Unsupported allele/);

const tickingAlleles = ["TR", "T", "t"] as const;
const tickingStates = new Set<string>();
for (const first of tickingAlleles) for (const second of tickingAlleles) {
  const pair = [first, second] as const;
  const state = resolveColorLocusV1(COLOR_GENOTYPE_V1, "T/R", pair);
  assert.equal(state, resolveColorLocusV1(COLOR_GENOTYPE_V1, "T/R", [second, first]));
  assert.equal(state, [first, second].sort((a, b) => tickingAlleles.indexOf(a) - tickingAlleles.indexOf(b)).join("/"));
  assert.deepEqual(pair, [first, second]);
  tickingStates.add(state);
}
assert.deepEqual([...tickingStates].sort(), ["t/t", "T/t", "T/T", "TR/t", "TR/T", "TR/TR"].sort());
for (const allele of ["tr", "Tr", "tR", "R", "unknown"]) assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "T/R", ["t", allele]), /Unsupported allele/);

const sAlleles = ["S", "si", "sp", "sw"] as const;
const sStates = new Set<string>();
for (const first of sAlleles) for (const second of sAlleles) {
  const pair = [first, second] as const;
  const state = resolveColorLocusV1(COLOR_GENOTYPE_V1, "S", pair);
  assert.equal(state, resolveColorLocusV1(COLOR_GENOTYPE_V1, "S", [second, first]));
  assert.equal(state, [first, second].sort((a, b) => sAlleles.indexOf(a) - sAlleles.indexOf(b)).join("/"));
  assert.deepEqual(pair, [first, second]);
  sStates.add(state);
}
assert.equal(sStates.size, 10);
for (const allele of ["s", "SI", "Si", "SP", "Sw", "unknown"]) assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "S", ["S", allele]), /Unsupported allele/);

for (const [locus, upper, lower, zero, one, two] of [
  ["M", "M", "m", "Non-merle", "Single merle", "Double merle"],
  ["H", "H", "h", "No harlequin modifier", "Harlequin modifier present", "Presumed embryonic-lethal genotype"],
] as const) {
  for (const [pair, state] of [
    [[lower, lower], zero], [[upper, lower], one], [[lower, upper], one], [[upper, upper], two],
  ] as const) {
    assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, pair), state);
    assert.deepEqual(pair.length, 2);
  }
  for (const invalid of ["x", `${upper}${upper}`, locus === "M" ? "H" : "M"]) assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, [upper, invalid]), /Unsupported allele/);
}

const aOrder = ["DY", "SY", "AG", "BS", "BB", "a"] as const;
const aRanking: readonly string[] = aOrder;
assert.deepEqual(COLOR_ALLELES_V1.A.dominance, aOrder);
for (const first of aOrder) for (const second of aOrder) {
  const alleles = [first, second] as const;
  assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "A", alleles), aRanking[Math.min(aRanking.indexOf(first), aRanking.indexOf(second))]);
  assert.deepEqual(alleles, [first, second]);
}
for (const allele of ["dy", "Dy", "sy", "ag", "bs", "bb", "A", "unknown"]) assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "A", ["DY", allele]), /Unsupported allele/);
assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "A", ["BB", "a"]), "BB");
assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "B", ["B", "B"]), "black eumelanin");
assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "B", ["BB", "b"]), /Unsupported allele/);

for (const [locus, order] of [["E", ["Em", "E", "e"]], ["K", ["KB", "kbr", "ky"]]] as const) {
  const ranking: readonly string[] = order;
  for (const first of order) for (const second of order) {
    const pair = [first, second] as const;
    assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, pair), ranking[Math.min(ranking.indexOf(first), ranking.indexOf(second))]);
    assert.deepEqual(pair, [first, second]);
  }
  for (const invalid of locus === "E" ? ["em", "EM", "eM", "Eg"] : ["kb", "Kb", "KBR", "KY"]) {
    assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, [order[0], invalid]), /Unsupported allele/);
  }
}

for (const [locus, dominant, recessive, dominantState, recessiveState] of [
  ["B", "B", "b", "black eumelanin", "brown eumelanin"],
  ["D", "D", "d", "dense pigment", "diluted pigment"],
] as const) {
  for (const [pair, expected] of [
    [[dominant, dominant], dominantState], [[dominant, recessive], dominantState],
    [[recessive, dominant], dominantState], [[recessive, recessive], recessiveState],
  ] as const) {
    assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, pair), expected);
    assert.deepEqual(pair.length, 2);
  }
  for (const bad of ["X", `${dominant}${dominant}`, locus === "B" ? "D" : "B"]) {
    assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, [dominant, bad]), /Unsupported allele/);
  }
}
assert.throws(() => resolveColorLocusV1("future", "B", ["B", "b"]), /version/);
assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "X" as "B", ["B", "b"]), /definition/);

const makeParent = (b: readonly [string, string], d: readonly [string, string]): ColorGenotypeV1 => ({
  version: COLOR_GENOTYPE_V1,
  loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: locus === "A" ? ["BB", "DY"] : locus === "B" ? b : locus === "D" ? d : locus === "E" ? ["Em", "e"] : locus === "K" ? ["KB", "ky"] : locus === "M" ? ["M", "m"] : locus === "H" ? ["H", "h"] : locus === "S" ? ["sp", "S"] : locus === "T/R" ? ["t", "TR"] : ["IH", "IM"] })),
});
const sire = makeParent(["B", "b"], ["D", "d"]);
const damBase = makeParent(["b", "B"], ["d", "D"]);
const dam: ColorGenotypeV1 = { ...damBase, loci: damBase.loci.map((entry) => entry.locus === "A" ? { ...entry, alleles: ["a", "AG"] } : entry.locus === "E" ? { ...entry, alleles: ["e", "Em"] } : entry.locus === "K" ? { ...entry, alleles: ["ky", "KB"] } : entry.locus === "S" ? { ...entry, alleles: ["si", "sw"] } : entry.locus === "T/R" ? { ...entry, alleles: ["TR", "T"] } : entry.locus === "I" ? { ...entry, alleles: ["IL", "IM"] } : entry) };
assertDefinedColorAlleles(sire);
assert.throws(() => assertDefinedColorAlleles({ ...sire, loci: sire.loci.map((entry) => entry.locus === "I" ? { ...entry, locus: "UNKNOWN" } : entry) }), /Unknown Color locus/);
const offspring = inheritColorGenotype({ sire, dam, random01: (_, parent) => parent === "sire" ? 0 : 0 });
assertDefinedColorAlleles(offspring);
assert.deepEqual(offspring.loci.find((entry) => entry.locus === "B")?.alleles, ["B", "b"]);
assert.deepEqual(offspring.loci.find((entry) => entry.locus === "D")?.alleles, ["D", "d"]);
const encoded = serializeColorGenotype(offspring);
const bPair = offspring.loci.find((entry) => entry.locus === "B")!.alleles;
assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "B", bPair), "black eumelanin");
assert.equal(serializeColorGenotype(offspring), encoded);
assert.deepEqual(deserializeColorGenotype(encoded).loci.find((entry) => entry.locus === "B")?.alleles, ["B", "b"]);
const invalid = makeParent(["B", "D"], ["D", "d"]);
assertColorGenotype(invalid); // Structural validation remains independent of biology.
assert.throws(() => assertDefinedColorAlleles(invalid), /locus B/);
assert.throws(() => assertDefinedColorAlleles(makeParent(["B", "b"], ["D", "B"])), /locus D/);
assert.throws(() => assertDefinedColorAlleles(makeParent(["B", "bb"], ["D", "d"])), /locus B/);
for (const locus of COLOR_GENOTYPE_V1_LOCI) {
  const bad = { ...sire, loci: sire.loci.map((entry) => entry.locus === locus ? { ...entry, alleles: ["unclassified", "unclassified"] as const } : entry) };
  assertColorGenotype(bad);
  assert.throws(() => assertDefinedColorAlleles(bad), new RegExp(`locus ${locus}`));
}
assert.deepEqual(offspring.loci.find((entry) => entry.locus === "E")?.alleles, ["Em", "e"]);
assert.deepEqual(offspring.loci.find((entry) => entry.locus === "K")?.alleles, ["KB", "ky"]);
const aPair = offspring.loci.find((entry) => entry.locus === "A")!.alleles;
assert.deepEqual(aPair, ["BB", "a"]);
assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "A", aPair), "BB");
assert.equal(serializeColorGenotype(offspring), encoded);
assert.deepEqual(deserializeColorGenotype(encoded).loci.find((entry) => entry.locus === "A")?.alleles, ["BB", "a"]);
for (const [locus, state] of [["M", "Double merle"], ["H", "Presumed embryonic-lethal genotype"]] as const) {
  const inherited = offspring.loci.find((entry) => entry.locus === locus)!.alleles;
  assert.deepEqual(inherited, [locus, locus]);
  assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, locus, inherited), state);
  assert.deepEqual(deserializeColorGenotype(serializeColorGenotype(offspring)).loci.find((entry) => entry.locus === locus)?.alleles, [locus, locus]);
}
const sPair = offspring.loci.find((entry) => entry.locus === "S")!.alleles;
assert.deepEqual(sPair, ["sp", "si"]);
assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "S", sPair), "si/sp");
assert.deepEqual(sPair, ["sp", "si"]);
assert.equal(serializeColorGenotype(offspring), encoded);
assert.deepEqual(deserializeColorGenotype(encoded).loci.find((entry) => entry.locus === "S")?.alleles, ["sp", "si"]);
const tickingPair = offspring.loci.find((entry) => entry.locus === "T/R")!.alleles;
assert.deepEqual(tickingPair, ["t", "TR"]);
assert.equal(resolveColorLocusV1(COLOR_GENOTYPE_V1, "T/R", tickingPair), "TR/t");
assert.equal(serializeColorGenotype(offspring), encoded);
assert.deepEqual(deserializeColorGenotype(encoded).loci.find((entry) => entry.locus === "T/R")?.alleles, ["t", "TR"]);
const intensityPair = offspring.loci.find((entry) => entry.locus === "I")!.alleles;
assert.deepEqual(intensityPair, ["IH", "IL"]);
assert.deepEqual(resolveColorLocusV1(COLOR_GENOTYPE_V1, "I", intensityPair), { score: 2, level: "Medium" });
assert.deepEqual(deserializeColorGenotype(encoded).loci.find((entry) => entry.locus === "I")?.alleles, ["IH", "IL"]);
const sameIntensity = { ...offspring, loci: offspring.loci.map((entry) => entry.locus === "I" ? { ...entry, alleles: ["IM", "IM"] as const } : entry) };
assertDefinedColorAlleles(sameIntensity);
assert.notEqual(serializeColorGenotype(sameIntensity), encoded);
assert.equal(serializeColorGenotype(offspring), encoded);
console.log("Color defined-locus allele checks passed.");
