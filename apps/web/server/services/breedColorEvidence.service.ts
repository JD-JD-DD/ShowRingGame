import { COLOR_GENOTYPE_V1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import { resolveColorLocusV1, type DefinedColorLocusV1 } from "../../../../packages/rules/engines/colorAlleles.engine";
import { parseCsvRows, type CanonicalBreedReference } from "./breedJudgingProfile.service";

const SOURCE_FILE = "breed_color_sources.csv";
const EVIDENCE_FILE = "breed_color_allele_evidence.csv";
const sourceHeaders = ["source_id", "title", "author_or_organization", "publication_date", "reference", "notes"] as const;
const evidenceHeaders = ["evidence_id", "dataset_revision", "genotype_version", "breed_code2", "locus", "allele", "classification", "source_id", "population_context", "notes"] as const;
const classifications = ["CONFIRMED", "INFERRED", "NOT_DETECTED", "UNKNOWN"] as const;

export type ColorSource = { sourceId: string; title: string; authorOrOrganization: string; publicationDate: string; reference: string; notes: string };
export type ColorAlleleEvidence = { evidenceId: string; datasetRevision: string; genotypeVersion: string; breedCode2: string; locus: string; allele: string; classification: typeof classifications[number]; sourceId: string; populationContext: string; notes: string };

function rows(csv: string, file: string, headers: readonly string[]): Record<string, string>[] {
  const parsed = parseCsvRows(csv, file);
  const actual = csv.split(/\r?\n/, 1)[0].split(",").map((value) => value.trim());
  for (const header of headers) if (!actual.includes(header)) throw new Error(`${file}: missing required header ${header}.`);
  return parsed;
}

function required(row: Record<string, string>, fields: readonly string[], label: string): void {
  for (const field of fields) if (!row[field]) throw new Error(`${label}: ${field} is required.`);
}

export function parseBreedColorSourcesCsv(csv: string): ColorSource[] {
  const seen = new Set<string>();
  return rows(csv, SOURCE_FILE, sourceHeaders).map((row, index) => {
    const label = `${SOURCE_FILE} row ${index + 2} (${row.source_id || "missing source_id"})`;
    required(row, ["source_id", "title", "author_or_organization", "reference"], label);
    if (seen.has(row.source_id)) throw new Error(`${label}: duplicate source_id.`);
    seen.add(row.source_id);
    return { sourceId: row.source_id, title: row.title, authorOrOrganization: row.author_or_organization, publicationDate: row.publication_date, reference: row.reference, notes: row.notes };
  });
}

export function parseBreedColorEvidenceCsv(csv: string, sources: readonly ColorSource[], breeds: readonly CanonicalBreedReference[]): ColorAlleleEvidence[] {
  const sourceIds = new Set(sources.map((source) => source.sourceId));
  const breedCodes = new Set(breeds.map((breed) => breed.breedCode2));
  const seen = new Set<string>();
  return rows(csv, EVIDENCE_FILE, evidenceHeaders).map((row, index) => {
    const label = `${EVIDENCE_FILE} row ${index + 2} (${row.evidence_id || "missing evidence_id"})`;
    required(row, ["evidence_id", "dataset_revision", "genotype_version", "breed_code2", "locus", "allele", "classification"], label);
    if (seen.has(row.evidence_id)) throw new Error(`${label}: duplicate evidence_id.`);
    seen.add(row.evidence_id);
    if (!breedCodes.has(row.breed_code2)) throw new Error(`${label}: unknown breed code ${row.breed_code2}.`);
    if (row.genotype_version !== COLOR_GENOTYPE_V1) throw new Error(`${label}: unsupported genotype version ${row.genotype_version}.`);
    try { resolveColorLocusV1(row.genotype_version, row.locus as DefinedColorLocusV1, [row.allele, row.allele]); }
    catch { throw new Error(`${label}: unsupported locus or allele ${row.locus}/${row.allele}.`); }
    if (!classifications.includes(row.classification as typeof classifications[number])) throw new Error(`${label}: unsupported classification ${row.classification}.`);
    if (row.classification !== "UNKNOWN" && !row.source_id) throw new Error(`${label}: source_id is required for ${row.classification}.`);
    if (row.source_id && !sourceIds.has(row.source_id)) throw new Error(`${label}: unknown source_id ${row.source_id}.`);
    if (row.classification !== "CONFIRMED" && !row.notes) throw new Error(`${label}: notes are required for ${row.classification}.`);
    if (row.classification === "NOT_DETECTED" && !row.population_context) throw new Error(`${label}: population_context is required for NOT_DETECTED.`);
    return { evidenceId: row.evidence_id, datasetRevision: row.dataset_revision, genotypeVersion: row.genotype_version, breedCode2: row.breed_code2, locus: row.locus, allele: row.allele, classification: row.classification as typeof classifications[number], sourceId: row.source_id, populationContext: row.population_context, notes: row.notes };
  });
}
