import { identifyColor } from "../../../../packages/rules/engines/colorIdentification.engine";
import type { NormalizedColorPhenotypeV1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import { BREED_COLOR_COMPLIANCE_COMPONENTS, type BreedColorComplianceRecord } from "./breedColorCompliance.service";
import type { CanonicalBreedReference } from "./breedJudgingProfile.service";

export type ColorComplianceOutcome =
  | { status: "PENDING" | "UNAVAILABLE" | "NO_DQ_ESTABLISHED" }
  | { status: "DISQUALIFIED"; ruleId: string; dqReasonCode: string; playerReason: string };

/** Pure evaluation over already validated current reference records; no genotype or database access. */
export function evaluateColorCompliance(args: { breedCode2: string; activationState: string; phenotype: unknown; breeds: readonly CanonicalBreedReference[]; records: readonly BreedColorComplianceRecord[] }): ColorComplianceOutcome {
  if (!args.breeds.some((breed) => breed.breedCode2 === args.breedCode2)) return { status: "UNAVAILABLE" };
  if (args.activationState === "PENDING" || args.activationState === "INITIALIZING") return { status: "PENDING" };
  if (args.activationState !== "ACTIVE" || !args.phenotype || typeof args.phenotype !== "object" || Array.isArray(args.phenotype)) return { status: "UNAVAILABLE" };
  const phenotype = args.phenotype as NormalizedColorPhenotypeV1;
  const expected = ["version", ...Object.values(BREED_COLOR_COMPLIANCE_COMPONENTS)];
  if (Object.keys(phenotype).length !== expected.length || !expected.every((key) => Object.hasOwn(phenotype, key))) return { status: "UNAVAILABLE" };
  try { identifyColor(phenotype); } catch { return { status: "UNAVAILABLE" }; }
  const matching = args.records.filter((record) => record.breedCode2 === args.breedCode2 && record.phenotypeVersion === phenotype.version && Object.entries(record.conditions).every(([column, value]) => {
    const key = BREED_COLOR_COMPLIANCE_COMPONENTS[column as keyof typeof BREED_COLOR_COMPLIANCE_COMPONENTS];
    return key !== undefined && phenotype[key] === value;
  }));
  if (matching.length === 0) return { status: "NO_DQ_ESTABLISHED" };
  if (matching.length !== 1) return { status: "UNAVAILABLE" };
  const rule = matching[0];
  return { status: "DISQUALIFIED", ruleId: rule.ruleId, dqReasonCode: rule.dqReasonCode, playerReason: rule.playerReason };
}
