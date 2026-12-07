import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCanonicalBreedDataCsv } from "./canonicalBreedDataMigration.service";
import { parseBreedColorSourcesCsv } from "./breedColorEvidence.service";
import { parseBreedColorComplianceCsv } from "./breedColorCompliance.service";

/** Read and validate once per process; deployment/restart controls cache freshness. */
export function createColorComplianceReferenceLoader(read: (name: string) => string) {
  let cached: ReturnType<typeof load> | undefined;
  function load() {
    const breeds = parseCanonicalBreedDataCsv(read("breeds.csv")).map((breed) => ({ breed: breed.name, breedCode2: breed.code2, group: breed.groupName }));
    const sources = parseBreedColorSourcesCsv(read("breed_color_sources.csv"));
    return { breeds, records: parseBreedColorComplianceCsv(read("breed_color_compliance.csv"), breeds, sources) };
  }
  return () => cached ??= load();
}

export const loadColorComplianceReference = createColorComplianceReferenceLoader((name) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8"));
