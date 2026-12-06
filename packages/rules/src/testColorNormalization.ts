import assert from "node:assert/strict";
import { normalizeVisibleEumelanin } from "../engines/colorNormalization.engine";
import type { BaseCoatPattern, ColorPhenotypeWithTickingRoaning, EumelaninPigment, WhiteSpottingState } from "../engines/colorExpression.engine";

const pigments: readonly EumelaninPigment[] = ["BLACK", "BROWN", "DILUTED_BLACK", "DILUTED_BROWN"];
const patterns: readonly BaseCoatPattern[] = ["RECESSIVE_RED", "SOLID_EUMELANIN", "DOMINANT_YELLOW", "SHADED_YELLOW", "AGOUTI", "BLACK_SADDLE", "BLACK_BACK"];
const spotting: readonly WhiteSpottingState[] = ["NONE", "MINIMAL", "IRISH", "PIEBALD", "EXTREME_WHITE"];
const fixture: ColorPhenotypeWithTickingRoaning = {
  eumelaninPigment: "BLACK", pattern: "AGOUTI", maskApplicable: false, brindleApplicable: false,
  phaeomelaninIntensity: "MEDIUM", merleExpression: "MERLE", doubleMerlePotential: false,
  harlequinApplicable: true, whiteSpotting: "NONE", tickingRoaning: "NONE",
};
for (const eumelaninPigment of pigments) for (const pattern of patterns) for (const whiteSpotting of spotting) {
  const input = Object.freeze({ ...fixture, eumelaninPigment, pattern, whiteSpotting });
  const before = JSON.stringify(input);
  const expected = pattern === "RECESSIVE_RED" || pattern === "DOMINANT_YELLOW" ? null : eumelaninPigment;
  assert.deepEqual(normalizeVisibleEumelanin(input), { visibleEumelaninPigment: expected });
  assert.deepEqual(normalizeVisibleEumelanin(input), normalizeVisibleEumelanin(input));
  assert.equal(JSON.stringify(input), before);
}
for (const eumelaninPigment of pigments) for (const maskApplicable of [false, true]) for (const brindleApplicable of [false, true]) {
  const input = { ...fixture, pattern: "DOMINANT_YELLOW" as const, eumelaninPigment, maskApplicable, brindleApplicable, whiteSpotting: "EXTREME_WHITE" as const };
  assert.deepEqual(normalizeVisibleEumelanin(input), { visibleEumelaninPigment: maskApplicable || brindleApplicable ? eumelaninPigment : null });
  assert.deepEqual(normalizeVisibleEumelanin({ ...input, pattern: "RECESSIVE_RED" }), { visibleEumelaninPigment: null });
}
assert.throws(() => normalizeVisibleEumelanin({ ...fixture, pattern: "INVALID" } as unknown as ColorPhenotypeWithTickingRoaning), /Unsupported base coat pattern/);
console.log("Visible eumelanin normalization checks passed.");
