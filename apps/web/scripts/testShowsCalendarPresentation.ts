import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const page = readFileSync(resolve(process.cwd(), "app/shows/page.tsx"), "utf8");
assert.doesNotMatch(page, /showEntries:\s*\{\s*where:/);
assert.doesNotMatch(page, /entryActivity|\{entryCount\} invitation/);
assert.doesNotMatch(page, /Entry activity is shown by Enter button color intensity/);
assert.match(page, /className="theme-secondary-button rounded-lg border px-2\.5 py-1 text-xs font-semibold transition"/);
assert.doesNotMatch(page, /clusterResultCount|_count|displayedResultCount/);
assert.equal((page.match(/Results available/g) ?? []).length, 2, "regular and invitational cards show availability");
assert.match(page, /href=\{clusterHref\}/);
assert.match(page, /href=\{`\/shows\/\$\{cluster\.id\}\/results`\}/);
assert.match(page, /showEntries: \{ some:/);
assert.match(page, /showResults: \{ some: visibleShowResultWhere \}/);
const job = readFileSync(resolve(process.cwd(), "server/services/publishShowResultsJob.service.ts"), "utf8");
assert.doesNotMatch(job, /calendar.*summary/i);
console.log("Shows calendar presentation checks passed.");
