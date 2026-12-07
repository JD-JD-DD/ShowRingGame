import { formatShowAwardLabels } from "@/lib/showAwards";

/** Only the persisted DQ outcome determines this public label. */
export function formatShowResultLabel(isDisqualified: boolean, awardCodes: string[], fallback: string): string {
  return isDisqualified ? "DQ" : formatShowAwardLabels(awardCodes) || fallback;
}

/** DQs are noncompetitive: never compare their stored scores or ranks. */
export function compareCompetitiveResults(
  a: { dqCode: string | null; finalRank: number | null; finalScore: number },
  b: { dqCode: string | null; finalRank: number | null; finalScore: number },
): number {
  const aDq = a.dqCode !== null;
  const bDq = b.dqCode !== null;
  if (aDq !== bDq) return aDq ? 1 : -1;
  if (aDq) return 0;
  const rank = (a.finalRank ?? Number.POSITIVE_INFINITY) - (b.finalRank ?? Number.POSITIVE_INFINITY);
  return (Number.isNaN(rank) ? 0 : rank) || b.finalScore - a.finalScore;
}
