import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Prisma, type PrismaClient } from "@prisma/client";
import { refreshShowDayCalendarCountSummary } from "../server/services/showDayCalendarCountSummary.service";
import { visibleShowResultWhere } from "../server/services/showResultsVisibility";

async function run() {
  const queries: Prisma.Sql[] = [];
  let outcome: "PUBLISHED" | "SUPERSEDED" | "MISSING" = "PUBLISHED";
  const client = { $queryRaw: async <T>(query: Prisma.Sql): Promise<T> => {
    queries.push(query);
    return [{ outcome }] as T;
  } } as unknown as PrismaClient;
  assert.equal(await refreshShowDayCalendarCountSummary({ client, showDayId: "day'parameter" }), "PUBLISHED");
  outcome = "SUPERSEDED";
  assert.equal(await refreshShowDayCalendarCountSummary({ client, showDayId: "day" }), "SUPERSEDED");
  outcome = "MISSING";
  assert.equal(await refreshShowDayCalendarCountSummary({ client, showDayId: "missing" }), "MISSING");
  await assert.rejects(refreshShowDayCalendarCountSummary({ client, showDayId: " " }), /ShowDay ID/);
  assert.equal(queries.length, 3);
  assert.deepEqual(queries[0].values, ["day'parameter"], "the ID is parameterized");
  const sql = queries[0].strings.join("?");
  assert.match(sql, /FROM "ShowEntry" e[\s\S]*e\."entryStatus" IN \('ENTERED', 'JUDGED'\)/);
  assert.match(sql, /SELECT count\(\*\)::integer FROM "ShowResult" r/);
  assert.match(sql, /LEFT JOIN "ShowJudgingBlock" b ON b\."id" = r\."judgingBlockId"/);
  assert.match(sql, /r\."showDayId" = d\."id"\s+AND \(d\."status" = 'RESULTS_PUBLISHED' OR b\."status" = 'RESULTS_PUBLISHED'\)/);
  assert.match(sql, /statement_timestamp\(\)/);
  assert.match(sql, /FROM "ShowDay" d WHERE d\."id" = \?/);
  assert.match(sql, /ON CONFLICT \("showDayId"\) DO UPDATE/);
  assert.match(sql, /existing\."calculatedAt" < EXCLUDED\."calculatedAt"/);
  assert.doesNotMatch(sql, /(?:UPDATE|DELETE FROM|INSERT INTO)\s+"(?:ShowDay|ShowEntry|ShowResult)"/);

  // Compare the live Prisma predicate with the SQL condition on representative
  // records. This checks the modeled semantics, not PostgreSQL execution.
  const resultFixtures = [
    { day: "JUDGING", block: "JUDGING" },
    { day: "JUDGING", block: "RESULTS_PUBLISHED" },
    { day: "CANCELLED", block: "RESULTS_PUBLISHED" },
    { day: "CANCELLED", block: null },
    { day: "RESULTS_PUBLISHED", block: null },
    { day: "RESULTS_PUBLISHED", block: "JUDGING" },
  ];
  const [dayRule, blockRule] = visibleShowResultWhere.OR as [
    { showDay: { status: string } },
    { judgingBlock: { is: { status: string } } },
  ];
  for (const fixture of resultFixtures) {
    const liveVisible = fixture.day === dayRule.showDay.status || fixture.block === blockRule.judgingBlock.is.status;
    const summaryVisible = fixture.day === "RESULTS_PUBLISHED" || fixture.block === "RESULTS_PUBLISHED";
    assert.equal(summaryVisible, liveVisible, JSON.stringify(fixture));
  }
  assert.equal(resultFixtures.filter((r) => r.day === "RESULTS_PUBLISHED" || r.block === "RESULTS_PUBLISHED").length, 4);
  assert.equal(resultFixtures.filter((r) => r.day === "SCHEDULED").length, 0, "zero-result day");

  // This model exercises the requested outcomes; it does not execute the SQL.
  const entries = ["ENTERED", "JUDGED", "ABSENT", "INELIGIBLE"];
  const results = ["result-1", "result-2"];
  const originalEntries = [...entries];
  const originalResults = [...results];
  let timestamp = 10;
  const stored = new Map<string, { entries: number; results: number; timestamp: number }>();
  const model = { $queryRaw: async <T>(query: Prisma.Sql): Promise<T> => {
    const id = String(query.values[0]);
    if (id === "missing") return [{ outcome: "MISSING" }] as T;
    const previous = stored.get(id);
    if (previous && previous.timestamp >= timestamp) return [{ outcome: "SUPERSEDED" }] as T;
    stored.set(id, {
      entries: id === "empty" ? 0 : entries.filter((status) => status === "ENTERED" || status === "JUDGED").length,
      results: id === "empty" ? 0 : results.length,
      timestamp,
    });
    return [{ outcome: "PUBLISHED" }] as T;
  } } as unknown as PrismaClient;
  assert.equal(await refreshShowDayCalendarCountSummary({ client: model, showDayId: "day" }), "PUBLISHED");
  assert.deepEqual(stored.get("day"), { entries: 2, results: 2, timestamp: 10 });
  timestamp = 9;
  assert.equal(await refreshShowDayCalendarCountSummary({ client: model, showDayId: "day" }), "SUPERSEDED");
  timestamp = 10;
  assert.equal(await refreshShowDayCalendarCountSummary({ client: model, showDayId: "day" }), "SUPERSEDED");
  timestamp = 11;
  assert.equal(await refreshShowDayCalendarCountSummary({ client: model, showDayId: "day" }), "PUBLISHED");
  assert.equal(stored.get("day")?.timestamp, 11);
  assert.equal(await refreshShowDayCalendarCountSummary({ client: model, showDayId: "empty" }), "PUBLISHED");
  assert.deepEqual(stored.get("empty"), { entries: 0, results: 0, timestamp: 11 });
  assert.equal(await refreshShowDayCalendarCountSummary({ client: model, showDayId: "missing" }), "MISSING");
  assert.deepEqual(entries, originalEntries);
  assert.deepEqual(results, originalResults);

  const migration = readFileSync(resolve(process.cwd(), "prisma/migrations/20261205120000_add_show_day_calendar_count_summary/migration.sql"), "utf8");
  assert.match(migration, /PRIMARY KEY \("showDayId"\)/);
  assert.match(migration, /CHECK \("qualifyingEntryCount" >= 0\)/);
  assert.match(migration, /CHECK \("resultCount" >= 0\)/);
  assert.match(migration, /TIMESTAMPTZ\(6\) NOT NULL/);
  assert.match(migration, /REFERENCES "ShowDay"\("id"\) ON DELETE CASCADE/);
  console.log("ShowDay calendar count summary source and mocked checks passed; PostgreSQL execution not tested.");
}

void run().catch((error) => { console.error(error); process.exitCode = 1; });
