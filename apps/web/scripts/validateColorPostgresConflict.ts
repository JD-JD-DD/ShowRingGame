/** Private advisory locks only; both connections always roll back. */
import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { Client } from "pg";
import { newHistoricalColorRetryMetrics, runHistoricalColorTransaction } from "../server/services/historicalColorOrchestration.service";

async function main() {
  if (process.argv.slice(2).join(" ") !== "--authorized-readonly-locks") throw new Error("Explicit --authorized-readonly-locks is required.");
  const metrics = newHistoricalColorRetryMetrics(); let attempts = 0, freshConnections = 0;
  await runHistoricalColorTransaction(async () => {
    attempts++; const a = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000 });
    const b = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000 });
    try {
      await Promise.all([a.connect(), b.connect()]); freshConnections += 2;
      for (const client of [a, b]) { await client.query("BEGIN"); await client.query("SET LOCAL statement_timeout='5s'"); await client.query("SET LOCAL lock_timeout='4s'"); }
      if (attempts > 1) { await a.query("SELECT 1"); return; }
      const key = randomInt(1, 2_147_483_647);
      await a.query("SELECT pg_advisory_xact_lock($1::int,1)", [key]); await b.query("SELECT pg_advisory_xact_lock($1::int,2)", [key]);
      const wait = async (client: Client, n: number) => { try { await client.query("SELECT pg_advisory_xact_lock($1::int,$2::int)", [key, n]); return null; } catch (error) { await client.query("ROLLBACK"); return error; } };
      const failures = (await Promise.all([wait(a, 2), wait(b, 1)])).filter(Boolean);
      assert.equal(failures.length, 1); assert.equal((failures[0] as { code: string }).code, "40P01");
      throw failures[0];
    } finally {
      await Promise.allSettled([a.query("ROLLBACK"), b.query("ROLLBACK")]);
      await Promise.allSettled([a.end(), b.end()]);
    }
  }, metrics);
  assert.equal(attempts, 2); assert.equal(freshConnections, 4); assert.equal(metrics.retryCount, 1); assert.equal(metrics.conflicts["40P01"], 1); assert.equal(metrics.successfulRecoveries, 1);
  console.log(JSON.stringify({ actualDeadlock: "40P01", attempts, freshConnections, retries: metrics.retryCount, successfulRecoveries: metrics.successfulRecoveries, persistentWrites: false }));
}
main().catch((error) => { console.error("Private PostgreSQL conflict validation failed:", error instanceof Error ? error.name : "database error"); process.exitCode = 1; });
