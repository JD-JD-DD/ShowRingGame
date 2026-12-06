import { identifyColor } from "./colorIdentification.engine";
import type { NormalizedColorPhenotypeV1 } from "./colorNormalization.engine";

export type ColorTerminologyContext = { namesByColorId: Readonly<Record<string, string>> };

const pigmentLabels: Record<NonNullable<NormalizedColorPhenotypeV1["visibleEumelaninPigment"]>, string> = { BLACK: "black", BROWN: "brown", DILUTED_BLACK: "diluted black", DILUTED_BROWN: "diluted brown" };
const patternLabels: Record<NormalizedColorPhenotypeV1["pattern"], string> = { RECESSIVE_RED: "red coat", SOLID_EUMELANIN: "solid pigmented coat", DOMINANT_YELLOW: "yellow coat", SHADED_YELLOW: "shaded yellow coat", AGOUTI: "agouti coat", BLACK_SADDLE: "saddle pattern", BLACK_BACK: "back and tan-point pattern" };
const intensityLabels: Record<NonNullable<NormalizedColorPhenotypeV1["phaeomelaninIntensity"]>, string> = { VERY_LOW: "very low", LOW: "low", MEDIUM: "medium", HIGH: "high", VERY_HIGH: "very high" };
const spottingLabels: Record<NormalizedColorPhenotypeV1["whiteSpotting"], string | null> = { NONE: null, MINIMAL: "minimal white spotting", IRISH: "Irish spotting", PIEBALD: "piebald spotting", EXTREME_WHITE: "extreme white spotting" };

/** Check that every supplied key is the exact canonical identifier and every name is usable. */
export function validateTerminologyContext(context: ColorTerminologyContext): void {
  const mappings = context?.namesByColorId;
  if (!mappings || typeof mappings !== "object" || Array.isArray(mappings) || ![Object.prototype, null].includes(Object.getPrototypeOf(mappings))) throw new Error("Invalid Color terminology context.");
  for (const [key, name] of Object.entries(mappings)) {
    if (typeof name !== "string" || !name.trim() || name !== name.trim() || /[\u0000-\u001f\u007f]/.test(name)) throw new Error("Invalid Color terminology name.");
    let fields: unknown;
    try { fields = JSON.parse(key); } catch { throw new Error("Invalid canonical Color identifier in terminology context."); }
    if (!Array.isArray(fields) || fields.length !== 10) throw new Error("Invalid canonical Color identifier in terminology context.");
    const [version, visibleEumelaninPigment, pattern, phaeomelaninIntensity, maskApplicable, brindleApplicable, merlePattern, merleDepigmentation, whiteSpotting, tickingRoaning] = fields;
    const phenotype = { version, visibleEumelaninPigment, pattern, phaeomelaninIntensity, maskApplicable, brindleApplicable, merlePattern, merleDepigmentation, whiteSpotting, tickingRoaning } as NormalizedColorPhenotypeV1;
    try { if (identifyColor(phenotype) !== key) throw new Error(); } catch { throw new Error("Invalid canonical Color identifier in terminology context."); }
  }
}

/** Uses normalized descriptive components only, with no breed or genetic assumptions. */
function genericColorDescription(phenotype: NormalizedColorPhenotypeV1): string {
  const parts: string[] = [];
  const pigment = phenotype.visibleEumelaninPigment === null ? null : pigmentLabels[phenotype.visibleEumelaninPigment];
  const pattern = patternLabels[phenotype.pattern];
  parts.push(phenotype.pattern === "SOLID_EUMELANIN" && pigment ? `solid ${pigment}` : pigment ? `${pattern} with ${pigment} pigment` : pattern);
  if (phenotype.phaeomelaninIntensity !== null) parts.push(`${intensityLabels[phenotype.phaeomelaninIntensity]} red-yellow pigment intensity`);
  if (phenotype.maskApplicable) parts.push("mask");
  if (phenotype.brindleApplicable) parts.push("brindle");
  if (phenotype.merlePattern === "MERLE") parts.push("merle pattern");
  if (phenotype.merlePattern === "HARLEQUIN") parts.push("harlequin pattern");
  if (phenotype.merleDepigmentation === "EXTENSIVE_WHITE") parts.push("extensive white depigmentation");
  if (phenotype.merleDepigmentation === "HARLEQUIN_PATTERN" && phenotype.merlePattern !== "HARLEQUIN") parts.push("harlequin depigmentation");
  const white = spottingLabels[phenotype.whiteSpotting];
  if (white) parts.push(white);
  if (phenotype.tickingRoaning === "TICKING") parts.push("ticking");
  if (phenotype.tickingRoaning === "ROANING") parts.push("roaning");
  const description = parts.join(", ");
  return description.charAt(0).toUpperCase() + description.slice(1);
}

/** Names are display-only; absent mappings fall back to a generic description. */
export function describeColor(phenotype: NormalizedColorPhenotypeV1, context: ColorTerminologyContext): string {
  const id = identifyColor(phenotype);
  validateTerminologyContext(context);
  return Object.hasOwn(context.namesByColorId, id) ? context.namesByColorId[id] : genericColorDescription(phenotype);
}
