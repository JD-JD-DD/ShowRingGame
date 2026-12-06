import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { importBreedGroomingProfiles } from "../server/services/breedGroomingProfileImport.service";

const data = (file: string) => readFileSync(resolve(process.cwd(), `prisma/data/${file}`), "utf8");
const catalogCsv = data("breeds.csv");
const profilesCsv = data("showring_breed_grooming_profiles.csv");
type Row = { coatProfile: string | null; groomingDifficulty: number | null; breedSize: string | null; extra: string };
const rows = new Map<string, Row>();
for (const line of catalogCsv.trim().split(/\r?\n/).slice(1)) {
  const code = line.split(",")[1];
  rows.set(code, { coatProfile: null, groomingDifficulty: null, breedSize: null, extra: "preserved" });
}
let transactions = 0;
let failUpdate = false;
const database = {
  async $transaction(callback: (tx: unknown) => Promise<unknown>) {
    transactions++;
    const working = new Map([...rows].map(([code, row]) => [code, { ...row }]));
    const result = await callback({
      async $queryRaw(query: { sql: string; values: unknown[] }) {
        if (query.sql.includes("FOR UPDATE")) return query.values.filter((code) => working.has(code as string)).map((code) => ({ code2: code }));
        assert.match(query.sql, /IS DISTINCT FROM/);
        const changed = [];
        for (let i = 0; i < query.values.length; i += 4) {
          const [code, coat, difficulty, size] = query.values.slice(i, i + 4) as [string, string, number, string];
          const row = working.get(code)!;
          if (row.coatProfile !== coat || row.groomingDifficulty !== difficulty || row.breedSize !== size) {
            Object.assign(row, { coatProfile: coat, groomingDifficulty: difficulty, breedSize: size });
            changed.push({ code2: code });
          }
        }
        if (failUpdate) throw new Error("simulated update failure");
        return changed;
      },
    });
    rows.clear(); for (const [code, row] of working) rows.set(code, row);
    return result;
  },
} as unknown as Pick<PrismaClient, "$transaction">;
const run = (csv = profilesCsv) => importBreedGroomingProfiles({ database, catalogCsv, profilesCsv: csv });

async function main() {
  await assert.rejects(run(profilesCsv.replace("Corded/Specialized", "invalid")), /invalid coat profile/);
  assert.equal(transactions, 0, "validation completes before transaction");
  const missing = rows.get("BP")!; rows.delete("BP");
  await assert.rejects(run(), /Missing Breed records: BP/);
  assert.ok([...rows.values()].every((row) => row.coatProfile === null));
  rows.set("BP", missing);
  failUpdate = true;
  await assert.rejects(run(), /simulated update failure/);
  assert.ok([...rows.values()].every((row) => row.coatProfile === null), "failed transaction rolls back");
  failUpdate = false;
  assert.deepEqual(await run(), { matched: 314, updated: 314, unchanged: 0 });
  assert.deepEqual(await run(), { matched: 314, updated: 0, unchanged: 314 });
  const corrected = profilesCsv.replace("Bergamasco Sheepdog,BP,Herding,10,", "Bergamasco Sheepdog,BP,Herding,9,");
  assert.deepEqual(await run(corrected), { matched: 314, updated: 1, unchanged: 313 });
  assert.equal(rows.get("BP")?.groomingDifficulty, 9);
  for (const code of ["SO", "RC", "QM", "QE"]) assert.equal(rows.get(code)?.coatProfile, null);
  assert.ok([...rows.values()].every((row) => row.extra === "preserved"));
  console.log("Breed grooming import fixture checks passed.");
}

void main();
