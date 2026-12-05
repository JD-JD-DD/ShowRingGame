import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

export type ShowDayCalendarCountRefreshOutcome = "PUBLISHED" | "SUPERSEDED" | "MISSING";

/**
 * Refresh one day using a single PostgreSQL statement on a standalone Prisma
 * client at Read Committed. Do not pass an interactive transaction: an older
 * repeatable-read snapshot would not correspond to the statement timestamp.
 * Summary counts are derived presentation data, never mutation authority.
 */
export async function refreshShowDayCalendarCountSummary(args: {
  showDayId: string;
  client?: Pick<PrismaClient, "$queryRaw">;
}): Promise<ShowDayCalendarCountRefreshOutcome> {
  if (!args.showDayId.trim()) throw new Error("A ShowDay ID is required.");

  const rows = await (args.client ?? db).$queryRaw<{ outcome: ShowDayCalendarCountRefreshOutcome }[]>(Prisma.sql`
    WITH source AS MATERIALIZED (
      SELECT d."id" AS "showDayId",
        (SELECT count(*)::integer FROM "ShowEntry" e
          WHERE e."showDayId" = d."id" AND e."entryStatus" IN ('ENTERED', 'JUDGED')) AS "qualifyingEntryCount",
        (SELECT count(*)::integer FROM "ShowResult" r
          LEFT JOIN "ShowJudgingBlock" b ON b."id" = r."judgingBlockId"
          WHERE r."showDayId" = d."id"
            AND (d."status" = 'RESULTS_PUBLISHED' OR b."status" = 'RESULTS_PUBLISHED')) AS "resultCount",
        statement_timestamp() AS "calculatedAt"
      FROM "ShowDay" d WHERE d."id" = ${args.showDayId}
    ), published AS (
      INSERT INTO "ShowDayCalendarCountSummary" AS existing
        ("showDayId", "qualifyingEntryCount", "resultCount", "calculatedAt")
      SELECT "showDayId", "qualifyingEntryCount", "resultCount", "calculatedAt" FROM source
      ON CONFLICT ("showDayId") DO UPDATE SET
        "qualifyingEntryCount" = EXCLUDED."qualifyingEntryCount",
        "resultCount" = EXCLUDED."resultCount",
        "calculatedAt" = EXCLUDED."calculatedAt"
      WHERE existing."calculatedAt" < EXCLUDED."calculatedAt"
      RETURNING "showDayId"
    )
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM published) THEN 'PUBLISHED'
      WHEN EXISTS (SELECT 1 FROM source) THEN 'SUPERSEDED'
      ELSE 'MISSING'
    END AS "outcome"
  `);
  return rows[0].outcome;
}
