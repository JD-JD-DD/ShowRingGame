import assert from "node:assert/strict";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, assertColorGenotype, deserializeColorGenotype, serializeColorGenotype, type ColorGenotypeV1 } from "../engines/colorGenotype.engine";
import { COLOR_ALLELES_V1, assertDefinedColorAlleles, resolveColorLocusV1 } from "../engines/colorAlleles.engine";
import { inheritColorGenotype } from "../engines/colorInheritance.engine";

assert.equal(COLOR_ALLELES_V1.B.gene, "TYRP1");
assert.equal(COLOR_ALLELES_V1.D.gene, "MLPH");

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
assert.throws(() => resolveColorLocusV1(COLOR_GENOTYPE_V1, "A" as "B", ["B", "b"]), /definition/);

const makeParent = (b: readonly [string, string], d: readonly [string, string]): ColorGenotypeV1 => ({
  version: COLOR_GENOTYPE_V1,
  loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: locus === "B" ? b : locus === "D" ? d : ["unclassified", "unclassified"] })),
});
const sire = makeParent(["B", "b"], ["D", "d"]);
const dam = makeParent(["b", "B"], ["d", "D"]);
assertDefinedColorAlleles(sire);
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
console.log("Color B and D allele checks passed.");
