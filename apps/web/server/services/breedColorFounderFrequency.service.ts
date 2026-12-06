import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI } from "../../../../packages/rules/engines/colorGenotype.engine";
import { getColorAlleles } from "../../../../packages/rules/engines/colorAlleles.engine";
import { parseCsvRows, type CanonicalBreedReference } from "./breedJudgingProfile.service";
import type { ColorAlleleEvidence } from "./breedColorEvidence.service";

const FILE = "breed_color_founder_frequencies.csv";
const headers = ["dataset_revision", "genotype_version", "breed_code2", "locus", "allele", "frequency", "classification", "evidence_ids", "population_context", "calibration_rationale"] as const;
const classifications = ["MEASURED", "INFERRED", "ESTIMATED", "ASSUMED"] as const;

export type FounderFrequency = { datasetRevision: string; genotypeVersion: string; breedCode2: string; locus: string; allele: string; frequencyMillionths: number; classification: typeof classifications[number]; evidenceIds: string[]; populationContext: string; calibrationRationale: string };

/** Parse and validate individual authoring records without requiring complete profiles. */
export function parseBreedColorFounderFrequenciesCsv(csv: string, breeds: readonly CanonicalBreedReference[], evidence: readonly ColorAlleleEvidence[]): FounderFrequency[] {
  const rows = parseCsvRows(csv, FILE);
  const actual = csv.split(/\r?\n/, 1)[0].split(",").map((value) => value.trim());
  for (const header of headers) if (!actual.includes(header)) throw new Error(`${FILE}: missing required header ${header}.`);
  const breedCodes = new Set(breeds.map((breed) => breed.breedCode2));
  const evidenceById = new Map(evidence.map((item) => [item.evidenceId, item]));
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const label = `${FILE} row ${index + 2} (breed ${row.breed_code2 || "?"}, locus ${row.locus || "?"}, allele ${row.allele || "?"}, revision ${row.dataset_revision || "?"})`;
    for (const field of ["dataset_revision", "genotype_version", "breed_code2", "locus", "allele", "frequency", "classification", "calibration_rationale"]) if (!row[field]) throw new Error(`${label}: ${field} is required.`);
    if (!breedCodes.has(row.breed_code2)) throw new Error(`${label}: unknown breed code.`);
    if (row.genotype_version !== COLOR_GENOTYPE_V1) throw new Error(`${label}: unsupported genotype version ${row.genotype_version}.`);
    let alleles: readonly string[];
    try { alleles = getColorAlleles(row.genotype_version, row.locus); } catch { throw new Error(`${label}: unsupported locus.`); }
    if (!alleles.includes(row.allele)) throw new Error(`${label}: unsupported allele.`);
    const key = JSON.stringify([row.dataset_revision, row.genotype_version, row.breed_code2, row.locus, row.allele]);
    if (seen.has(key)) throw new Error(`${label}: duplicate allele assignment.`);
    seen.add(key);
    if (!/^(?:0(?:\.\d{1,6})?|1(?:\.0{1,6})?)$/.test(row.frequency)) throw new Error(`${label}: frequency must be a decimal from 0 through 1 with at most six decimal places.`);
    const [whole, fraction = ""] = row.frequency.split(".");
    const frequencyMillionths = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
    if (!classifications.includes(row.classification as typeof classifications[number])) throw new Error(`${label}: unsupported classification ${row.classification}.`);
    const evidenceIds = row.evidence_ids ? row.evidence_ids.split("|").map((id) => id.trim()) : [];
    if (evidenceIds.some((id) => !id) || new Set(evidenceIds).size !== evidenceIds.length) throw new Error(`${label}: invalid evidence_ids.`);
    if (row.classification !== "ASSUMED" && evidenceIds.length === 0) throw new Error(`${label}: evidence_ids are required for ${row.classification}.`);
    for (const id of evidenceIds) {
      const item = evidenceById.get(id);
      if (!item) throw new Error(`${label}: unknown evidence_id ${id}.`);
      if (item.breedCode2 !== row.breed_code2 || item.locus !== row.locus || item.genotypeVersion !== row.genotype_version) throw new Error(`${label}: incompatible evidence_id ${id}.`);
    }
    return { datasetRevision: row.dataset_revision, genotypeVersion: row.genotype_version, breedCode2: row.breed_code2, locus: row.locus, allele: row.allele, frequencyMillionths, classification: row.classification as typeof classifications[number], evidenceIds, populationContext: row.population_context, calibrationRationale: row.calibration_rationale };
  });
}

/** Check one explicitly selected revision for readiness, including absent profiles. */
export function validateFounderFrequencyProfile(records: readonly FounderFrequency[], profile: { breedCode2: string; genotypeVersion: string; datasetRevision: string }): void {
  const label = `${FILE} profile (breed ${profile.breedCode2}, revision ${profile.datasetRevision}, version ${profile.genotypeVersion})`;
  if (profile.genotypeVersion !== COLOR_GENOTYPE_V1) throw new Error(`${label}: unsupported genotype version.`);
  const selected = records.filter((row) => row.breedCode2 === profile.breedCode2 && row.genotypeVersion === profile.genotypeVersion && row.datasetRevision === profile.datasetRevision);
  for (const locus of COLOR_GENOTYPE_V1_LOCI) {
    const entries = selected.filter((row) => row.locus === locus);
    for (const allele of getColorAlleles(profile.genotypeVersion, locus)) {
      if (!entries.some((row) => row.allele === allele)) throw new Error(`${label} locus ${locus}, allele ${allele}: missing frequency record.`);
    }
    if (entries.reduce((sum, row) => sum + row.frequencyMillionths, 0) !== 1_000_000) throw new Error(`${label} locus ${locus}: frequencies must total exactly 1.`);
  }
}
