import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseBreedColorComplianceCsv } from "../server/services/breedColorCompliance.service";

const header = readFileSync("prisma/data/breed_color_compliance.csv", "utf8").trim();
const columns = header.split(",");
const breeds = [{ breed: "Example", breedCode2: "EX", group: "Example" }, { breed: "Other", breedCode2: "OT", group: "Example" }];
const sources = [{ sourceId: "source", title: "Fixture", authorOrOrganization: "Fixture", publicationDate: "", reference: "fixture", notes: "" }];
function row(values: Record<string, string>) { return columns.map((key) => values[key] ?? "").join(","); }
const base = { rule_id: "rule1", breed_code2: "EX", phenotype_version: "showring-color-phenotype-v1", pattern: "AGOUTI", dq_reason_code: "EXAMPLE_DQ", player_reason: "Fixture reason", source_ids: "source" };
const parse = (...rows: string[]) => parseBreedColorComplianceCsv([header, ...rows].join("\n"), breeds, sources);
assert.deepEqual(parse(), []);
assert.equal(parse(row(base))[0].conditions.pattern, "AGOUTI");
const combined = parse(row({ ...base, mask_applicable: "TRUE", visible_eumelanin_pigment: "BLACK" }));
assert.deepEqual(combined[0].conditions, { pattern: "AGOUTI", visible_eumelanin_pigment: "BLACK", mask_applicable: true });
assert.equal(parse(row({ ...base, pattern: "DOMINANT_YELLOW", visible_eumelanin_pigment: "NULL" }))[0].conditions.visible_eumelanin_pigment, null);
assert.throws(() => parse(row({ ...base, breed_code2: "ZZ" })), /breed/);
assert.throws(() => parse(row({ ...base, source_ids: "missing" })), /source/);
assert.throws(() => parse(row({ ...base, pattern: "INVALID" })), /phenotype/);
assert.throws(() => parse(row({ ...base, mask_applicable: "yes" })), /boolean/);
assert.throws(() => parse(row({ ...base, pattern: "" })), /condition/);
assert.throws(() => parse(row(base), row(base)), /duplicate rule/);
assert.throws(() => parse(row(base), row({ ...base, rule_id: "rule2", mask_applicable: "TRUE" })), /overlapping/);
assert.equal(parse(row(base), row({ ...base, rule_id: "rule2", pattern: "BLACK_BACK" })).length, 2);
assert.throws(() => parse(row(base), row({ ...base, rule_id: "rule2", breed_code2: "OT", player_reason: "Different reason" })), /conflicting DQ reason/);
assert.throws(() => parse(row({ ...base, visible_eumelanin_pigment: "NULL", merle_pattern: "MERLE" })), /incompatible/);
console.log("Breed Color compliance authoring checks passed.");
