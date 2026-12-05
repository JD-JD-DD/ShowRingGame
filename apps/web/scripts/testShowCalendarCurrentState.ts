import assert from "node:assert/strict";
import { getShowCalendarDisplay } from "../lib/showCalendarDisplay";
import { getShowClusterDisplayStatus } from "../server/services/showAvailability.service";
import { buildShowCountdowns } from "../lib/showCountdowns";

const cluster = {
  id: "regular", year: 20, status: "OPEN", entryOpenEpoch: 100, entryCloseEpoch: 200, startEpoch: 250,
  showDays: [{ scheduledEpoch: 250, status: "SCHEDULED", publishedAtEpoch: null as number | null }],
};
const display = (current: { hasEntries: boolean; hasResults: boolean }, overrides: Partial<typeof cluster> = {}, currentEpoch = 150) =>
  getShowCalendarDisplay({ cluster: { ...cluster, ...overrides }, currentEpoch, current, showDetailQuery: "?dogIds=one" });

const stalePositive = display({ hasEntries: false, hasResults: false });
assert.equal(stalePositive.playerStatus, "OPEN");
assert.equal(stalePositive.clusterHref, "/shows/regular?dogIds=one");
assert.equal(stalePositive.hasCurrentResults, false);
const freshPartial = display({ hasEntries: true, hasResults: true });
assert.equal(freshPartial.playerStatus, "JUDGED");
assert.equal(freshPartial.clusterHref, "/shows/regular/results");
assert.equal(freshPartial.hasCurrentResults, true);
assert.equal(freshPartial.countdowns.rowMetaLabel, "Results available");
const empty = display({ hasEntries: false, hasResults: false }, {}, 260);
assert.equal(empty.playerStatus, "CLOSED");
const awaiting = display({ hasEntries: true, hasResults: false }, {}, 260);
assert.equal(awaiting.playerStatus, "AWAITING JUDGING");
const cancelled = display({ hasEntries: true, hasResults: true }, { status: "CANCELLED" });
assert.equal(cancelled.playerStatus, "CANCELLED");
const published = display({ hasEntries: false, hasResults: false }, {
  status: "COMPLETE", showDays: [{ scheduledEpoch: 150, status: "RESULTS_PUBLISHED", publishedAtEpoch: 150 }],
});
assert.equal(published.playerStatus, "JUDGED");
assert.equal(published.clusterHref, "/shows/regular/results");
assert.equal(published.countdowns.rowMetaLabel, "Results available");
for (const dayStatus of ["SCHEDULED", "ENTRY_OPEN", "ENTRY_LOCKED", "JUDGING", "RESULTS_PUBLISHED", "CANCELLED"]) {
  for (const clusterStatus of ["SCHEDULED", "OPEN", "CLOSED", "COMPLETE", "CANCELLED"]) {
    for (const currentEpoch of [50, 150, 210, 260]) {
      for (const entryCount of [0, 1, 100]) for (const resultCount of [0, 1, 5]) {
        const candidate = { ...cluster, status: clusterStatus, showDays: [{ ...cluster.showDays[0], status: dayStatus }] };
        const hasJudgingActivity = resultCount > 0 || dayStatus === "JUDGING" || dayStatus === "RESULTS_PUBLISHED";
        const previousStatus = getShowClusterDisplayStatus({ cluster: candidate, currentEpoch, entryCount, resultCount, hasJudgingActivity });
        const previousCountdown = buildShowCountdowns({ currentEpoch, clusterId: candidate.id, clusterStatus, displayStatus: previousStatus,
          entryOpenEpoch: candidate.entryOpenEpoch, entryCloseEpoch: candidate.entryCloseEpoch, startEpoch: candidate.startEpoch,
          resultCount, hasJudgingActivity, showDays: candidate.showDays });
        const next = getShowCalendarDisplay({ cluster: candidate, currentEpoch, showDetailQuery: "", current: { hasEntries: entryCount > 0, hasResults: resultCount > 0 } });
        assert.equal(next.playerStatus, previousStatus);
        assert.deepEqual(next.countdowns, previousCountdown);
      }
    }
  }
}
console.log("Show calendar current-state separation checks passed.");
