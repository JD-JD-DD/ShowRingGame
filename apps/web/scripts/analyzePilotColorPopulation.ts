/** Offline synthetic analysis only: no database, production sampling, or lifecycle mutation. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, type ColorGenotypeV1, type ColorLocusV1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { assertDefinedColorAlleles, getColorAlleles } from "../../../packages/rules/engines/colorAlleles.engine";
import { inheritColorGenotype } from "../../../packages/rules/engines/colorInheritance.engine";
import { resolveColorPhenotypeWithTickingRoaning } from "../../../packages/rules/engines/colorExpression.engine";
import { COLOR_PHENOTYPE_V1, normalizeColorPhenotype } from "../../../packages/rules/engines/colorNormalization.engine";
import { identifyColor } from "../../../packages/rules/engines/colorIdentification.engine";
import { describeColor } from "../../../packages/rules/engines/colorTerminology.engine";
import { assembleBreedColorProfiles, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";

const release = process.argv.slice(2).includes("--release");
assert(process.argv.slice(2).every((arg) => arg === "--release"), "Usage: analyzePilotColorPopulation.ts [--release]");
const SEED = release ? "showring-release-10E-v1" : "showring-pilot-9F3-v1";
const CANDIDATES = 10_000;
const CHILDREN = 1_000;
const PILOT_BREEDS = ["LR", "GR", "WV", "DP", "GW", "AS", "BC", "GD", "DL", "PS", "QK"];
const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
const revision = release ? "release-1b-initial-v1" : "pilot-11-v1";
const manifest = release ? JSON.parse(readFileSync(resolve(process.cwd(), "../../docs/RESEARCH/canine-genetics/dreger-2019/derived/initial_release_readiness.json"), "utf8")) as { revision: string; genotypeVersion: string; phenotypeVersion: string; breedCodes: string[]; canonicalCsvSha256: Record<string, string> } : null;
if (manifest) {
  assert.equal(manifest.revision, revision); assert.equal(manifest.genotypeVersion, COLOR_GENOTYPE_V1); assert.equal(manifest.phenotypeVersion, COLOR_PHENOTYPE_V1);
  assert.equal(manifest.breedCodes.length, 187); assert.equal(new Set(manifest.breedCodes).size, 187);
  for (const name of ["breed_color_sources.csv", "breed_color_allele_evidence.csv", "breed_color_founder_frequencies.csv", "breed_color_spotting_expression.csv", "breed_color_terminology.csv"]) assert.equal(createHash("sha256").update(read(name)).digest("hex"), manifest.canonicalCsvSha256[name], `Stale readiness manifest: ${name}`);
}
const BREEDS = manifest?.breedCodes ?? PILOT_BREEDS;
const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
const profiles = assembleBreedColorProfiles(data, { datasetRevision: revision, genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1 }, BREEDS);
assert.equal(profiles.length, BREEDS.length);

// Addressed deterministic test randomness: every decision has a distinct stable address.
function random01(address: string): number {
  let h = 2166136261;
  const input = `${SEED}|${address}`;
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
type Counts = Record<string, number>;
const increment = (counts: Counts, key: string) => { counts[key] = (counts[key] ?? 0) + 1; };
const locusPair = (g: ColorGenotypeV1, locus: ColorLocusV1) => g.loci.find((entry) => entry.locus === locus)!.alleles;
const hh = (g: ColorGenotypeV1) => locusPair(g, "H").every((a) => a === "H");
const ordered = (counts: Counts) => Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b, "en")));
const rounded = (n: number) => Number(n.toFixed(5));

const output: Record<string, unknown> = {};
for (const profile of profiles) {
  const breed = profile.breed.breedCode2;
  const founders: ColorGenotypeV1[] = [];
  const alleleCounts: Record<string, Counts> = {}, genotypeCounts: Record<string, Counts> = {};
  const phenotypeCounts: Counts = {}, colors: Counts = {}, pattern: Counts = {}, pigment: Counts = {}, intensity: Counts = {}, white: Counts = {}, merle: Counts = {}, depigmentation: Counts = {}, ticking: Counts = {}, hidden: Counts = {};
  const redMaskedAlleles: Record<string, Counts> = { A: {}, K: {} };
  let named = 0, nonviable = 0, maxSigma = 0, maskApplicable = 0, brindleApplicable = 0;
  for (const locus of COLOR_GENOTYPE_V1_LOCI) { alleleCounts[locus] = {}; genotypeCounts[locus] = {}; }
  const distributions = new Map(COLOR_GENOTYPE_V1_LOCI.map((locus) => [locus, profile.founderFrequencies.filter((row) => row.locus === locus)]));
  const sample = (locus: ColorLocusV1, i: number, copy: number) => {
    const r = random01(`${breed}|founder|${i}|${locus}|${copy}`) * 1_000_000;
    let cumulative = 0;
    for (const row of distributions.get(locus)!) { cumulative += row.frequencyMillionths; if (r < cumulative) return row.allele; }
    throw new Error(`Sampling failed for ${breed} ${locus}`);
  };
  for (let i = 0; i < CANDIDATES; i++) {
    const genotype: ColorGenotypeV1 = { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: [sample(locus, i, 0), sample(locus, i, 1)] })) };
    assertDefinedColorAlleles(genotype);
    const expression = resolveColorPhenotypeWithTickingRoaning(genotype, profile.whiteSpotting);
    const normalized = normalizeColorPhenotype(expression);
    const id = identifyColor(normalized);
    const label = describeColor(normalized, profile.terminology);
    increment(phenotypeCounts, id); increment(colors, label); increment(pattern, normalized.pattern);
    increment(pigment, normalized.visibleEumelaninPigment ?? "NONE"); increment(intensity, normalized.phaeomelaninIntensity ?? "NOT_APPLICABLE");
    increment(white, normalized.whiteSpotting); increment(merle, normalized.merlePattern); increment(depigmentation, normalized.merleDepigmentation); increment(ticking, normalized.tickingRoaning);
    if (normalized.maskApplicable) maskApplicable++;
    if (normalized.brindleApplicable) brindleApplicable++;
    if (Object.hasOwn(profile.terminology.namesByColorId, id)) named++;
    if (hh(genotype)) nonviable++; else founders.push(genotype);
    for (const locus of COLOR_GENOTYPE_V1_LOCI) {
      const pair = locusPair(genotype, locus);
      pair.forEach((allele) => increment(alleleCounts[locus], allele));
      increment(genotypeCounts[locus], [...pair].sort().join("/"));
    }
    if (locusPair(genotype, "B").includes("b") && normalized.visibleEumelaninPigment === null) increment(hidden, "b_carriers_without_visible_eumelanin");
    if (locusPair(genotype, "E").includes("e") && normalized.pattern !== "RECESSIVE_RED") increment(hidden, "e_carriers_without_recessive_red");
    if (normalized.pattern === "RECESSIVE_RED") {
      increment(hidden, "dogs_with_E_masked_K_and_A");
      for (const locus of ["A", "K"] as const) locusPair(genotype, locus).forEach((allele) => increment(redMaskedAlleles[locus], allele));
    }
    if (locusPair(genotype, "M").includes("M") && normalized.merlePattern === "NONE") increment(hidden, "M_carriers_without_visible_merle");
  }
  const alleleFrequency: Record<string, unknown> = {};
  for (const locus of COLOR_GENOTYPE_V1_LOCI) {
    const entries: Record<string, unknown> = {};
    for (const row of distributions.get(locus)!) {
      const count = alleleCounts[locus][row.allele] ?? 0, expected = row.frequencyMillionths / 1_000_000, observed = count / (2 * CANDIDATES);
      const sigma = Math.sqrt(expected * (1 - expected) / (2 * CANDIDATES));
      const z = sigma ? Math.abs(observed - expected) / sigma : 0;
      if (!sigma) assert.equal(count, expected ? 2 * CANDIDATES : 0);
      maxSigma = Math.max(maxSigma, z);
      entries[row.allele] = { expected, observed: rounded(observed), copies: count, absoluteZ: rounded(z) };
    }
    alleleFrequency[locus] = entries;
  }
  let parents = founders;
  const generations: unknown[] = [];
  for (let generation = 1; generation <= 3; generation++) {
    assert(parents.length > 1);
    const viable: ColorGenotypeV1[] = []; let excluded = 0;
    for (let i = 0; i < CHILDREN; i++) {
      const sire = parents[Math.floor(random01(`${breed}|g${generation}|${i}|sire-selection`) * parents.length)];
      const dam = parents[Math.floor(random01(`${breed}|g${generation}|${i}|dam-selection`) * parents.length)];
      const child = inheritColorGenotype({ sire, dam, random01: (locus, parent) => random01(`${breed}|g${generation}|${i}|${locus}|${parent}`) });
      assertDefinedColorAlleles(child);
      if (release) {
        const normalized = normalizeColorPhenotype(resolveColorPhenotypeWithTickingRoaning(child, profile.whiteSpotting));
        identifyColor(normalized); describeColor(normalized, profile.terminology);
      }
      for (const locus of COLOR_GENOTYPE_V1_LOCI) {
        const pair = locusPair(child, locus);
        assert(locusPair(sire, locus).includes(pair[0])); assert(locusPair(dam, locus).includes(pair[1]));
        assert(getColorAlleles(COLOR_GENOTYPE_V1, locus).includes(pair[0]) && getColorAlleles(COLOR_GENOTYPE_V1, locus).includes(pair[1]));
      }
      if (hh(child)) excluded++; else viable.push(child);
    }
    generations.push({ generation, candidates: CHILDREN, nonviableHH: excluded, eligibleForIllustrativeNextCohort: viable.length });
    parents = viable;
  }
  output[breed] = { candidates: CANDIDATES, rawHH: nonviable, viableIllustrativeFounders: founders.length, maxAlleleAbsoluteZ: rounded(maxSigma), alleleFrequency, genotypeCounts: Object.fromEntries(Object.entries(genotypeCounts).map(([k, v]) => [k, ordered(v)])), uniqueColorIdentifiers: Object.keys(phenotypeCounts).length, colorIdentifiers: ordered(phenotypeCounts), expressedColors: ordered(colors), pattern: ordered(pattern), visiblePigment: ordered(pigment), intensity: ordered(intensity), maskApplicable, brindleApplicable, whiteSpotting: ordered(white), merlePattern: ordered(merle), merleDepigmentation: ordered(depigmentation), tickingRoaning: ordered(ticking), hidden: ordered(hidden), redMaskedAlleleCopies: { A: ordered(redMaskedAlleles.A), K: ordered(redMaskedAlleles.K) }, terminology: { exact: named, fallback: CANDIDATES - named }, generations };
}

// Explicit targets demonstrate hidden recessive transmission and legacy H/H inheritance.
const base: ColorGenotypeV1 = { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: [getColorAlleles(COLOR_GENOTYPE_V1, locus)[0], getColorAlleles(COLOR_GENOTYPE_V1, locus)[0]] })) };
const replace = (g: ColorGenotypeV1, locus: ColorLocusV1, alleles: readonly [string, string]): ColorGenotypeV1 => ({ version: g.version, loci: g.loci.map((entry) => entry.locus === locus ? { locus, alleles } : entry) });
const carrier = replace(replace(base, "E", ["E", "e"]), "H", ["h", "h"]);
const red = inheritColorGenotype({ sire: carrier, dam: carrier, random01: () => .75 });
assert.deepEqual(locusPair(red, "E"), ["e", "e"]);
const lr = profiles.find((p) => p.breed.breedCode2 === "LR")!;
assert.equal(resolveColorPhenotypeWithTickingRoaning(red, lr.whiteSpotting).pattern, "RECESSIVE_RED");
const brownCarrier = replace(replace(carrier, "E", ["E", "E"]), "B", ["B", "b"]);
const brown = inheritColorGenotype({ sire: brownCarrier, dam: brownCarrier, random01: () => .75 });
assert.deepEqual(locusPair(brown, "B"), ["b", "b"]);
assert.equal(resolveColorPhenotypeWithTickingRoaning(brown, lr.whiteSpotting).eumelaninPigment, "BROWN");
const legacy = replace(carrier, "H", ["H", "H"]);
const legacyChild = inheritColorGenotype({ sire: legacy, dam: carrier, random01: () => 0 });
assert.deepEqual(locusPair(legacyChild, "H"), ["H", "h"]);
console.log(JSON.stringify({ seed: SEED, revision, candidatesPerBreed: CANDIDATES, generations: 3, candidatesPerGeneration: CHILDREN, interpretation: "Raw candidates; H/H excluded only from illustrative cohorts. No double-merle viability assumption. Z scores are descriptive binomial sampling diagnostics, not automatic defect claims.", targeted: { hiddenRecessiveETransmittedAndExpressed: true, hiddenRecessiveBTransmittedAndExpressed: true, legacyHHTransmittedH: true }, breeds: output }, null, 2));
