import assert from "node:assert/strict";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, serializeColorGenotype, type ColorGenotypeV1, type ColorLocusV1 } from "../engines/colorGenotype.engine";
import { resolveEumelaninPigment } from "../engines/colorExpression.engine";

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
console.log("Color B/D expression checks passed.");
