/** Offline, append-only authoring for the initial Color reference revision. No database access. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { identifyColor } from "../../../packages/rules/engines/colorIdentification.engine";
import { SPOTTING_GENOTYPES } from "../../../packages/rules/engines/colorExpression.engine";
import { parseCsvRows } from "../server/services/breedJudgingProfile.service";
import { assembleBreedColorProfiles, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";

const REVISION = "release-1b-initial-v1";
const PILOT = "pilot-11-v1";
const DATA = resolve(process.cwd(), "prisma/data");
const RESEARCH = resolve(process.cwd(), "../../docs/RESEARCH/canine-genetics/dreger-2019/derived");
const files = { sources: "breed_color_sources.csv", evidence: "breed_color_allele_evidence.csv", frequencies: "breed_color_founder_frequencies.csv", spotting: "breed_color_spotting_expression.csv", terminology: "breed_color_terminology.csv" } as const;
type Kind = keyof typeof files;
type Row = Record<string, string>;
type Profile = { breed_code2: string; breed_name: string; research_population: string; breed_specific_evidence: { source: string; phenotype_context: string }; loci: Record<string, { frequencies: Record<string, string>; classification: string; rationale: string }>; spotting_expression: { classification: string; states: Record<string, string>; rationale: string }; consequential_limitations: string[] };
const read = (path: string) => readFileSync(path, "utf8");
const inputs = Object.fromEntries(Object.entries(files).map(([key, name]) => [key, read(resolve(DATA, name))])) as Record<Kind, string>;
const breedsCsv = read(resolve(DATA, "breeds.csv"));
const rows = (csv: string, name: string) => parseCsvRows(csv, name);
const progress = rows(read(resolve(RESEARCH, "catalog_research_progress.csv")), "catalog research progress");
const target = progress.filter((r) => r.initial_release_scope === "TARGET_RESEARCH_SUPPORTED").map((r) => r.breed_code2);
assert.equal(target.length, 187); assert.equal(new Set(target).size, 187);
const targetSet = new Set(target);
const pilotRows = rows(inputs.frequencies, files.frequencies).filter((r) => r.dataset_revision === PILOT);
const pilotCodes = [...new Set(pilotRows.map((r) => r.breed_code2))];
assert.equal(pilotCodes.length, 11);
const artifacts: Profile[] = [];
for (let i = 1; i <= 4; i++) {
  const artifact = JSON.parse(read(resolve(RESEARCH, `calibration_batch_10b_${i}.json`))) as { genotype_version: string; phenotype_version: string; profiles: Profile[] };
  assert.equal(artifact.genotype_version, COLOR_GENOTYPE_V1); assert.equal(artifact.phenotype_version, COLOR_PHENOTYPE_V1);
  artifacts.push(...artifact.profiles);
}
assert.equal(artifacts.length, 176);
assert.equal(new Set([...pilotCodes, ...artifacts.map((p) => p.breed_code2)]).size, 187);
assert.deepEqual(new Set([...pilotCodes, ...artifacts.map((p) => p.breed_code2)]), targetSet);
const study = rows(read(resolve(RESEARCH, "catalog_calibration_evidence.csv")), "catalog calibration evidence");
const additions: Record<Kind, Row[]> = { sources: [], evidence: [], frequencies: [], spotting: [], terminology: [] };
for (const kind of ["frequencies", "spotting", "terminology"] as const) {
  for (const r of rows(inputs[kind], files[kind]).filter((r) => r.dataset_revision === PILOT)) additions[kind].push({ ...r, dataset_revision: REVISION });
}
for (const p of artifacts) {
  const code = p.breed_code2;
  const sourceId = `breed-phenotype-${code.toLowerCase()}`;
  const source = p.breed_specific_evidence.source;
  assert(source.startsWith("https://"));
  additions.sources.push({ source_id: sourceId, title: `Breed phenotype reference: ${p.breed_name}`, author_or_organization: source.includes("fci.be") ? "Federation Cynologique Internationale" : "American Kennel Club", publication_date: "", reference: source, notes: "Breed appearance evidence; not an allele frequency, availability exclusion, or compliance authority." });
  for (const locus of COLOR_GENOTYPE_V1_LOCI) {
    const item = p.loci[locus]; assert(item);
    const anchor = Object.keys(item.frequencies)[0]; assert(anchor);
    const key = locus.toLowerCase().replace("/", "-");
    const phenotypeId = `phenotype-evidence-${code.toLowerCase()}-${key}`;
    additions.evidence.push({ evidence_id: phenotypeId, dataset_revision: "breed-phenotype-research-v1", genotype_version: COLOR_GENOTYPE_V1, breed_code2: code, locus, allele: anchor, classification: "UNKNOWN", source_id: sourceId, population_context: p.research_population, notes: `Breed-level appearance context: ${p.breed_specific_evidence.phenotype_context}. Locus-level research context only; the required allele field is an anchor and does not assert this specific allele is observed. ${p.consequential_limitations.join(" ")}`.trim() });
    const observations = study.filter((r) => r.breed_code2 === code && r.canonical_locus === locus && r.evidence_status === "PUBLISHED_OBSERVATION" && r.identity_classification !== "AMBIGUOUS");
    const evidenceIds = [phenotypeId];
    if (observations.length) {
      const studyId = `dreger-evidence-${code.toLowerCase()}-${key}`;
      const observationsText = observations.map((r) => `${r.research_population}: ${r.research_marker}/${r.research_allele}=${r.published_frequency}, n=${r.published_sample_size}, role=${r.population_role}, mapping=${r.mapping_classification}, candidates=${r.canonical_allele_correspondence || "unresolved"}, ${r.source_reference}`).join("; ");
      additions.evidence.push({ evidence_id: studyId, dataset_revision: "dreger-s2-2019-v1", genotype_version: COLOR_GENOTYPE_V1, breed_code2: code, locus, allele: anchor, classification: "UNKNOWN", source_id: "dreger-s2", population_context: p.research_population, notes: `Source observations, not a claimed equivalence for the required anchor allele: ${observationsText}. Combined and subgroup samples are separate and must not be added. ${p.consequential_limitations.join(" ")}`.trim() });
      evidenceIds.push(studyId);
    }
    for (const [allele, frequency] of Object.entries(item.frequencies)) additions.frequencies.push({ dataset_revision: REVISION, genotype_version: COLOR_GENOTYPE_V1, breed_code2: code, locus, allele, frequency, classification: item.classification, evidence_ids: evidenceIds.join("|"), population_context: p.research_population, calibration_rationale: item.rationale });
  }
  for (const state of SPOTTING_GENOTYPES) additions.spotting.push({ dataset_revision: REVISION, genotype_version: COLOR_GENOTYPE_V1, phenotype_version: COLOR_PHENOTYPE_V1, breed_code2: code, genetic_state: state, white_spotting: p.spotting_expression.states[state], evidence_classification: p.spotting_expression.classification, source_ids: sourceId, population_context: p.research_population, expression_rationale: p.spotting_expression.rationale });
}

// Deliberately narrow exact phenotype names: no white, modifiers, or hidden-data assumptions.
// Missing combinations and breeds retain the established generic fallback.
const descriptive: Array<[string, "BLACK" | "BROWN" | "DILUTED_BROWN", string]> = [
  ["CR", "BLACK", "Black"], ["CR", "BROWN", "Liver"], ["FR", "BLACK", "Black"], ["FR", "BROWN", "Liver"],
  ["YK", "BROWN", "Liver"], ["UW", "BROWN", "Liver"], ["AW", "BROWN", "Liver"], ["AY", "BLACK", "Black"],
  ["SK", "BLACK", "Black"], ["QR", "BLACK", "Black"], ["NF", "BLACK", "Black"], ["NF", "BROWN", "Brown"],
  ["GP", "BLACK", "Black"], ["GP", "BROWN", "Liver"], ["WM", "DILUTED_BROWN", "Silver-gray"],
];
for (const [breed, pigment, label] of descriptive) {
  assert(artifacts.some((p) => p.breed_code2 === breed));
  const colorId = identifyColor({ version: COLOR_PHENOTYPE_V1, visibleEumelaninPigment: pigment, pattern: "SOLID_EUMELANIN", phaeomelaninIntensity: null, maskApplicable: false, brindleApplicable: false, merlePattern: "NONE", merleDepigmentation: "NONE", whiteSpotting: "NONE", tickingRoaning: "NONE" });
  additions.terminology.push({ dataset_revision: REVISION, phenotype_version: COLOR_PHENOTYPE_V1, breed_code2: breed, color_id: colorId, display_name: label, classification: "DESCRIPTIVE", source_ids: `breed-phenotype-${breed.toLowerCase()}`, naming_rationale: "Narrow descriptive breed name for this unmodified solid pigment only; other patterns and modifiers retain the generic fallback." });
}
const keys: Record<Kind, string[]> = { sources: ["source_id"], evidence: ["evidence_id"], frequencies: ["dataset_revision", "genotype_version", "breed_code2", "locus", "allele"], spotting: ["dataset_revision", "genotype_version", "phenotype_version", "breed_code2", "genetic_state"], terminology: ["dataset_revision", "phenotype_version", "breed_code2", "color_id"] };
const csvField = (value: string) => /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
function append(kind: Kind): string {
  const original = inputs[kind], header = original.split(/\r?\n/, 1)[0].split(",");
  const key = (r: Row) => JSON.stringify(keys[kind].map((field) => r[field]));
  const existing = new Map(rows(original, files[kind]).map((r) => [key(r), r]));
  const newRows: Row[] = [];
  for (const r of additions[kind]) {
    assert(header.every((h) => typeof r[h] === "string"), `Missing ${kind} field`);
    const old = existing.get(key(r));
    if (old) { assert(header.every((h) => old[h] === r[h]), `Conflicting existing ${kind} record ${key(r)}`); continue; }
    existing.set(key(r), r); newRows.push(r);
  }
  if (!newRows.length) return original;
  return original.replace(/\r?\n?$/, "\n") + newRows.map((r) => header.map((h) => csvField(r[h])).join(",")).join("\n") + "\n";
}
const next = Object.fromEntries((Object.keys(files) as Kind[]).map((kind) => [kind, append(kind)])) as Record<Kind, string>;
const validated = validateBreedColorAuthoring({ breeds: breedsCsv, ...next });
const selection = { datasetRevision: REVISION, genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1 };
assert.equal(assembleBreedColorProfiles(validated, selection, target).length, 187);
const releaseFreq = validated.frequencies.filter((r) => r.datasetRevision === REVISION);
const releaseSpot = validated.spotting.filter((r) => r.datasetRevision === REVISION);
assert.equal(releaseFreq.length, 5610); assert.equal(releaseSpot.length, 1870);
assert.deepEqual(new Set(releaseFreq.map((r) => r.breedCode2)), targetSet);
assert.deepEqual(new Set(releaseSpot.map((r) => r.breedCode2)), targetSet);
const hashes = Object.fromEntries((Object.keys(files) as Kind[]).map((kind) => [files[kind], createHash("sha256").update(next[kind]).digest("hex")]));
const manifest = JSON.stringify({ revision: REVISION, genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, breedCodes: target, canonicalCsvSha256: hashes, validation: "Existing authoring and per-breed readiness authorities passed in memory; production activation is not performed." }, null, 2) + "\n";
const manifestPath = resolve(RESEARCH, "initial_release_readiness.json");
if (process.argv.slice(2).some((arg) => arg !== "--check")) throw new Error("Usage: authorInitialBreedColor.ts [--check]");
if (process.argv.includes("--check")) {
  for (const kind of Object.keys(files) as Kind[]) assert.equal(inputs[kind], next[kind], `${files[kind]} requires authoring`);
  assert.equal(read(manifestPath), manifest, "Readiness manifest differs");
} else {
  for (const kind of Object.keys(files) as Kind[]) if (inputs[kind] !== next[kind]) writeFileSync(resolve(DATA, files[kind]), next[kind], "utf8");
  writeFileSync(manifestPath, manifest, "utf8");
}
console.log(`${REVISION}: validated ${target.length} profiles, ${releaseFreq.length} frequencies, ${releaseSpot.length} spotting mappings; ${validated.terminology.filter((r) => r.datasetRevision === REVISION).length} names.`);
