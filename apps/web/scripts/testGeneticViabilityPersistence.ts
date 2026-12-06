import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Prisma } from "@prisma/client";
import { GENETIC_VIABILITY_RULESET_V1 } from "../server/services/geneticViability.service";
import { finalizeGeneticViabilitySummary, validateGeneticViabilitySummary } from "../server/services/geneticViabilityPersistence.service";

const loss = { classification: "EMBRYONIC_LOSS" as const, cause: "COLOR_H_H" as const, count: 2 };
const zero = { candidateCount: 4, geneticEmbryonicLossCount: 0, losses: [], geneticallyViableCandidateCount: 4, retainedCandidateCount: 4, policy: "PROSPECTIVE" as const, rulesetVersion: GENETIC_VIABILITY_RULESET_V1 };
const partial = { ...zero, geneticEmbryonicLossCount: 2, losses: [loss], geneticallyViableCandidateCount: 2, retainedCandidateCount: 2 };
const complete = { ...partial, geneticEmbryonicLossCount: 4, losses: [{ ...loss, count: 4 }], geneticallyViableCandidateCount: 0, retainedCandidateCount: 0 };
const grandfathered = { ...zero, policy: "GRANDFATHERED" as const, geneticallyViableCandidateCount: null };
for (const summary of [zero, partial, complete, grandfathered]) validateGeneticViabilitySummary(summary);
for (const invalid of [
  null, { ...zero, candidateCount: 0 }, { ...zero, candidateCount: 1.5 }, { ...zero, candidateCount: -1 },
  { ...zero, policy: "OTHER" }, { ...zero, rulesetVersion: "future" }, { ...zero, extra: true },
  { ...partial, retainedCandidateCount: 3 }, { ...partial, geneticallyViableCandidateCount: null },
  { ...partial, losses: [{ ...loss, cause: "OTHER" }] }, { ...partial, losses: [{ ...loss, classification: "STILLBIRTH" }] },
  { ...partial, losses: [{ ...loss, count: 0 }] }, { ...partial, losses: [loss, loss] },
  { ...grandfathered, geneticallyViableCandidateCount: 4 }, { ...grandfathered, geneticEmbryonicLossCount: 1 },
]) assert.throws(() => validateGeneticViabilitySummary(invalid));

async function main() {
  let stored: unknown = null;
  let policy: "PROSPECTIVE" | "GRANDFATHERED" | null = "PROSPECTIVE";
  let revision: string | null = "release-1b-initial-v1";
  let writes = 0;
  const tx = { breedingAttempt: { updateMany: async ({ where, data }: { where: Prisma.BreedingAttemptWhereInput; data: Prisma.BreedingAttemptUpdateManyMutationInput }) => {
    writes++;
    assert.equal((where.geneticViabilitySummary as { equals: unknown }).equals, Prisma.DbNull);
    const legacyOrGrandfathered = Array.isArray(where.OR) && where.OR.some((clause) => clause.colorViabilityPolicy === policy);
    const policyMatches = where.colorViabilityPolicy === policy || legacyOrGrandfathered;
    if (where.id !== "attempt-1" || stored !== null || !policyMatches || where.colorDatasetRevision !== revision) return { count: 0 };
    stored = data.geneticViabilitySummary;
    return { count: 1 };
  } } } as unknown as Prisma.TransactionClient;
  const finalize = (summary: unknown, referenceRevision: string | null = revision) => finalizeGeneticViabilitySummary({ tx, attemptId: "attempt-1", referenceRevision, summary });
  await finalize(partial);
  assert.deepEqual(stored, partial);
  await assert.rejects(() => finalize(partial), /already finalized/);
  await assert.rejects(() => finalize(complete), /already finalized/);
  assert.deepEqual(stored, partial, "finalized result is never accumulated or replaced");
  stored = null; policy = null; revision = null;
  await finalize(grandfathered);
  assert.deepEqual(stored, grandfathered, "legacy null policy is grandfathered");
  stored = null; policy = "PROSPECTIVE"; revision = "release-1b-initial-v1";
  await assert.rejects(() => finalize(zero, "other-revision"), /mismatch/);
  await assert.rejects(() => finalize(grandfathered, null), /mismatch/);
  const before = writes;
  await assert.rejects(() => finalize({ ...zero, candidateCount: -1 }), /counts/);
  await assert.rejects(() => finalize(zero, null), /pinned revision/);
  assert.equal(writes, before, "invalid input cannot reach the persistence boundary");
  await finalize(zero);
  assert.deepEqual(stored, zero, "prospective zero loss is stored distinctly from legacy null");
  const source = readFileSync(resolve(process.cwd(), "server/services/breeding.service.ts"), "utf8");
  const createStart = source.indexOf("const createdAttempt = await tx.breedingAttempt.create");
  const createEnd = source.indexOf("if (automaticOffer)", createStart);
  assert.doesNotMatch(source.slice(createStart, createEnd), /colorViabilityPolicy|colorDatasetRevision|geneticViabilitySummary/, "creation response remains an explicit safe selection");
  const listing = source.slice(source.indexOf("async function listBreedingsForKennelSummaries"), source.indexOf("export async function listBreedingsForKennelAfterProgressResolved"));
  assert.doesNotMatch(listing, /colorViabilityPolicy|colorDatasetRevision|geneticViabilitySummary/, "player breeding summaries exclude private fields");
  console.log("Genetic viability persistence regression passed (mock transaction client).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
