import { Prisma, type PrismaClient } from "@prisma/client";

import { parseCanonicalBreedDataCsv } from "./canonicalBreedDataMigration.service";
import { parseBreedGroomingProfilesCsv, validateBreedGroomingProfileCoverage } from "./breedGroomingProfile.service";

type ImportDatabase = Pick<PrismaClient, "$transaction">;

/** Validate both files before opening the transaction or changing any records. */
export async function importBreedGroomingProfiles(args: {
  database: ImportDatabase;
  catalogCsv: string;
  profilesCsv: string;
}): Promise<{ matched: number; updated: number; unchanged: number }> {
  const profiles = validateBreedGroomingProfileCoverage({
    canonicalBreeds: parseCanonicalBreedDataCsv(args.catalogCsv),
    profiles: parseBreedGroomingProfilesCsv(args.profilesCsv),
  });

  return args.database.$transaction(async (tx) => {
    const codes = profiles.map((profile) => profile.breedCode2);
    const existing = await tx.$queryRaw<Array<{ code2: string }>>(Prisma.sql`
      SELECT "code2" FROM "Breed" WHERE "code2" IN (${Prisma.join(codes)})
      ORDER BY "code2" FOR UPDATE
    `);
    const found = new Set(existing.map((row) => row.code2));
    const missing = codes.filter((code) => !found.has(code));
    if (missing.length) throw new Error(`Missing Breed records: ${missing.join(", ")}.`);

    const values = profiles.map((profile) => Prisma.sql`(${profile.breedCode2}, ${profile.coatProfile}, ${profile.difficulty}::integer, ${profile.breedSize})`);
    const changed = await tx.$queryRaw<Array<{ code2: string }>>(Prisma.sql`
      UPDATE "Breed" AS target
      SET "coatProfile" = source."coatProfile",
          "groomingDifficulty" = source."groomingDifficulty",
          "breedSize" = source."breedSize"
      FROM (VALUES ${Prisma.join(values)}) AS source("code2", "coatProfile", "groomingDifficulty", "breedSize")
      WHERE target."code2" = source."code2"
        AND (target."coatProfile", target."groomingDifficulty", target."breedSize")
          IS DISTINCT FROM (source."coatProfile", source."groomingDifficulty", source."breedSize")
      RETURNING target."code2"
    `);
    return { matched: existing.length, updated: changed.length, unchanged: existing.length - changed.length };
  }, { timeout: 30000 });
}
