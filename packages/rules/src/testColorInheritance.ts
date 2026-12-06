import assert from "node:assert/strict";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, serializeColorGenotype, type ColorGenotypeV1, type ColorLocusV1 } from "../engines/colorGenotype.engine";
import { inheritColorGenotype, type ColorInheritanceRandom } from "../engines/colorInheritance.engine";

const parent = (first: string, second: string): ColorGenotypeV1 => ({
  version: COLOR_GENOTYPE_V1,
  loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: [first, second] })),
});
const sire = parent("sire_first", "sire_recessive");
const dam = parent("dam_first", "dam_recessive");
const pair = (genotype: ColorGenotypeV1, locus: ColorLocusV1 = "A") => genotype.loci.find((entry) => entry.locus === locus)!.alleles;

for (const [sireRoll, damRoll, expected] of [
  [0, 0, ["sire_first", "dam_first"]],
  [0, 0.5, ["sire_first", "dam_recessive"]],
  [0.5, 0, ["sire_recessive", "dam_first"]],
  [0.5, 0.999, ["sire_recessive", "dam_recessive"]],
] as const) {
  const result = inheritColorGenotype({ sire, dam, random01: (_, role) => role === "sire" ? sireRoll : damRoll });
  for (const locus of COLOR_GENOTYPE_V1_LOCI) assert.deepEqual(pair(result, locus), expected);
}
const homozygous = inheritColorGenotype({ sire: parent("same_s", "same_s"), dam: parent("same_d", "same_d"), random01: (_, role) => role === "sire" ? 0 : 0.99 });
assert.deepEqual(pair(homozygous), ["same_s", "same_d"]);

const random01: ColorInheritanceRandom = (locus, role) => (locus.charCodeAt(0) + (role === "sire" ? 0 : 1)) % 2 === 0 ? 0.2 : 0.8;
const baseline = inheritColorGenotype({ sire, dam, random01 });
assert.equal(serializeColorGenotype(inheritColorGenotype({ sire, dam, random01 })), serializeColorGenotype(baseline));
const reordered = inheritColorGenotype({ sire: { ...sire, loci: [...sire.loci].reverse() }, dam: { ...dam, loci: [...dam.loci].reverse() }, random01 });
assert.equal(serializeColorGenotype(reordered), serializeColorGenotype(baseline));
// Other keyed calls cannot advance or shift the addressed values.
random01("A", "dam"); random01("T/R", "sire");
assert.equal(serializeColorGenotype(inheritColorGenotype({ sire, dam, random01 })), serializeColorGenotype(baseline));
const changedAddress: ColorInheritanceRandom = (locus, role) => locus === "A" && role === "sire" ? 1 - random01(locus, role) : random01(locus, role);
const changed = inheritColorGenotype({ sire, dam, random01: changedAddress });
for (const locus of COLOR_GENOTYPE_V1_LOCI.filter((item) => item !== "A")) assert.deepEqual(pair(changed, locus), pair(baseline, locus));
assert.notEqual(pair(changed)[0], pair(baseline)[0]);
assert.equal(pair(changed)[1], pair(baseline)[1]);

let calls = 0;
assert.throws(() => inheritColorGenotype({ sire: { ...sire, loci: sire.loci.slice(1) }, dam, random01: () => { calls++; return 0; } }), /Missing/);
assert.equal(calls, 0, "validate both parents before any draw");
assert.throws(() => inheritColorGenotype({ sire, dam: { ...dam, version: "future" } as unknown as ColorGenotypeV1, random01 }), /Unsupported/);
assert.throws(() => inheritColorGenotype({ sire: { ...sire, version: "future" } as unknown as ColorGenotypeV1, dam: { ...dam, version: "future" } as unknown as ColorGenotypeV1, random01 }), /Unsupported/);
for (const value of [-0.1, 1, NaN, Infinity, -Infinity]) assert.throws(() => inheritColorGenotype({ sire, dam, random01: () => value }), /Invalid Color random value/);
assert.throws(() => inheritColorGenotype({ sire, dam, random01: undefined as unknown as ColorInheritanceRandom }), /random source/);
console.log("Color inheritance checks passed.");
