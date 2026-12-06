import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { db } from "@/lib/db";
import { importBreedGroomingProfiles } from "@/server/services/breedGroomingProfileImport.service";

async function main() {
  const data = (file: string) => readFileSync(resolve(process.cwd(), `prisma/data/${file}`), "utf8");
  const result = await importBreedGroomingProfiles({ database: db, catalogCsv: data("breeds.csv"), profilesCsv: data("showring_breed_grooming_profiles.csv") });
  console.log("Breed grooming profiles imported.", result);
}

void main().finally(() => db.$disconnect());
