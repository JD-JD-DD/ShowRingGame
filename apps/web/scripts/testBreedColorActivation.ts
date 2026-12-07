import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { COLOR_GENOTYPE_V1 } from "../../../packages/rules/engines/colorGenotype.engine";
import { COLOR_PHENOTYPE_V1 } from "../../../packages/rules/engines/colorNormalization.engine";
import { assembleBreedColorProfile, validateBreedColorAuthoring } from "../server/services/breedColorReferenceData.service";
import { sampleFounderColor } from "../server/services/colorFounderSampling.service";
import { activateBreedColor, activateBreedColorInTransaction, inspectBreedColorActivation, parseBreedColorActivationArgs } from "../server/services/breedColorActivation.service";

async function main() {
  const read = (name: string) => readFileSync(resolve(process.cwd(), "prisma/data", name), "utf8");
  const data = validateBreedColorAuthoring({ breeds: read("breeds.csv"), sources: read("breed_color_sources.csv"), evidence: read("breed_color_allele_evidence.csv"), frequencies: read("breed_color_founder_frequencies.csv"), spotting: read("breed_color_spotting_expression.csv"), terminology: read("breed_color_terminology.csv") });
  const profile = assembleBreedColorProfile(data, { breedCode2: "AU", genotypeVersion: COLOR_GENOTYPE_V1, phenotypeVersion: COLOR_PHENOTYPE_V1, datasetRevision: "release-1b-initial-v1" });
  const base = { id: "founder", regNumber: "AU123456701", breedCode2: "AU", originType: "FOUNDATION", isFoundation: true, sireId: null, damId: null, litterId: null, litterOrder: null, litter: null, colorGenotype: null, colorPhenotype: null, colorDatasetRevision: null };
  const complete = { ...base, ...sampleFounderColor({ founderId: base.regNumber, breedCode2: "AU", profile, purpose: "HISTORICAL" }).persistence };
  let dogs: any[] = [base], state = "INITIALIZING", revision: string | null = profile.datasetRevision, updates = 0, isolation = "read committed", failCommit = false, rejectUpdate = false;
  const sequence: string[] = [];
  const tx: any = {
    $queryRaw: async (sql: TemplateStringsArray) => { const text = sql.join("?"); if (text.includes("current_setting")) { sequence.push("isolation"); return [{ isolation }]; } assert.match(text, /FOR UPDATE/); sequence.push("breed-lock"); return [{ colorActivationState: state, colorDatasetRevision: revision }]; },
    dog: { findMany: async () => { sequence.push("population-read"); return dogs; } },
    breed: { findUnique: async () => ({ colorActivationState: state, colorDatasetRevision: revision }), updateMany: async ({ where, data: next }: any) => { sequence.push("activate"); assert.equal(where.colorDatasetRevision, profile.datasetRevision); if (rejectUpdate || state !== where.colorActivationState || revision !== where.colorDatasetRevision) return { count: 0 }; updates++; state = next.colorActivationState; return { count: 1 }; } },
  };
  const db = { ...tx, $transaction: async (fn: (client: Prisma.TransactionClient) => Promise<unknown>, options: any) => { assert.equal(options.isolationLevel, "ReadCommitted"); assert.equal(options.timeout, 60_000); const before = state; try { const result = await fn(tx); if (failCommit) throw new Error("simulated commit failure"); return result; } catch (error) { state = before; throw error; } } } as unknown as PrismaClient;
  const args = { db, breedCode2: "AU", datasetRevision: profile.datasetRevision, profile };
  const preview = await inspectBreedColorActivation(args); assert.equal(preview.uninitialized, 1); assert.equal(preview.protected, false); assert.equal(updates, 0);
  await assert.rejects(() => activateBreedColor(args), /incomplete or invalid/); assert.equal(state, "INITIALIZING"); assert.equal(updates, 0);
  dogs = [{ ...base, colorGenotype: "invalid" }]; await assert.rejects(() => activateBreedColor(args), /incomplete or invalid/); assert.equal(updates, 0);
  dogs = [complete]; revision = "wrong"; await assert.rejects(() => activateBreedColor(args), /revision mismatch/); assert.equal(updates, 0); revision = profile.datasetRevision;
  isolation = "repeatable read"; await assert.rejects(() => activateBreedColorInTransaction({ tx, breedCode2: "AU", datasetRevision: profile.datasetRevision, profile }), /READ COMMITTED/); isolation = "read committed";
  sequence.length = 0; failCommit = true; await assert.rejects(() => activateBreedColor(args), /simulated commit failure/); assert.equal(state, "INITIALIZING");
  assert.deepEqual(sequence, ["isolation", "breed-lock", "population-read", "activate"]);
  rejectUpdate = true; failCommit = false; await assert.rejects(() => activateBreedColor(args), /state changed/); assert.equal(state, "INITIALIZING"); rejectUpdate = false;
  failCommit = false; const result = await activateBreedColor(args); assert.equal(result.state, "ACTIVE"); assert.equal(state, "ACTIVE");
  assert.equal((await inspectBreedColorActivation(args)).state, "ACTIVE");
  assert.deepEqual(parseBreedColorActivationArgs(["--inspect", "--breed=AU", "--revision=release-1b-initial-v1"]), { breedCode2: "AU", datasetRevision: profile.datasetRevision, mode: "inspect" });
  assert.equal(parseBreedColorActivationArgs(["--activate", "--breed=AU", "--revision=release-1b-initial-v1", "--confirm-deployment-ready"]).mode, "activate");
  for (const invalid of [[], ["--activate", "--breed=AU", `--revision=${profile.datasetRevision}`], ["--inspect", "--activate", "--breed=AU", `--revision=${profile.datasetRevision}`], ["--inspect", "--breed=AU,AS", `--revision=${profile.datasetRevision}`], ["--inspect", "--breed=AU", `--revision=${profile.datasetRevision}`, "--confirm-deployment-ready"]]) assert.throws(() => parseBreedColorActivationArgs(invalid));
  console.log("Breed Color activation checks passed (mock transaction client).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
