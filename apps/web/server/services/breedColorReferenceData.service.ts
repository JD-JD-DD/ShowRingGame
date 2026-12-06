import { parseCanonicalBreedDataCsv } from "./canonicalBreedDataMigration.service";
import { parseBreedColorSourcesCsv, parseBreedColorEvidenceCsv } from "./breedColorEvidence.service";
import { parseBreedColorFounderFrequenciesCsv, validateFounderFrequencyProfile } from "./breedColorFounderFrequency.service";
import { parseBreedColorSpottingExpressionCsv, assembleSpottingExpressionContext } from "./breedColorSpottingExpression.service";
import { parseBreedColorTerminologyCsv, assembleBreedColorTerminologyContext } from "./breedColorTerminology.service";

export type BreedColorCsvInputs = { breeds: string; sources: string; evidence: string; frequencies: string; spotting: string; terminology: string };
export type BreedColorSelection = { breedCode2: string; genotypeVersion: string; phenotypeVersion: string; datasetRevision: string };

/** Parse once, in dependency order, without requiring any research coverage. */
export function validateBreedColorAuthoring(csv: BreedColorCsvInputs) {
  const breeds = parseCanonicalBreedDataCsv(csv.breeds).map((breed) => ({ breed: breed.name, breedCode2: breed.code2, group: breed.groupName }));
  const sources = parseBreedColorSourcesCsv(csv.sources);
  const evidence = parseBreedColorEvidenceCsv(csv.evidence, sources, breeds);
  const frequencies = parseBreedColorFounderFrequenciesCsv(csv.frequencies, breeds, evidence);
  const spotting = parseBreedColorSpottingExpressionCsv(csv.spotting, breeds, sources);
  const terminology = parseBreedColorTerminologyCsv(csv.terminology, breeds, sources);
  return { breeds, sources, evidence, frequencies, spotting, terminology };
}

export type ValidatedBreedColorData = ReturnType<typeof validateBreedColorAuthoring>;

/** Assemble one explicitly selected complete profile from validated authoring data. */
export function assembleBreedColorProfile(data: ValidatedBreedColorData, selection: BreedColorSelection) {
  const { breedCode2, genotypeVersion, phenotypeVersion, datasetRevision } = selection;
  if (![breedCode2, genotypeVersion, phenotypeVersion, datasetRevision].every((value) => typeof value === "string" && value.trim() === value && value.length > 0)) throw new Error("Breed Color profile: breed, genotype version, phenotype version, and dataset revision must be explicitly selected.");
  const breed = data.breeds.find((item) => item.breedCode2 === breedCode2);
  if (!breed) throw new Error(`breeds.csv: unknown breed ${breedCode2} for revision ${datasetRevision}.`);
  validateFounderFrequencyProfile(data.frequencies, selection);
  const whiteSpotting = assembleSpottingExpressionContext(data.spotting, selection);
  const terminology = assembleBreedColorTerminologyContext(data.terminology, selection);
  const founderFrequencies = data.frequencies.filter((row) => row.breedCode2 === breedCode2 && row.genotypeVersion === genotypeVersion && row.datasetRevision === datasetRevision);
  return { breed, genotypeVersion, phenotypeVersion, datasetRevision, founderFrequencies, whiteSpotting, terminology };
}

/** Validate every requested canonical breed without rereading reference files. */
export function assembleBreedColorProfiles(data: ValidatedBreedColorData, selection: Omit<BreedColorSelection, "breedCode2">, breedCodes: readonly string[]) {
  if (!breedCodes.length) throw new Error("Breed Color readiness: at least one breed code must be explicitly supplied.");
  if (new Set(breedCodes).size !== breedCodes.length) throw new Error("Breed Color readiness: duplicate requested breed code.");
  return breedCodes.map((breedCode2) => assembleBreedColorProfile(data, { ...selection, breedCode2 }));
}
