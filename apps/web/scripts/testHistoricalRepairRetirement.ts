import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd().endsWith("apps\\web") || process.cwd().endsWith("apps/web")
  ? resolve(process.cwd(), "../..") : process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const year11 = read("apps/web/scripts/repair-year-11-invitational.ts");
const year11Entry = year11.slice(year11.indexOf("// Retain the former implementation"));
assert.match(year11Entry, /void main;/);
assert.doesNotMatch(year11Entry, /\bmain\s*\(/);
assert.match(year11Entry, /historical repair execution is retired/);
assert.match(year11Entry, /process\.exitCode = 1/);
assert.ok(year11.indexOf("new PrismaClient()") > year11.indexOf("async function main()"));

const year13 = read("apps/web/server/services/year13RegularShowRepair.service.ts");
const execute = year13.slice(year13.indexOf("export async function executeYear13RegularShowRepair"));
assert.match(execute, /throw new Error\(YEAR_13_REPAIR_RETIRED_MESSAGE\)/);
assert.doesNotMatch(execute, /\$transaction/);
assert.match(year13, /export async function getYear13RegularShowRepairPlan/);

const year15 = read("apps/web/scripts/repairYear15Schedule.ts");
assert.match(year15, /if \(apply\) throw new Error\("Year 15 apply mode is intentionally unavailable/);
assert.ok(year15.indexOf("if (apply) throw") < year15.indexOf("new Client("));
console.log("Historical repair retirement checks passed.");
