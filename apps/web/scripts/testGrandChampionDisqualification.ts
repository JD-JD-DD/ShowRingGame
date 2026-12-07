import assert from "node:assert/strict";
import { calculateGrandChampionCompetitionCounts } from "@showring/rules";
import { buildGrandChampionCompetitionSnapshot, processGrandChampionCreditsForShowDay } from "../server/services/grandChampion.service";

const dog = (id: string, sex: "M" | "F", dqCode: string | null, champion = true) => ({
  dogId: id, breedCode2: "TST", dqCode,
  dog: { id, sex, visibleTitlePrefix: champion ? "CH" : null, visibleTitleSuffix: null, titleProgress: champion ? { currentTitleCode: "CH" } : null },
});
const award = (code: string, id: string, count: number | null = null) => ({
  id: `${code}-${id}`, showDayId: "day", dogId: id, breedCode2: "TST", judgeId: "judge",
  awardCode: code, awardGroup: code === "WD" || code === "WB" ? "WINNERS" : "BREED", dogsInCompetition: count,
});

async function run(results: ReturnType<typeof dog>[], awards: ReturnType<typeof award>[], published = false) {
  let queried = false;
  const created: any[] = [];
  const client = {
    showDay: { findUnique: async () => ({ status: published ? "RESULTS_PUBLISHED" : "JUDGING", cluster: { year: 16, district: 1 } }) },
    showResult: { findMany: async (args: any) => {
      queried = true;
      assert.deepEqual(args.where, { showDayId: "day", dqCode: null });
      return results.filter((r) => r.dqCode === null);
    } },
    showAward: { findMany: async () => awards },
    dogGrandChampionCredit: {
      findMany: async (args: any) => published && args.where.showDayId ? [{ dogId: "historical" }] : [],
      createMany: async ({ data }: any) => { created.push(...data); },
      upsert: async () => { throw new Error("Unexpected credit overwrite"); },
    },
    dogTitleProgress: { findMany: async () => [], createMany: async () => ({ count: 0 }) },
    dog: { findMany: async () => [] },
  };
  const output = await processGrandChampionCreditsForShowDay({ tx: client as never, showDayId: "day", currentEpoch: 1 });
  return { output, created, queried };
}

async function main() {
  const bob = dog("bob", "M", null), male = dog("male", "M", null), female = dog("female", "F", null);
  const dqMale = dog("dqMale", "M", "COLOR"), dqFemale = dog("dqFemale", "F", "COLOR");
  const awards = [award("BOB", "bob")];
  const mixed = await run([bob, male, female, dqMale, dqFemale], awards);
  const baseline = await run([bob, male, female], awards);
  assert.deepEqual(mixed.created, baseline.created, "DQ champions cannot change points, major status or defeat facts");
  assert.ok(mixed.created.length > 0, "fixture produces a competitive credit");
  assert.equal(mixed.created[0].competitionCount, 3);
  assert.equal(mixed.created[0].bobSameSexComparisonCount, 2);
  assert.equal(mixed.created[0].qualifyingChampionOpponentCount, 2);
  assert.ok(mixed.created.every((credit) => !credit.dogId.startsWith("dq")));
  const sole = await run([bob, dqMale, dqFemale], awards);
  assert.equal(sole.created.length, 0, "DQ champions cannot create competition or defeat credit for a sole champion");
  assert.equal((await run([dqMale], [award("BOB", "dqMale")])).created.length, 0, "DQ award recipient cannot receive credit");
  assert.equal((await run([dqMale, dqFemale], [])).created.length, 0, "all-DQ field produces no credits");

  // WD/WB counts are persisted from Stage 16E.1's already-filtered breed judging.
  const snapshot = buildGrandChampionCompetitionSnapshot({ breedCode2: "TST", results: [bob, male, female, dog("wd", "M", null, false), dog("wb", "F", null, false)], awards: [award("BOB", "bob"), award("WD", "wd", 1), award("WB", "wb", 1)] });
  const counted = calculateGrandChampionCompetitionCounts(snapshot)[0];
  assert.deepEqual(snapshot.regularCompetitorCounts, { M: 1, F: 1 });
  assert.equal(counted.competitionCount, 5);
  const historical = await run([], [], true);
  assert.equal(historical.queried, false, "published credits bypass current result filtering");
  assert.deepEqual(historical.output.dogIds, ["historical"]);
  console.log("Grand Champion persisted DQ exclusion checks passed.");
}
void main();
