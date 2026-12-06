import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCanonicalBreedsCsv } from "../server/services/breedJudgingProfile.service";
import { parseBreedColorEvidenceCsv, parseBreedColorSourcesCsv } from "../server/services/breedColorEvidence.service";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const sourcesCsv = read("scripts/fixtures/breed-color-sources.csv");
const evidenceCsv = read("scripts/fixtures/breed-color-evidence.csv");
const breeds = parseCanonicalBreedsCsv(read("prisma/data/breeds.csv"));
const sources = parseBreedColorSourcesCsv(sourcesCsv);
const validate = (csv: string) => parseBreedColorEvidenceCsv(csv, sources, breeds);
const evidence = validate(evidenceCsv);
assert.equal(evidence.length, 4);
assert.deepEqual(evidence.slice(0, 3).map((entry) => entry.classification), ["CONFIRMED", "INFERRED", "NOT_DETECTED"]);
assert.equal(evidence[3].sourceId, "");
assert.deepEqual(parseBreedColorSourcesCsv(read("prisma/data/breed_color_sources.csv").split(/\r?\n/)[0]), []);
assert.deepEqual(validate(read("prisma/data/breed_color_allele_evidence.csv").split(/\r?\n/)[0]), []);
assert.throws(() => parseBreedColorSourcesCsv(sourcesCsv + sourcesCsv.split("\n")[1] + "\n"), /breed_color_sources.csv.*duplicate source_id/);
assert.throws(() => validate(evidenceCsv + evidenceCsv.split("\n")[1] + "\n"), /breed_color_allele_evidence.csv.*duplicate evidence_id/);
const [header, ...data] = evidenceCsv.trim().split(/\r?\n/);
const invalid = (field: number, value: string, expected: RegExp) => {
  const cells = data[0].split(","); cells[field] = value;
  assert.throws(() => validate(`${header}\n${cells.join(",")}\n`), expected);
};
invalid(3, "ZZ", /unknown breed code/);
invalid(2, "future", /unsupported genotype version/);
invalid(4, "invalid", /unsupported locus or allele/);
invalid(5, "BB", /unsupported locus or allele/);
invalid(5, "BLAH", /unsupported locus or allele/);
const tr = data[3].split(","); tr[5] = "tr";
assert.throws(() => validate(`${header}\n${tr.join(",")}\n`), /unsupported locus or allele/);
invalid(6, "confirmed", /unsupported classification/);
invalid(7, "", /source_id is required/);
invalid(7, "missing", /unknown source_id/);
for (const classification of ["INFERRED", "NOT_DETECTED", "UNKNOWN"]) {
  const cells = data[0].split(","); cells[6] = classification; cells[9] = "";
  assert.throws(() => validate(`${header}\n${cells.join(",")}\n`), /notes are required/);
}
const notDetected = data[2].split(","); notDetected[8] = "";
assert.throws(() => validate(`${header}\n${notDetected.join(",")}\n`), /population_context is required/);
assert.throws(() => parseBreedColorSourcesCsv(sourcesCsv.replace("author_or_organization", "author")), /missing required header/);
assert.throws(() => parseBreedColorSourcesCsv(sourcesCsv.replace("Example study", "")), /title is required/);
assert.throws(() => validate(evidenceCsv.replace("dataset_revision", "revision")), /missing required header/);
console.log("Breed Color evidence and provenance regression passed.");
