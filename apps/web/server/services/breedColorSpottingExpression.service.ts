import { COLOR_GENOTYPE_V1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import { SPOTTING_GENOTYPES, WHITE_SPOTTING_STATES, type SpottingGeneticState, type WhiteSpottingState, type WhiteSpottingExpressionContext } from "../../../../packages/rules/engines/colorExpression.engine";
import { parseCsvRows, type CanonicalBreedReference } from "./breedJudgingProfile.service";
import type { ColorSource } from "./breedColorEvidence.service";

const FILE = "breed_color_spotting_expression.csv";
const headers = ["dataset_revision", "genotype_version", "phenotype_version", "breed_code2", "genetic_state", "white_spotting", "evidence_classification", "source_ids", "population_context", "expression_rationale"] as const;
const classifications = ["DOCUMENTED", "INFERRED", "ASSUMED"] as const;

export type SpottingExpressionRecord = { datasetRevision: string; genotypeVersion: string; phenotypeVersion: string; breedCode2: string; geneticState: SpottingGeneticState; whiteSpotting: WhiteSpottingState; evidenceClassification: typeof classifications[number]; sourceIds: string[]; populationContext: string; expressionRationale: string };
export type SpottingExpressionProfile = { datasetRevision: string; genotypeVersion: string; phenotypeVersion: string; breedCode2: string };

/** Validates authoring records; incomplete profiles are permitted. */
export function parseBreedColorSpottingExpressionCsv(csv: string, breeds: readonly CanonicalBreedReference[], sources: readonly ColorSource[]): SpottingExpressionRecord[] {
  const rows = parseCsvRows(csv, FILE);
  const actual = csv.split(/\r?\n/, 1)[0].split(",").map((value) => value.trim());
  for (const header of headers) if (!actual.includes(header)) throw new Error(`${FILE}: missing required header ${header}.`);
  const breedCodes = new Set(breeds.map((breed) => breed.breedCode2));
  const sourceIds = new Set(sources.map((source) => source.sourceId));
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const label = `${FILE} row ${index + 2} (breed ${row.breed_code2 || "?"}, state ${row.genetic_state || "?"}, revision ${row.dataset_revision || "?"})`;
    for (const field of ["dataset_revision", "genotype_version", "phenotype_version", "breed_code2", "genetic_state", "white_spotting", "evidence_classification", "expression_rationale"]) if (!row[field]) throw new Error(`${label}: ${field} is required.`);
    if (!breedCodes.has(row.breed_code2)) throw new Error(`${label}: unknown breed code.`);
    if (row.genotype_version !== COLOR_GENOTYPE_V1) throw new Error(`${label}: unsupported genotype version ${row.genotype_version}.`);
    if (row.phenotype_version !== COLOR_PHENOTYPE_V1) throw new Error(`${label}: unsupported phenotype version ${row.phenotype_version}.`);
    if (!SPOTTING_GENOTYPES.includes(row.genetic_state as SpottingGeneticState)) throw new Error(`${label}: unsupported or noncanonical S genetic state.`);
    if (!WHITE_SPOTTING_STATES.includes(row.white_spotting as WhiteSpottingState)) throw new Error(`${label}: unsupported white spotting state ${row.white_spotting}.`);
    if (!classifications.includes(row.evidence_classification as typeof classifications[number])) throw new Error(`${label}: unsupported evidence classification ${row.evidence_classification}.`);
    const key = JSON.stringify([row.dataset_revision, row.genotype_version, row.phenotype_version, row.breed_code2, row.genetic_state]);
    if (seen.has(key)) throw new Error(`${label}: duplicate state assignment.`);
    seen.add(key);
    const ids = row.source_ids ? row.source_ids.split("|").map((id) => id.trim()) : [];
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) throw new Error(`${label}: invalid source_ids.`);
    if (row.evidence_classification !== "ASSUMED" && ids.length === 0) throw new Error(`${label}: source_ids are required for ${row.evidence_classification}.`);
    for (const id of ids) if (!sourceIds.has(id)) throw new Error(`${label}: unknown source_id ${id}.`);
    return { datasetRevision: row.dataset_revision, genotypeVersion: row.genotype_version, phenotypeVersion: row.phenotype_version, breedCode2: row.breed_code2, geneticState: row.genetic_state as SpottingGeneticState, whiteSpotting: row.white_spotting as WhiteSpottingState, evidenceClassification: row.evidence_classification as typeof classifications[number], sourceIds: ids, populationContext: row.population_context, expressionRationale: row.expression_rationale };
  });
}

/** Assemble one complete, previously validated profile without defaults. */
export function assembleSpottingExpressionContext(records: readonly SpottingExpressionRecord[], profile: SpottingExpressionProfile): WhiteSpottingExpressionContext {
  const label = `${FILE} profile (breed ${profile.breedCode2}, revision ${profile.datasetRevision}, genotype ${profile.genotypeVersion}, phenotype ${profile.phenotypeVersion})`;
  if (profile.genotypeVersion !== COLOR_GENOTYPE_V1 || profile.phenotypeVersion !== COLOR_PHENOTYPE_V1) throw new Error(`${label}: unsupported version.`);
  const selected = records.filter((row) => row.breedCode2 === profile.breedCode2 && row.genotypeVersion === profile.genotypeVersion && row.phenotypeVersion === profile.phenotypeVersion && row.datasetRevision === profile.datasetRevision);
  const mappings = {} as Record<SpottingGeneticState, WhiteSpottingState>;
  for (const state of SPOTTING_GENOTYPES) {
    const matches = selected.filter((row) => row.geneticState === state);
    if (matches.length !== 1 || !WHITE_SPOTTING_STATES.includes(matches[0]?.whiteSpotting)) throw new Error(`${label} state ${state}: missing, duplicate, or invalid mapping.`);
    mappings[state] = matches[0].whiteSpotting;
  }
  return { spottingByGenotype: mappings };
}
