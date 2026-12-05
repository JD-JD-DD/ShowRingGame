import type { Prisma } from "@prisma/client";

/** Resolve REPRESENTED from the calendar's already-loaded day-to-cluster mapping. */
export async function getRepresentedShowClusterIds(args: {
  client: Pick<Prisma.TransactionClient, "showEntry">;
  kennelId: string;
  clusters: ReadonlyArray<{ id: string; showDays: ReadonlyArray<{ id: string }> }>;
}): Promise<Set<string>> {
  const clusterIdByDayId = new Map(
    args.clusters.flatMap((cluster) => cluster.showDays.map((day) => [day.id, cluster.id] as const))
  );
  if (clusterIdByDayId.size === 0) return new Set();

  const days = await args.client.showEntry.groupBy({
    by: ["showDayId"],
    where: {
      kennelId: args.kennelId,
      showDayId: { in: [...clusterIdByDayId.keys()] },
      entryStatus: { in: ["ENTERED", "JUDGED"] },
    },
  });
  const represented = new Set<string>();
  for (const day of days) {
    const clusterId = clusterIdByDayId.get(day.showDayId);
    if (clusterId) represented.add(clusterId);
  }
  return represented;
}
