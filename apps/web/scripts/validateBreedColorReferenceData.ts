import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assembleBreedColorProfiles, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { parseBreedColorComplianceCsv } from "../server/services/breedColorCompliance.service";
import { parseCanonicalBreedDataCsv } from "../server/services/canonicalBreedDataMigration.service";
import { parseBreedColorSourcesCsv } from "../server/services/breedColorEvidence.service";

const args = process.argv.slice(2);
if (!(args.length === 1 && (args[0] === "authoring" || args[0] === "compliance")) && !(args[0] === "readiness" && args.length >= 5)) {
  throw new Error("Usage: authoring | compliance | readiness <dataset_revision> <genotype_version> <phenotype_version> <breed_code2> [breed_code2 ...]");
}
const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
if (args[0] === "compliance") {
  const breeds = parseCanonicalBreedDataCsv(read("breeds.csv")).map((b) => ({ breed: b.name, breedCode2: b.code2, group: b.groupName }));
  const rules = parseBreedColorComplianceCsv(read("breed_color_compliance.csv"), breeds, parseBreedColorSourcesCsv(read("breed_color_sources.csv")));
  console.log(`Breed Color compliance authoring validation passed: ${rules.length} rules.`);
} else {
const data = validateBreedColorAuthoring({
  breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"),
  frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv"),
});
if (args[0] === "authoring") console.log(`Breed Color authoring validation passed: ${data.breeds.length} catalog breeds; ${data.sources.length} sources, ${data.evidence.length} evidence records, ${data.frequencies.length} frequencies, ${data.spotting.length} spotting mappings, ${data.terminology.length} names.`);
else {
  const [_, datasetRevision, genotypeVersion, phenotypeVersion, ...breedCodes] = args;
  const profiles = assembleBreedColorProfiles(data, { datasetRevision, genotypeVersion, phenotypeVersion }, breedCodes);
  console.log(`Breed Color readiness passed: ${profiles.length} breed profiles for revision ${datasetRevision}.`);
}
}
