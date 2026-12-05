import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";

import {
  lockShowDaysInTransaction,
  normalizeShowDayIdsForLocking,
} from "../server/services/showDayLock.service";

async function run(): Promise<void> {
  assert.deepEqual(
    normalizeShowDayIdsForLocking(["day-b", "day-a", "day-b"]),
    ["day-a", "day-b"],
    "multi-day locking de-duplicates and uses deterministic lexical ordering"
  );
  assert.throws(
    () => normalizeShowDayIdsForLocking(["day-a", " "]),
    /non-empty string/,
    "empty ShowDay IDs cannot silently bypass the lock contract"
  );

  const queries: Prisma.Sql[] = [];
  const tx = {
    $queryRaw: async <T>(query: Prisma.Sql): Promise<T> => {
      queries.push(query);
      return [
        { id: "day-a", status: "ENTRY_LOCKED" },
        { id: "day-b", status: "RESULTS_PUBLISHED" },
        { id: "day-c", status: "CANCELLED" },
      ] as T;
    },
  } as unknown as Prisma.TransactionClient;

  const states = await lockShowDaysInTransaction(tx, ["day-b", "missing", "day-a", "day-c", "day-b"]);

  assert.deepEqual(states, [
    { kind: "UNFINISHED", showDayId: "day-a", status: "ENTRY_LOCKED" },
    { kind: "RESULTS_PUBLISHED", showDayId: "day-b", status: "RESULTS_PUBLISHED" },
    { kind: "UNFINISHED", showDayId: "day-c", status: "CANCELLED" },
    { kind: "MISSING", showDayId: "missing" },
  ]);
  assert.equal(queries.length, 1, "the helper uses the caller transaction once");
  assert.match(queries[0].strings.join(" "), /SELECT "id", "status"/);
  assert.match(queries[0].strings.join(" "), /ORDER BY "id"/);
  assert.match(queries[0].strings.join(" "), /FOR UPDATE/);
  assert.deepEqual(
    queries[0].values,
    ["day-a", "day-b", "day-c", "missing"],
    "Prisma parameterizes the normalized IDs rather than interpolating them into SQL"
  );

  const noLockQueries: Prisma.Sql[] = [];
  const emptyTx = {
    $queryRaw: async <T>(query: Prisma.Sql): Promise<T> => {
      noLockQueries.push(query);
      return [] as T;
    },
  } as unknown as Prisma.TransactionClient;
  assert.deepEqual(await lockShowDaysInTransaction(emptyTx, []), []);
  assert.equal(noLockQueries.length, 0, "an empty set does not issue a broad lock query");

  console.log("ShowDay transaction-lock helper regression checks passed.");
}

void run();
