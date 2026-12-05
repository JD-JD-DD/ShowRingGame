import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { getRepresentedShowClusterIds } from "../server/services/showCalendarBadge.service";

async function run() {
  const entries = [
    { kennelId: "mine", showDayId: "a1", entryStatus: "ENTERED" },
    { kennelId: "mine", showDayId: "a1", entryStatus: "JUDGED" },
    { kennelId: "mine", showDayId: "a2", entryStatus: "JUDGED" },
    { kennelId: "mine", showDayId: "b1", entryStatus: "INELIGIBLE" },
    { kennelId: "other", showDayId: "b1", entryStatus: "ENTERED" },
    { kennelId: "mine", showDayId: "outside", entryStatus: "ENTERED" },
  ];
  let entryQueries = 0;
  const client = { showEntry: { groupBy: async (query: {
    by: string[]; where: { kennelId: string; showDayId: { in: string[] }; entryStatus: { in: string[] } };
  }) => {
    entryQueries += 1;
    assert.deepEqual(query.by, ["showDayId"]);
    assert.deepEqual(query.where.entryStatus.in, ["ENTERED", "JUDGED"]);
    const filtered = entries.filter((entry) => entry.kennelId === query.where.kennelId
      && query.where.showDayId.in.includes(entry.showDayId)
      && query.where.entryStatus.in.includes(entry.entryStatus));
    return [...new Set(filtered.map((entry) => entry.showDayId))].map((showDayId) => ({ showDayId }));
  } } } as unknown as PrismaClient;
  const clusters = [
    { id: "a", showDays: [{ id: "a1" }, { id: "a2" }] },
    { id: "b", showDays: [{ id: "b1" }] },
    { id: "empty", showDays: [] },
  ];
  assert.deepEqual([...await getRepresentedShowClusterIds({ client, kennelId: "mine", clusters })], ["a"]);
  assert.deepEqual([...await getRepresentedShowClusterIds({ client, kennelId: "other", clusters })], ["b"]);
  assert.equal((await getRepresentedShowClusterIds({ client, kennelId: "mine", clusters: [] })).size, 0);
  assert.equal(entryQueries, 2, "empty calendars issue no entry query");

  const claims = [
    { kennelId: "mine", serviceType: "CLUB_STEWARDING", showClusterId: "a", status: "CLAIMED" },
    { kennelId: "mine", serviceType: "CLUB_STEWARDING", showClusterId: "b", status: "COMPLETED" },
    { kennelId: "mine", serviceType: "CLUB_STEWARDING", showClusterId: "empty", status: "CANCELLED" },
    { kennelId: "other", serviceType: "CLUB_STEWARDING", showClusterId: "empty", status: "CLAIMED" },
    { kennelId: "mine", serviceType: "CLUB_STEWARDING", showClusterId: "outside", status: "CLAIMED" },
  ];
  globalThis.__prisma = { kennelServiceClaim: { findMany: async ({ where }: { where: {
    kennelId: string; serviceType: string; showClusterId: { in: string[] }; status: { in: string[] };
  } }) => claims.filter((claim) => claim.kennelId === where.kennelId && claim.serviceType === where.serviceType
    && where.showClusterId.in.includes(claim.showClusterId) && where.status.in.includes(claim.status))
    .map(({ showClusterId }) => ({ showClusterId })) } } as unknown as PrismaClient;
  const { getClubStewardingClaimedClusterIds } = await import("../server/services/kennelService.service");
  assert.deepEqual([...await getClubStewardingClaimedClusterIds({ kennelId: "mine", showClusterIds: clusters.map((cluster) => cluster.id) })], ["a", "b"]);
  const page = readFileSync(resolve(process.cwd(), "app/shows/page.tsx"), "utf8");
  assert.match(page, /currentKennel\s*\? Promise\.all/);
  assert.match(page, /representedBadgeQueryMs/);
  assert.match(page, /stewardingBadgeQueryMs/);
  console.log("Shows calendar badge parity checks passed.");
}

void run().catch((error) => { console.error(error); process.exitCode = 1; });
