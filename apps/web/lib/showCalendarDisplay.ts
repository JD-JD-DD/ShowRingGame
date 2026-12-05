import { buildShowCountdowns } from "@/lib/showCountdowns";
import { getShowClusterDisplayStatus } from "@/server/services/showAvailability.service";

type CalendarCluster = {
  id: string; year: number; status: string;
  entryOpenEpoch: number; entryCloseEpoch: number; startEpoch: number;
  showDays: Array<{ scheduledEpoch: number; status: string; publishedAtEpoch: number | null }>;
};

export function getShowCalendarResultLabel(hasCurrentResults: boolean, informationalResultCount: number): string | null {
  if (!hasCurrentResults) return null;
  return informationalResultCount > 0
    ? `${informationalResultCount} result${informationalResultCount === 1 ? "" : "s"}`
    : "Results available";
}

/** Current existence signals must come from live data, never prepared counts. */
export function getShowCalendarDisplay(args: {
  cluster: CalendarCluster;
  currentEpoch: number;
  showDetailQuery: string;
  current: { hasEntries: boolean; hasResults: boolean };
  informational: { entryCount: number; resultCount: number };
}) {
  const { cluster, current, currentEpoch } = args;
  const hasJudgingActivity = current.hasResults || cluster.showDays.some(
    (day) => day.status === "JUDGING" || day.status === "RESULTS_PUBLISHED"
  );
  // These canonical helpers currently accept numeric inputs but use only >0
  // or ===0. Supply live existence signals, not informational counts.
  const playerStatus = getShowClusterDisplayStatus({
    cluster, currentEpoch, hasJudgingActivity,
    entryCount: Number(current.hasEntries), resultCount: Number(current.hasResults),
  });
  const countdowns = buildShowCountdowns({
    currentEpoch, clusterId: cluster.id, clusterStatus: cluster.status,
    displayStatus: playerStatus, entryOpenEpoch: cluster.entryOpenEpoch,
    entryCloseEpoch: cluster.entryCloseEpoch, startEpoch: cluster.startEpoch,
    resultCount: Number(current.hasResults), hasJudgingActivity, showDays: cluster.showDays,
  });
  const canEnterShow = playerStatus === "OPEN";
  return {
    ...args.informational,
    hasCurrentResults: current.hasResults,
    hasJudgingActivity, playerStatus, countdowns, canEnterShow,
    clusterHref: canEnterShow ? `/shows/${cluster.id}${args.showDetailQuery}` : `/shows/${cluster.id}/results`,
  };
}
