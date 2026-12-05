import { PrismaClient } from "@prisma/client";
import { getCurrentEpoch } from "../lib/gameClock";
import { populateShowDayCalendarCountSummaries } from "../server/services/showDayCalendarCountPopulation.service";

async function main() {
  const options = process.argv.slice(2);
  const allowed = options.every((arg) => arg === "--apply" || /^--batch-size=\d+$/.test(arg));
  const batchOptions = options.filter((arg) => arg.startsWith("--batch-size="));
  if (!allowed || batchOptions.length > 1 || options.filter((arg) => arg === "--apply").length > 1) {
    throw new Error("Usage: populateShowDayCalendarCountSummaries.ts [--apply] [--batch-size=1..50]");
  }
  const databaseUrl = process.env.SHOWRING_SUMMARY_DATABASE_URL;
  if (!databaseUrl) throw new Error("SHOWRING_SUMMARY_DATABASE_URL must explicitly identify the intended database; DATABASE_URL is not used.");
  const client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const result = await populateShowDayCalendarCountSummaries({
      client, currentEpoch: getCurrentEpoch(), mode: options.includes("--apply") ? "apply" : "inspect",
      batchSize: batchOptions.length ? Number(batchOptions[0].split("=")[1]) : undefined,
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.failedRefreshes > 0) process.exitCode = 1;
  } finally {
    await client.$disconnect();
  }
}

void main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
