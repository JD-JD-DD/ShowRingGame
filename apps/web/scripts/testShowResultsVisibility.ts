import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { visibleShowAwardWhere, visibleShowBlockWhere, visibleShowResultWhere } from "../server/services/showResultsVisibility";
import { getShowCalendarResultLabel } from "../lib/showCalendarDisplay";

// Evaluate the small subset of Prisma predicates used by these visibility rules.
function matches(value: unknown, condition: unknown): boolean {
  if (condition === null || typeof condition !== "object") return value === condition;
  const object = condition as Record<string, unknown>;
  if ("OR" in object) return (object.OR as unknown[]).some((part) => matches(value, part));
  if ("is" in object) return value !== null && matches(value, object.is);
  if ("notIn" in object) return !(object.notIn as unknown[]).includes(value);
  return value !== null && typeof value === "object" && Object.entries(object).every(([key, part]) =>
    matches((value as Record<string, unknown>)[key], part));
}

const day = (status: string) => ({ status });
const block = (status: string) => ({ status });
const result = (dayStatus: string, blockStatus: string | null) => ({
  showDay: day(dayStatus), judgingBlock: blockStatus === null ? null : block(blockStatus),
});
assert.equal(matches(result("JUDGING", "JUDGING"), visibleShowResultWhere), false, "stored unpublished result");
assert.equal(matches(result("JUDGING", "RESULTS_PUBLISHED"), visibleShowResultWhere), true, "partial block publication");
assert.equal(matches(result("RESULTS_PUBLISHED", null), visibleShowResultWhere), true, "legacy result on finalized day");
assert.equal(matches(result("JUDGING", null), visibleShowResultWhere), false);
assert.equal(matches(result("CANCELLED", "JUDGING"), visibleShowResultWhere), false);
assert.equal(matches(result("CANCELLED", "RESULTS_PUBLISHED"), visibleShowResultWhere), true, "previously published block remains visible");
assert.equal(matches({ ...block("JUDGING"), showDay: day("JUDGING") }, visibleShowBlockWhere), false);
assert.equal(matches({ ...block("RESULTS_PUBLISHED"), showDay: day("JUDGING") }, visibleShowBlockWhere), true);
assert.equal(matches({ ...block("JUDGING"), showDay: day("RESULTS_PUBLISHED") }, visibleShowBlockWhere), true);
for (const awardGroup of ["GROUP", "BEST_IN_SHOW"]) {
  assert.equal(matches({ ...result("JUDGING", "RESULTS_PUBLISHED"), awardGroup }, visibleShowAwardWhere), false);
  assert.equal(matches({ ...result("RESULTS_PUBLISHED", null), awardGroup }, visibleShowAwardWhere), true);
}
assert.equal(matches({ ...result("JUDGING", "RESULTS_PUBLISHED"), awardGroup: "BREED" }, visibleShowAwardWhere), true);
assert.equal(matches({ ...result("JUDGING", "JUDGING"), awardGroup: "BREED" }, visibleShowAwardWhere), false);
assert.equal([].some((item) => matches(item, visibleShowResultWhere)), false, "empty and published-zero days have no result rows");
assert.equal(getShowCalendarResultLabel(false, 500), null, "stale count cannot make results available");
assert.equal(getShowCalendarResultLabel(true, 0), "Results available", "stale zero does not hide published partial results");

const root = process.cwd();
const calendar = readFileSync(join(root, "app/shows/page.tsx"), "utf8");
const index = readFileSync(join(root, "app/shows/[showId]/results/page.tsx"), "utf8");
const breed = readFileSync(join(root, "app/shows/[showId]/results/[breedCode2]/page.tsx"), "utf8");
assert.match(calendar, /showResults: \{ some: visibleShowResultWhere \}/);
assert.match(calendar, /hasResults: cluster\.showDays\.some\(\(day\) => visibleResultDayIds\.has\(day\.id\)\)/);
assert.match(index, /where: visibleShowBlockWhere/);
assert.match(index, /showDay: \{ status: "RESULTS_PUBLISHED" \}/);
assert.match(breed, /breedCode2: normalizedBreedCode, \.\.\.visibleShowBlockWhere/);
assert.match(breed, /showResult: \{\s*where: visibleShowResultWhere/);
assert.match(breed, /showResults: \{\s*where: visibleShowResultWhere/);
assert.equal((breed.match(/where: visibleShowAwardWhere/g) ?? []).length, 2);
console.log("Show results visibility checks passed.");
