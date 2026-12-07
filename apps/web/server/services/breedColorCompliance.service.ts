import { COLOR_PHENOTYPE_V1, type NormalizedColorPhenotypeV1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import { identifyColor } from "../../../../packages/rules/engines/colorIdentification.engine";
import { parseCsvRows, type CanonicalBreedReference } from "./breedJudgingProfile.service";
import type { ColorSource } from "./breedColorEvidence.service";

const FILE = "breed_color_compliance.csv";
export const BREED_COLOR_COMPLIANCE_COMPONENTS = {
  pattern: "pattern", visible_eumelanin_pigment: "visibleEumelaninPigment", phaeomelanin_intensity: "phaeomelaninIntensity",
  mask_applicable: "maskApplicable", brindle_applicable: "brindleApplicable", merle_pattern: "merlePattern",
  merle_depigmentation: "merleDepigmentation", white_spotting: "whiteSpotting", ticking_roaning: "tickingRoaning",
} as const;
const components = BREED_COLOR_COMPLIANCE_COMPONENTS;
type ComponentColumn = keyof typeof components;
type Condition = Partial<Record<ComponentColumn, string | boolean | null>>;
export type BreedColorComplianceRecord = { ruleId: string; breedCode2: string; phenotypeVersion: string; conditions: Condition; dqReasonCode: string; playerReason: string; sourceIds: string[] };
const headers = ["rule_id", "breed_code2", "phenotype_version", ...Object.keys(components), "dq_reason_code", "player_reason", "source_ids"];
const example: NormalizedColorPhenotypeV1 = { version: COLOR_PHENOTYPE_V1, visibleEumelaninPigment: "BLACK", pattern: "SOLID_EUMELANIN", phaeomelaninIntensity: null, maskApplicable: false, brindleApplicable: false, merlePattern: "NONE", merleDepigmentation: "NONE", whiteSpotting: "NONE", tickingRoaning: "NONE" };

/** Authoring only. Every row asserts an explicit DQ; missing rows imply nothing. */
export function parseBreedColorComplianceCsv(csv: string, breeds: readonly CanonicalBreedReference[], sources: readonly ColorSource[]): BreedColorComplianceRecord[] {
  const actual = csv.split(/\r?\n/, 1)[0].split(",").map((v) => v.trim());
  if (actual.length !== headers.length || new Set(actual).size !== actual.length || headers.some((h) => !actual.includes(h))) throw new Error(`${FILE}: invalid headers.`);
  const rows = parseCsvRows(csv, FILE), breedCodes = new Set(breeds.map((b) => b.breedCode2)), sourceIds = new Set(sources.map((s) => s.sourceId));
  const seen = new Set<string>(), reasonTexts = new Map<string, string>(), records: BreedColorComplianceRecord[] = [];
  for (const [index, row] of rows.entries()) {
    const label = `${FILE} row ${index + 2}`;
    if (!row.rule_id || !row.breed_code2 || !row.phenotype_version || !row.dq_reason_code || !row.player_reason || !row.source_ids) throw new Error(`${label}: required field missing.`);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(row.rule_id) || seen.has(row.rule_id)) throw new Error(`${label}: invalid or duplicate rule_id.`);
    seen.add(row.rule_id);
    if (!breedCodes.has(row.breed_code2)) throw new Error(`${label}: unknown breed code.`);
    if (row.phenotype_version !== COLOR_PHENOTYPE_V1) throw new Error(`${label}: unsupported phenotype version.`);
    if (!/^[A-Z][A-Z0-9_]*$/.test(row.dq_reason_code)) throw new Error(`${label}: invalid DQ reason code.`);
    if (/[\u0000-\u001f\u007f]/.test(row.player_reason)) throw new Error(`${label}: invalid player reason.`);
    if (reasonTexts.has(row.dq_reason_code) && reasonTexts.get(row.dq_reason_code) !== row.player_reason) throw new Error(`${label}: conflicting DQ reason text.`);
    reasonTexts.set(row.dq_reason_code, row.player_reason);
    const ids = row.source_ids.split("|").map((id) => id.trim());
    if (ids.some((id) => !id || !sourceIds.has(id)) || new Set(ids).size !== ids.length) throw new Error(`${label}: invalid source_ids.`);
    const conditions: Condition = {};
    const candidate: Record<string, unknown> = { ...example };
    for (const column of Object.keys(components) as ComponentColumn[]) {
      const value = row[column]; if (!value) continue;
      let parsed: string | boolean | null = value;
      if (column === "mask_applicable" || column === "brindle_applicable") {
        if (value !== "TRUE" && value !== "FALSE") throw new Error(`${label}: invalid boolean condition.`);
        parsed = value === "TRUE";
      } else if (value === "NULL") {
        if (column !== "visible_eumelanin_pigment" && column !== "phaeomelanin_intensity") throw new Error(`${label}: NULL is invalid for ${column}.`);
        parsed = null;
      }
      conditions[column] = parsed;
      candidate[components[column]] = parsed;
    }
    if (!Object.keys(conditions).length) throw new Error(`${label}: at least one condition is required.`);
    try { identifyColor(candidate as NormalizedColorPhenotypeV1); } catch { throw new Error(`${label}: invalid phenotype condition.`); }
    if (conditions.visible_eumelanin_pigment === null && ((conditions.merle_pattern && conditions.merle_pattern !== "NONE") || conditions.merle_depigmentation === "HARLEQUIN_PATTERN")) throw new Error(`${label}: incompatible visible pigment and merle conditions.`);
    if (conditions.visible_eumelanin_pigment === null && (conditions.mask_applicable === true || conditions.brindle_applicable === true || ["SOLID_EUMELANIN", "SHADED_YELLOW", "AGOUTI", "BLACK_SADDLE", "BLACK_BACK"].includes(String(conditions.pattern)))) throw new Error(`${label}: incompatible visible pigment conditions.`);
    if (conditions.pattern === "RECESSIVE_RED" && ((Object.hasOwn(conditions, "visible_eumelanin_pigment") && conditions.visible_eumelanin_pigment !== null) || conditions.mask_applicable === true || conditions.brindle_applicable === true)) throw new Error(`${label}: incompatible recessive red conditions.`);
    if ((conditions.merle_pattern === "NONE" || conditions.merle_pattern === "MERLE") && conditions.merle_depigmentation === "HARLEQUIN_PATTERN") throw new Error(`${label}: incompatible harlequin conditions.`);
    for (const prior of records) {
      if (prior.breedCode2 !== row.breed_code2) continue;
      const overlap = (Object.keys(components) as ComponentColumn[]).every((key) => !Object.hasOwn(prior.conditions, key) || !Object.hasOwn(conditions, key) || prior.conditions[key] === conditions[key]);
      if (overlap) throw new Error(`${label}: overlapping or duplicate conditions for breed.`);
    }
    records.push({ ruleId: row.rule_id, breedCode2: row.breed_code2, phenotypeVersion: row.phenotype_version, conditions, dqReasonCode: row.dq_reason_code, playerReason: row.player_reason, sourceIds: ids });
  }
  return records;
}
