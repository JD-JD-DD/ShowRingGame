import { COLOR_PHENOTYPE_V1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import { validateTerminologyContext, type ColorTerminologyContext } from "../../../../packages/rules/engines/colorTerminology.engine";
import { parseCsvRows, type CanonicalBreedReference } from "./breedJudgingProfile.service";
import type { ColorSource } from "./breedColorEvidence.service";

const FILE = "breed_color_terminology.csv";
const headers = ["dataset_revision", "phenotype_version", "breed_code2", "color_id", "display_name", "classification", "source_ids", "naming_rationale"] as const;
const classifications = ["DOCUMENTED", "DESCRIPTIVE"] as const;

export type BreedColorTerminologyRecord = { datasetRevision: string; phenotypeVersion: string; breedCode2: string; colorId: string; displayName: string; classification: typeof classifications[number]; sourceIds: string[]; namingRationale: string };
export type BreedColorTerminologyProfile = { datasetRevision: string; phenotypeVersion: string; breedCode2: string };

/** Validate exact identifiers and names using the existing terminology authority. */
export function parseBreedColorTerminologyCsv(csv: string, breeds: readonly CanonicalBreedReference[], sources: readonly ColorSource[]): BreedColorTerminologyRecord[] {
  const rows = parseCsvRows(csv, FILE);
  const actual = csv.split(/\r?\n/, 1)[0].split(",").map((value) => value.trim());
  for (const header of headers) if (!actual.includes(header)) throw new Error(`${FILE}: missing required header ${header}.`);
  const breedCodes = new Set(breeds.map((breed) => breed.breedCode2));
  const sourceIds = new Set(sources.map((source) => source.sourceId));
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const label = `${FILE} row ${index + 2} (breed ${row.breed_code2 || "?"}, revision ${row.dataset_revision || "?"}, color_id ${row.color_id || "?"})`;
    for (const field of ["dataset_revision", "phenotype_version", "breed_code2", "color_id", "display_name", "classification", "naming_rationale"]) if (!row[field]) throw new Error(`${label}: ${field} is required.`);
    if (!breedCodes.has(row.breed_code2)) throw new Error(`${label}: unknown breed code.`);
    if (row.phenotype_version !== COLOR_PHENOTYPE_V1) throw new Error(`${label}: unsupported phenotype version ${row.phenotype_version}.`);
    try { validateTerminologyContext({ namesByColorId: { [row.color_id]: row.display_name } }); }
    catch (error) { throw new Error(`${label}: ${error instanceof Error ? error.message : "invalid terminology mapping."}`); }
    if (JSON.parse(row.color_id)[0] !== row.phenotype_version) throw new Error(`${label}: identifier phenotype version does not match declared version.`);
    if (!classifications.includes(row.classification as typeof classifications[number])) throw new Error(`${label}: unsupported classification ${row.classification}.`);
    const key = JSON.stringify([row.dataset_revision, row.phenotype_version, row.breed_code2, row.color_id]);
    if (seen.has(key)) throw new Error(`${label}: duplicate Color identifier assignment.`);
    seen.add(key);
    const ids = row.source_ids ? row.source_ids.split("|").map((id) => id.trim()) : [];
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) throw new Error(`${label}: invalid source_ids.`);
    if (row.classification === "DOCUMENTED" && ids.length === 0) throw new Error(`${label}: source_ids are required for DOCUMENTED.`);
    for (const id of ids) if (!sourceIds.has(id)) throw new Error(`${label}: unknown source_id ${id}.`);
    return { datasetRevision: row.dataset_revision, phenotypeVersion: row.phenotype_version, breedCode2: row.breed_code2, colorId: row.color_id, displayName: row.display_name, classification: row.classification as typeof classifications[number], sourceIds: ids, namingRationale: row.naming_rationale };
  });
}

/** Select one previously validated profile; absence of mappings is valid. */
export function assembleBreedColorTerminologyContext(records: readonly BreedColorTerminologyRecord[], profile: BreedColorTerminologyProfile): ColorTerminologyContext {
  const label = `${FILE} profile (breed ${profile.breedCode2}, revision ${profile.datasetRevision}, phenotype ${profile.phenotypeVersion})`;
  if (profile.phenotypeVersion !== COLOR_PHENOTYPE_V1) throw new Error(`${label}: unsupported phenotype version.`);
  const namesByColorId: Record<string, string> = Object.create(null);
  for (const row of records) {
    if (row.breedCode2 !== profile.breedCode2 || row.phenotypeVersion !== profile.phenotypeVersion || row.datasetRevision !== profile.datasetRevision) continue;
    if (Object.hasOwn(namesByColorId, row.colorId)) throw new Error(`${label}: duplicate Color identifier assignment ${row.colorId}.`);
    namesByColorId[row.colorId] = row.displayName;
  }
  const context = { namesByColorId };
  try { validateTerminologyContext(context); } catch (error) { throw new Error(`${label}: ${error instanceof Error ? error.message : "invalid terminology mapping."}`); }
  return context;
}
