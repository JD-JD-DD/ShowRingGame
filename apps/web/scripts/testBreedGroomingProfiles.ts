import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCanonicalBreedDataCsv } from "../server/services/canonicalBreedDataMigration.service";
import { parseBreedGroomingProfilesCsv, validateBreedGroomingProfileCoverage } from "../server/services/breedGroomingProfile.service";

const data = (name: string) => readFileSync(resolve(process.cwd(), `prisma/data/${name}`), "utf8");
const csv = data("showring_breed_grooming_profiles.csv");
const catalog = parseCanonicalBreedDataCsv(data("breeds.csv"));
const profiles = parseBreedGroomingProfilesCsv(csv);
const validate = (rows = profiles, breeds = catalog) => validateBreedGroomingProfileCoverage({ canonicalBreeds: breeds, profiles: rows });
assert.equal(validate().length, 314);
assert.equal(catalog.length, 318);
assert.deepEqual(catalog.filter((breed) => !profiles.some((profile) => profile.breedCode2 === breed.code2)).map((breed) => breed.code2).sort(), ["QE", "QM", "RC", "SO"]);
assert.throws(() => validate([...profiles, profiles[0]]), /Duplicate/);
assert.throws(() => validate(profiles, [...catalog, catalog[0]]), /duplicate/);
assert.throws(() => validate(profiles.slice(1)), /Missing released/);
assert.throws(() => validate([{ ...profiles[0], breedCode2: "ZZ" }, ...profiles.slice(1)]), /Unknown/);
assert.throws(() => validate([{ ...profiles[0], breed: "Wrong" }, ...profiles.slice(1)]), /name mismatch/);
assert.throws(() => validate([{ ...profiles[0], group: "Wrong" }, ...profiles.slice(1)]), /group mismatch/);
const [header, row] = csv.split(/\r?\n/);
assert.throws(() => parseBreedGroomingProfilesCsv(`${header.replace("breed_size", "size")}\n${row}`), /missing required header/);
const fields = row.split(",");
for (const [index, value] of [[0, ""], [1, "bad"], [3, "0"], [3, "1.5"], [3, "11"], [4, "Unknown"], [5, "Unknown"]] as const) {
  const changed = [...fields]; changed[index] = value;
  assert.throws(() => parseBreedGroomingProfilesCsv(`${header}\n${changed.join(",")}`));
}
console.log("Breed grooming profile validation passed: 314 profiles, 318 catalog breeds.");
