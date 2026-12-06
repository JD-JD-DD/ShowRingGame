import assert from "node:assert/strict";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, assertColorGenotype, deserializeColorGenotype, serializeColorGenotype, type ColorGenotypeV1 } from "../engines/colorGenotype.engine";

const original: ColorGenotypeV1 = {
  version: COLOR_GENOTYPE_V1,
  loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: ["test_a", "test_b"] })),
};
const encoded = serializeColorGenotype(original);
assert.deepEqual(deserializeColorGenotype(encoded).loci, [...original.loci].sort((a, b) => a.locus < b.locus ? -1 : a.locus > b.locus ? 1 : 0));
assert.equal(serializeColorGenotype({ ...original, loci: [...original.loci].reverse() }), encoded);
assert.equal(serializeColorGenotype(deserializeColorGenotype(encoded)), encoded);
assert.notEqual(serializeColorGenotype({ ...original, loci: original.loci.map((entry, i) => i === 0 ? { ...entry, alleles: ["test_b", "test_a"] } : entry) }), encoded);

for (const invalid of [
  null, [], {}, { ...original, version: "showring-color-v2" },
  { ...original, loci: original.loci.slice(1) },
  { ...original, loci: [...original.loci, original.loci[0]] },
  { ...original, loci: [...original.loci.slice(1), { locus: "unknown", alleles: ["a", "b"] }] },
  { ...original, loci: [{ ...original.loci[0], alleles: ["a"] }, ...original.loci.slice(1)] },
  { ...original, loci: [{ ...original.loci[0], alleles: ["a", 42] }, ...original.loci.slice(1)] },
  { ...original, loci: [{ ...original.loci[0], alleles: ["", "b"] }, ...original.loci.slice(1)] },
  { ...original, loci: [{ ...original.loci[0], alleles: ["a", "b"], extra: true }, ...original.loci.slice(1)] },
]) assert.throws(() => assertColorGenotype(invalid));
assert.throws(() => deserializeColorGenotype("{"), /Malformed/);
assert.throws(() => deserializeColorGenotype(JSON.stringify({ ...original, loci: [...original.loci, original.loci[0]] })), /Duplicate/);
assert.throws(() => deserializeColorGenotype(JSON.stringify({ ...original, version: "showring-color-v2" })), /Unsupported/);

// Illustrative test-only future transition: a future version owns its definitions
// and requires an explicit new pair. This does not add a supported production version.
function transitionFixture(v1: ColorGenotypeV1, newPair: readonly [string, string]) {
  assertColorGenotype(v1);
  return { version: "test-future-version", loci: [...v1.loci.map(({ locus, alleles }) => ({ locus, alleles: [...alleles] })), { locus: "TEST_ONLY", alleles: [...newPair] }] };
}
const future = transitionFixture(deserializeColorGenotype(encoded), ["fixture_a", "fixture_b"]);
assert.deepEqual(future.loci.slice(0, -1), deserializeColorGenotype(encoded).loci);
assert.throws(() => deserializeColorGenotype(JSON.stringify(future)), /Unsupported/);
console.log("Color genotype contract checks passed.");
