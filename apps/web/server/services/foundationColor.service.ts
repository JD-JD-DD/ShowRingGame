import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Prisma } from "@prisma/client";
import { COLOR_GENOTYPE_V1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring, type ValidatedBreedColorData } from "./breedColorReferenceData.service";
import { sampleFounderColor } from "./colorFounderSampling.service";

type Profile = ReturnType<typeof assembleBreedColorProfile>;
let data: ValidatedBreedColorData | undefined;
const profiles = new Map<string, Profile>();

/** Deployment-owned reference files are loaded and validated lazily once per process. */
export function loadBreedColorProfile(breedCode2: string, datasetRevision: string): Profile {
  const key = JSON.stringify([breedCode2, datasetRevision]);
  const cached = profiles.get(key);
  if (cached) return cached;
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  data ??= validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const profile = assembleBreedColorProfile(data, { breedCode2, datasetRevision, genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1 });
  profiles.set(key, profile);
  return profile;
}

/** Called within the Dog creation transaction, after any inventory advisory lock. */
export async function prepareFoundationColor(args: { tx: Pick<Prisma.TransactionClient, "$queryRaw">; breedCode2: string; founderId: string; profileLoader?: (breedCode2: string, revision: string) => Profile }) {
  const rows = await args.tx.$queryRaw<Array<{ colorActivationState: "PENDING" | "INITIALIZING" | "ACTIVE"; colorDatasetRevision: string | null }>>`
    SELECT "colorActivationState", "colorDatasetRevision" FROM "Breed" WHERE "code2" = ${args.breedCode2} FOR SHARE
  `;
  if (rows.length !== 1) throw new Error(`Foundation Color: breed ${args.breedCode2} was not found.`);
  const { colorActivationState: state, colorDatasetRevision: revision } = rows[0];
  if (state === "PENDING" || state === "INITIALIZING") return undefined;
  if (state !== "ACTIVE" || !revision || revision.trim() !== revision) throw new Error(`Foundation Color: invalid active revision for breed ${args.breedCode2}.`);
  const profile = (args.profileLoader ?? loadBreedColorProfile)(args.breedCode2, revision);
  if (profile.datasetRevision !== revision || profile.breed.breedCode2 !== args.breedCode2) throw new Error(`Foundation Color: reference profile mismatch for breed ${args.breedCode2}.`);
  return sampleFounderColor({ founderId: args.founderId, breedCode2: args.breedCode2, profile, purpose: "FOUNDATION" }).persistence;
}
