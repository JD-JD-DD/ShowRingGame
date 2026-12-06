import assert from "node:assert/strict";
import { describeColor, type ColorTerminologyContext } from "../engines/colorTerminology.engine";
import { identifyColor } from "../engines/colorIdentification.engine";
import { COLOR_PHENOTYPE_V1, normalizeColorPhenotype, type NormalizedColorPhenotypeV1 } from "../engines/colorNormalization.engine";
import type { ColorPhenotypeWithTickingRoaning } from "../engines/colorExpression.engine";

const phenotype: NormalizedColorPhenotypeV1 = { version: COLOR_PHENOTYPE_V1, visibleEumelaninPigment: "BLACK", pattern: "AGOUTI", phaeomelaninIntensity: "MEDIUM", maskApplicable: false, brindleApplicable: false, merlePattern: "NONE", merleDepigmentation: "NONE", whiteSpotting: "NONE", tickingRoaning: "NONE" };
const empty: ColorTerminologyContext = { namesByColorId: {} };
const id = identifyColor(phenotype);
const other = { ...phenotype, whiteSpotting: "IRISH" as const };
const first: ColorTerminologyContext = { namesByColorId: { [id]: "Example name", [identifyColor(other)]: "Example name" } };
const second: ColorTerminologyContext = { namesByColorId: { [id]: "Another name" } };
assert.equal(describeColor(phenotype, first), "Example name");
assert.equal(describeColor(phenotype, second), "Another name");
assert.equal(describeColor(other, first), "Example name");
assert.notEqual(identifyColor(other), id);

const examples = [
  [{ ...phenotype, pattern: "RECESSIVE_RED", visibleEumelaninPigment: null }, "Red coat, medium red-yellow pigment intensity"],
  [{ ...phenotype, pattern: "SOLID_EUMELANIN", phaeomelaninIntensity: null }, "Solid black"],
  [{ ...phenotype, pattern: "DOMINANT_YELLOW", visibleEumelaninPigment: null }, "Yellow coat, medium red-yellow pigment intensity"],
  [{ ...phenotype, pattern: "SHADED_YELLOW" }, "Shaded yellow coat with black pigment, medium red-yellow pigment intensity"],
  [phenotype, "Agouti coat with black pigment, medium red-yellow pigment intensity"],
  [{ ...phenotype, pattern: "BLACK_SADDLE", visibleEumelaninPigment: "BROWN" }, "Saddle pattern with brown pigment, medium red-yellow pigment intensity"],
  [{ ...phenotype, pattern: "BLACK_BACK", visibleEumelaninPigment: "DILUTED_BROWN" }, "Back and tan-point pattern with diluted brown pigment, medium red-yellow pigment intensity"],
] as const;
for (const [value, expected] of examples) assert.equal(describeColor(value, empty), expected);
const modifiers: NormalizedColorPhenotypeV1 = { ...phenotype, visibleEumelaninPigment: "DILUTED_BLACK", maskApplicable: true, brindleApplicable: true, merlePattern: "HARLEQUIN", merleDepigmentation: "HARLEQUIN_PATTERN", whiteSpotting: "IRISH", tickingRoaning: "ROANING" };
assert.equal(describeColor(modifiers, empty), "Agouti coat with diluted black pigment, medium red-yellow pigment intensity, mask, brindle, harlequin pattern, Irish spotting, roaning");
assert.match(describeColor({ ...modifiers, merlePattern: "MERLE", merleDepigmentation: "EXTENSIVE_WHITE", whiteSpotting: "PIEBALD", tickingRoaning: "TICKING" }, empty), /merle pattern, extensive white depigmentation, piebald spotting, ticking/);
for (const value of ["MINIMAL", "EXTREME_WHITE"] as const) assert.ok(describeColor({ ...phenotype, whiteSpotting: value }, empty).includes(value === "MINIMAL" ? "minimal white spotting" : "extreme white spotting"));

const hiddenExpression: ColorPhenotypeWithTickingRoaning = { eumelaninPigment: "DILUTED_BROWN", pattern: "RECESSIVE_RED", maskApplicable: false, brindleApplicable: false, phaeomelaninIntensity: "MEDIUM", merleExpression: "NONE", doubleMerlePotential: false, harlequinApplicable: false, whiteSpotting: "NONE", tickingRoaning: "NONE" };
const hiddenDescription = describeColor(normalizeColorPhenotype(hiddenExpression), empty);
assert.equal(hiddenDescription, "Red coat, medium red-yellow pigment intensity");
assert.doesNotMatch(hiddenDescription, /brown|diluted|allele|genotype/i);
for (const doubleMerlePotential of [false, true]) for (const harlequinApplicable of [false, true]) {
  const expression = { ...hiddenExpression, pattern: "DOMINANT_YELLOW" as const, merleExpression: doubleMerlePotential ? "DOUBLE_MERLE" as const : "MERLE" as const, doubleMerlePotential, harlequinApplicable };
  const description = describeColor(normalizeColorPhenotype(expression), empty);
  assert.doesNotMatch(description, /merle pattern|harlequin pattern/i);
  assert.equal(description.includes("extensive white depigmentation"), doubleMerlePotential);
}
for (const bad of ["", "  ", " bad ", "line\nbreak", 42]) assert.throws(() => describeColor(phenotype, { namesByColorId: { [id]: bad } } as unknown as ColorTerminologyContext), /name/);
for (const badKey of ["not-json", "[]", JSON.stringify(["future"]), ` ${id}`, id.replace('"AGOUTI"', '"UNKNOWN"')]) assert.throws(() => describeColor(phenotype, { namesByColorId: { [badKey]: "Bad" } }), /identifier/);
assert.throws(() => describeColor(phenotype, null as unknown as ColorTerminologyContext), /context/);
assert.throws(() => describeColor({ ...phenotype, pattern: "INVALID" } as unknown as NormalizedColorPhenotypeV1, empty), /component/);
const before = JSON.stringify({ phenotype, first });
assert.equal(describeColor(phenotype, first), describeColor(phenotype, first));
assert.equal(identifyColor(phenotype), id);
assert.equal(JSON.stringify({ phenotype, first }), before);
console.log("Color terminology checks passed.");
