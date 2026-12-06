import { CURRENT_BREED_RELEASE, isValidBreedCode2 } from "@showring/rules";
import { parseCsvRows } from "./breedJudgingProfile.service";
import type { CanonicalBreedData } from "./canonicalBreedDataMigration.service";

const headers = ["breed", "breed_code", "group", "difficulty", "coat_profile", "breed_size"] as const;
const coats = ["Minimal/Natural", "Double/Plush", "Routine", "Long/Silky", "Rough/Rustic", "Hand-Stripped", "Trimmed/Scissored", "Corded/Specialized"] as const;
const sizes = ["GIANT", "LARGE", "MEDIUM", "SMALL", "TOY"] as const;

export type BreedGroomingProfile = {
  breed: string; breedCode2: string; group: string; difficulty: number;
  coatProfile: typeof coats[number]; breedSize: typeof sizes[number];
};

export function parseBreedGroomingProfilesCsv(csv: string): BreedGroomingProfile[] {
  const source = "showring_breed_grooming_profiles.csv";
  const rows = parseCsvRows(csv, source);
  const actualHeaders = csv.split(/\r?\n/, 1)[0].split(",").map((value) => value.trim());
  for (const header of headers) if (!actualHeaders.includes(header)) throw new Error(`${source}: missing required header ${header}.`);
  return rows.map((row, index) => {
    const label = `${source} row ${index + 2}`;
    for (const header of headers) if (!row[header]) throw new Error(`${label}: ${header} is required.`);
    if (!isValidBreedCode2(row.breed_code)) throw new Error(`${label}: invalid breed code ${row.breed_code}.`);
    if (!/^(?:[1-9]|10)$/.test(row.difficulty)) throw new Error(`${label}: difficulty must be an integer from 1 to 10.`);
    if (!coats.includes(row.coat_profile as typeof coats[number])) throw new Error(`${label}: invalid coat profile ${row.coat_profile}.`);
    if (!sizes.includes(row.breed_size as typeof sizes[number])) throw new Error(`${label}: invalid breed size ${row.breed_size}.`);
    return { breed: row.breed, breedCode2: row.breed_code, group: row.group, difficulty: Number(row.difficulty), coatProfile: row.coat_profile as typeof coats[number], breedSize: row.breed_size as typeof sizes[number] };
  });
}

export function validateBreedGroomingProfileCoverage(args: { canonicalBreeds: CanonicalBreedData[]; profiles: BreedGroomingProfile[] }): BreedGroomingProfile[] {
  const catalog = new Map<string, CanonicalBreedData>();
  for (const breed of args.canonicalBreeds) {
    if (!isValidBreedCode2(breed.code2) || catalog.has(breed.code2)) throw new Error(`Invalid or duplicate canonical breed code ${breed.code2}.`);
    catalog.set(breed.code2, breed);
  }
  const seen = new Set<string>();
  for (const profile of args.profiles) {
    if (seen.has(profile.breedCode2)) throw new Error(`Duplicate grooming breed code ${profile.breedCode2}.`);
    seen.add(profile.breedCode2);
    const breed = catalog.get(profile.breedCode2);
    if (!breed) throw new Error(`Unknown grooming breed code ${profile.breedCode2}.`);
    if (profile.breed !== breed.name) throw new Error(`Breed name mismatch for ${profile.breedCode2}.`);
    if (profile.group !== breed.groupName) throw new Error(`Breed group mismatch for ${profile.breedCode2}.`);
  }
  for (const breed of catalog.values()) {
    if (breed.isActive && breed.releaseVersion !== null && breed.releaseVersion <= CURRENT_BREED_RELEASE && !seen.has(breed.code2)) throw new Error(`Missing released breed profile ${breed.code2}.`);
  }
  return args.profiles;
}
