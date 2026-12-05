import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";

const root = process.cwd().endsWith("apps\\web") || process.cwd().endsWith("apps/web")
  ? resolve(process.cwd(), "../..") : process.cwd();
const source = (file: string) => readFileSync(resolve(root, "apps/web/server/services", file), "utf8");
const lifecycle = source("lifecycle.service.ts");
const closure = source("accountClosure.service.ts");
const mortality = lifecycle.slice(lifecycle.indexOf("await client.showEntry.updateMany({"), lifecycle.indexOf("const returnServiceContracts", lifecycle.indexOf("await client.showEntry.updateMany({")));
const selection = closure.slice(closure.indexOf("tx.showEntry.findMany({"), closure.indexOf("select: { id: true }", closure.indexOf("tx.showEntry.findMany({")));
const update = closure.slice(closure.indexOf("await tx.showEntry.updateMany({"), closure.indexOf("if (activeDogIds.length", closure.indexOf("await tx.showEntry.updateMany({")));

assert.match(mortality, /dogId,\s*entryStatus: "ENTERED"/);
assert.match(mortality, /status: \{ not: "RESULTS_PUBLISHED" \}/);
assert.match(mortality, /scheduledEpoch:\s*\{\s*gte: deathEpoch/);
assert.match(mortality, /entryStatus: "INELIGIBLE"/);
for (const predicate of [selection, update]) {
  assert.match(predicate, /dogId: \{ in: ownedDogIds \}/);
  assert.match(predicate, /entryStatus: "ENTERED"/);
  assert.match(predicate, /showResult: null/);
  assert.match(predicate, /scheduledEpoch: \{ gte: currentEpoch \}/);
  assert.match(predicate, /status: \{ not: "RESULTS_PUBLISHED" \}/);
}
assert.match(update, /id: \{ in: futureEntries\.map/);
assert.match(update, /entryStatus: "INELIGIBLE", absenceReason: null/);
async function checkClosure() {
  const entries = [
    { id: "published", dogId: "dog", entryStatus: "ENTERED", showResult: null, showDay: { status: "RESULTS_PUBLISHED", scheduledEpoch: Number.MAX_SAFE_INTEGER } },
    { id: "unfinished", dogId: "dog", entryStatus: "ENTERED", showResult: null, showDay: { status: "ENTRY_OPEN", scheduledEpoch: Number.MAX_SAFE_INTEGER } },
    { id: "changed", dogId: "dog", entryStatus: "ENTERED", showResult: null, showDay: { status: "ENTRY_OPEN", scheduledEpoch: Number.MAX_SAFE_INTEGER } },
  ];
  const matches = (entry: typeof entries[number], where: {
    id?: { in: string[] }; dogId: { in: string[] }; entryStatus: string;
    showResult: null; showDay: { scheduledEpoch: { gte: number }; status: { not: string } };
  }) => (!where.id || where.id.in.includes(entry.id)) && where.dogId.in.includes(entry.dogId)
    && entry.entryStatus === where.entryStatus && entry.showResult === where.showResult
    && entry.showDay.scheduledEpoch >= where.showDay.scheduledEpoch.gte
    && entry.showDay.status !== where.showDay.status.not;
  const tx = {
    kennel: { findUnique: async () => ({ id: "kennel", userId: "user", isNpc: false, name: "Closed Kennel", slug: "closed-kennel-kennel", moderationStatus: "CLOSED" }) },
    user: { findUnique: async () => ({ id: "user", moderationStatus: "BANNED" }) },
    moderationAudit: { findFirst: async () => ({ id: "audit" }) },
    dog: { findMany: async (query: { select: { lifecycleState?: boolean } }) => query.select.lifecycleState ? [{ id: "dog", lifecycleState: "RETIRED", kennelRunId: null }] : [] },
    dogListing: { findMany: async () => [] },
    showEntry: {
      findMany: async ({ where }: { where: Parameters<typeof matches>[1] }) => {
        const selected = entries.filter((entry) => matches(entry, where)).map(({ id }) => ({ id }));
        entries[2].showDay.status = "RESULTS_PUBLISHED";
        return selected;
      },
      updateMany: async ({ where }: { where: Parameters<typeof matches>[1] }) => {
        const selected = entries.filter((entry) => matches(entry, where));
        for (const entry of selected) entry.entryStatus = "INELIGIBLE";
        return { count: selected.length };
      },
    },
  };
  globalThis.__prisma = { $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) } as unknown as PrismaClient;
  const { closeUserAccountForKennel } = await import("../server/services/accountClosure.service");
  await closeUserAccountForKennel({ kennelId: "kennel", userId: "user", reason: "test", moderatedBy: "test" });
  assert.deepEqual(entries.map(({ entryStatus }) => entryStatus), ["ENTERED", "INELIGIBLE", "ENTERED"]);
  console.log("Historical ShowEntry protection checks passed.");
}

void checkClosure().catch((error) => { console.error(error); process.exitCode = 1; });
