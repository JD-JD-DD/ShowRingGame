import { strict as assert } from "node:assert";
import { performance } from "node:perf_hooks";

// Replace the module export only in this standalone process, before loading
// Community. Production requests continue to import the real service.
const prestigePath = require.resolve("@/server/services/kennelPrestige.service");
const prestige = require(prestigePath) as typeof import("@/server/services/kennelPrestige.service");
const originalSummaries = prestige.getKennelPrestigeSummaries;
let bypass = false;
let calls = 0;
require.cache[prestigePath]!.exports = {
  ...prestige,
  getKennelPrestigeSummaries: async (...args: Parameters<typeof originalSummaries>) => {
    calls++;
    return bypass ? new Map() : originalSummaries(...args);
  },
};
const { getCommunityOverview } = require("@/server/services/bulletin.service") as typeof import("@/server/services/bulletin.service");
const { db } = require("@/lib/db") as typeof import("@/lib/db");

type Overview = Awaited<ReturnType<typeof getCommunityOverview>>;
function withoutPrestige(value: Overview) {
  return {
    ...value,
    categories: value.categories.map((category) => ({
      ...category,
      latestThread: category.latestThread ? { ...category.latestThread, badges: null } : null,
    })),
    recentTopics: value.recentTopics.map((topic) => ({ ...topic, badges: null })),
  };
}

async function main() {
  const samples: Array<{ mode: string; durationMs: number; authors: number; payloadBytes: number; prestige: unknown }> = [];
  let baseline: ReturnType<typeof withoutPrestige> | undefined;
  const originalInfo = console.info;
  try {
    for (let i = 0; i < 3; i++) {
      for (const mode of ["enabled", "bypassed"] as const) {
        bypass = mode === "bypassed";
        calls = 0;
        let prestigeLog: unknown;
        console.info = (...args: unknown[]) => {
          const details = args[1] as { route?: string } | undefined;
          if (details?.route === "service:kennelPrestige.summaries") prestigeLog = details;
        };
        const start = performance.now();
        const overview = await getCommunityOverview({ recentTopicTake: 8 });
        const durationMs = performance.now() - start;
        assert.equal(calls, 1, "each overview reaches the controlled prestige seam");
        if (!bypass) assert.ok(prestigeLog, "canonical prestige instrumentation must run");
        else assert.equal(prestigeLog, undefined, "bypass must avoid canonical calculation");
        const normalized = withoutPrestige(overview);
        if (baseline) assert.deepEqual(normalized, baseline, "all non-prestige output must remain identical");
        else baseline = normalized;
        const topics = [...overview.recentTopics, ...overview.categories.flatMap((c) => c.latestThread ? [c.latestThread] : [])];
        if (bypass) for (const topic of topics) assert.deepEqual(topic.badges, { prestigeScore: 0, prestigeRank: "New Kennel" });
        samples.push({ mode, durationMs, authors: new Set(topics.map((t) => t.kennel.id)).size, payloadBytes: Buffer.byteLength(JSON.stringify(overview)), prestige: prestigeLog ?? null });
      }
    }
  } finally {
    console.info = originalInfo;
    await db.$disconnect();
  }
  const median = (mode: string) => samples.filter((s) => s.mode === mode).map((s) => s.durationMs).sort((a, b) => a - b)[1];
  const enabled = median("enabled");
  const bypassed = median("bypassed");
  console.log(JSON.stringify({ samples, medianEnabledMs: enabled, medianBypassedMs: bypassed, differenceMs: enabled - bypassed, differencePercent: (enabled - bypassed) / enabled * 100, parity: "passed" }, null, 2));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
