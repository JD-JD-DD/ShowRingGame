import assert from "node:assert/strict";
import { HistoricalColorRetriesExhausted, newHistoricalColorRetryMetrics, runHistoricalColorTransaction } from "../server/services/historicalColorOrchestration.service";

async function main() {
  let calls = 0, inTransaction = false; const delays: number[] = [];
  const options = { random: () => 0, sleep: async (ms: number) => { assert.equal(inTransaction, false, "backoff occurs after transaction closes"); delays.push(ms); } };
  let metrics = newHistoricalColorRetryMetrics();
  assert.equal(await runHistoricalColorTransaction(async () => { calls++; return "ok"; }, metrics, options), "ok");
  assert.equal(calls, 1); assert.equal(metrics.retryCount, 0);
  for (const failure of [{ code: "P2034" }, { code: "40001" }, { code: "40P01" }, { code: "P2010", meta: { code: "40P01" } }, { cause: { code: "40001" } }]) {
    calls = 0; metrics = newHistoricalColorRetryMetrics();
    assert.equal(await runHistoricalColorTransaction(async () => { calls++; inTransaction = true; try { if (calls === 1) throw failure; return "ok"; } finally { inTransaction = false; } }, metrics, options), "ok");
    assert.equal(calls, 2); assert.equal(metrics.retryCount, 1); assert.equal(metrics.successfulRecoveries, 1);
  }
  calls = 0; metrics = newHistoricalColorRetryMetrics(); delays.length = 0;
  await assert.rejects(() => runHistoricalColorTransaction(async () => { calls++; throw { code: "40P01" }; }, metrics, options), (error: unknown) => error instanceof HistoricalColorRetriesExhausted && error.classification === "40P01" && error.metrics.exhaustedAttempts === 3);
  assert.equal(calls, 3); assert.deepEqual(delays, [25, 50]); assert.equal(metrics.retryCount, 2); assert.equal(metrics.conflicts["40P01"], 3); assert.equal(metrics.exhaustedTransactions, 1);
  calls = 0; metrics = newHistoricalColorRetryMetrics(); delays.length = 0;
  assert.equal(await runHistoricalColorTransaction(async () => { if (++calls < 3) throw { code: "P2034" }; return "ok"; }, metrics, { random: () => 0.999, sleep: async (ms) => { delays.push(ms); } }), "ok");
  assert.deepEqual(delays, [50, 75]); assert.equal(metrics.successfulRecoveries, 1); assert.equal(metrics.conflicts.P2034, 2);
  for (const failure of [{ code: "P2002" }, { code: "P2028", cause: { code: "40P01" } }, new Error("invalid reference"), { message: "40001" }]) {
    calls = 0; metrics = newHistoricalColorRetryMetrics();
    await assert.rejects(() => runHistoricalColorTransaction(async () => { calls++; throw failure; }, metrics, options), (error: unknown) => error === failure);
    assert.equal(calls, 1); assert.equal(metrics.retryCount, 0);
  }
  console.log("Historical Color bounded retry checks passed (mock transactions).");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
