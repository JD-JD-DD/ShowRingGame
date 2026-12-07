import { describeColor } from "../../../../packages/rules/engines/colorTerminology.engine";
import { identifyColor } from "../../../../packages/rules/engines/colorIdentification.engine";
import type { NormalizedColorPhenotypeV1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import { loadBreedColorProfile } from "./foundationColor.service";

const fields = ["version", "visibleEumelaninPigment", "pattern", "phaeomelaninIntensity", "maskApplicable", "brindleApplicable", "merlePattern", "merleDepigmentation", "whiteSpotting", "tickingRoaning"];

/** Public label only; never derives or returns genotype or raw phenotype. */
export function presentDogColorDetails(args: { breedCode2: string; activationState: string; phenotype: unknown; datasetRevision: string | null; profileLoader?: typeof loadBreedColorProfile }): { label: string; usesGenericFallback: boolean } {
  if (args.activationState !== "ACTIVE") return { label: "Color pending", usesGenericFallback: false };
  try {
    if (!args.datasetRevision || args.datasetRevision.trim() !== args.datasetRevision || !args.phenotype || typeof args.phenotype !== "object" || Array.isArray(args.phenotype)) throw new Error("Invalid stored Color.");
    const keys = Object.keys(args.phenotype);
    if (keys.length !== fields.length || fields.some((field) => !keys.includes(field))) throw new Error("Invalid stored Color fields.");
    const profile = (args.profileLoader ?? loadBreedColorProfile)(args.breedCode2, args.datasetRevision);
    if (profile.breed.breedCode2 !== args.breedCode2 || profile.datasetRevision !== args.datasetRevision) throw new Error("Invalid Color reference.");
    const phenotype = args.phenotype as NormalizedColorPhenotypeV1;
    const label = describeColor(phenotype, profile.terminology);
    return { label, usesGenericFallback: !Object.hasOwn(profile.terminology.namesByColorId, identifyColor(phenotype)) };
  } catch { return { label: "Color unavailable", usesGenericFallback: false }; }
}

export function presentDogColor(args: Parameters<typeof presentDogColorDetails>[0]): string { return presentDogColorDetails(args).label; }

export function presentPedigreeColor(label: string): string {
  return label === "Color pending" || label === "Color unavailable" ? label : `Color: ${label}`;
}
