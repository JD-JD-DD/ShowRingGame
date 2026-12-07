import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const repoRoot = resolve(__dirname, "..", "..", "..");
const source = (relativePath: string) =>
  readFileSync(join(repoRoot, relativePath), "utf8");

const breedingService = source("apps/web/server/services/breeding.service.ts");
const breedingEligibility = source(
  "apps/web/server/services/breedingEligibility.service.ts"
);
const planner = source("apps/web/components/breeding/BreedingPlannerPage.tsx");
const studsPage = source("apps/web/app/studs/page.tsx");
const studContractPage = source("apps/web/app/stud-contract/page.tsx");
const publicStudService = source("apps/web/server/services/publicStud.service.ts");
const marketService = source("apps/web/server/services/market.service.ts");
const foundationService = source("apps/web/server/services/foundationDog.service.ts");
const dogService = source("apps/web/server/services/dog.service.ts");
const dogPage = source("apps/web/app/dogs/[dogId]/page.tsx");
const control = source("apps/web/components/dogs/BreedingActiveControl.tsx");
const mutationRoute = source("apps/web/app/api/dogs/[dogId]/breeding-active/route.ts");

function section(text: string, start: string, end: string) {
  const startIndex = text.indexOf(start);
  const endIndex = text.indexOf(end, startIndex);
  assert.ok(startIndex >= 0, `missing ${start}`);
  assert.ok(endIndex > startIndex, `missing ${end}`);
  return text.slice(startIndex, endIndex);
}

const createBreeding = breedingService.slice(
  breedingService.indexOf("export async function createBreedingAttemptForKennel")
);

assert.ok(
  breedingService.includes("isBreedingActive: true,") &&
    breedingService.includes("function assertBreedingParticipationActive"),
  "breeding creation loads and has a focused participation gate"
);
assert.ok(
  createBreeding.includes("assertBreedingParticipationActive(primaryDog);") &&
    createBreeding.includes("assertBreedingParticipationActive(mateDog);"),
  "inactive primary or mate dogs are rejected regardless of sire/dam argument order"
);
assert.ok(
  createBreeding.indexOf("assertBreedingParticipationActive(primaryDog);") <
    createBreeding.indexOf("if (primaryDog.lifecycleState"),
  "participation rejection happens before normal breeding validation and side effects"
);
assert.ok(
  createBreeding.indexOf("assertBreedingParticipationActive(freshSire);") >
    createBreeding.indexOf("FOR UPDATE") &&
    createBreeding.indexOf("assertBreedingParticipationActive(freshSire);") <
      createBreeding.indexOf("await tx.ledgerTransaction.create"),
  "the locked sire is rechecked before monetary or attempt mutations"
);
assert.ok(
  breedingService.includes(
    "is not currently active for breeding."
  ),
  "participation rejection retains clear player-facing copy"
);
assert.ok(
  breedingService.includes("if (!dog.isBreedingActive)") &&
    createBreeding.includes("getIndividualBreedingEligibility"),
  "Active dogs continue into the existing biological/reproductive validation"
);
assert.equal(
  breedingEligibility.includes("isBreedingActive"),
  false,
  "owner participation is not folded into biological/reproductive eligibility"
);

const ownedAnchor = section(planner, "db.dog.findFirst({", "select: {");
assert.match(ownedAnchor, /id: initialDogId,[\s\S]*ownerKennelId: kennel\.id,[\s\S]*isPlayerVisible: true,[\s\S]*isBreedingActive: true/);
const publicCandidates = section(planner, "const loadPublicStudListings =", "const [dogs, publicStudListings");
assert.match(publicCandidates, /where: \{\s*lifecycleState: "ALIVE",\s*isPlayerVisible: true,\s*isBreedingActive: true,\s*sex: "M",/);
assert.match(publicCandidates, /resolvePublicStudInventory\(dogs\.map\(\(dog\) => dog\.id\)\)/);
assert.match(publicCandidates, /publicStud\.ownerKennelId === dog\.ownerKennelId/);
assert.match(publicStudService, /sireDogId: \{ in: uniqueSireDogIds \}, status: "PUBLISHED"/);
assert.ok(
  planner.includes("isBreedingActive: true,") &&
    planner.includes("This dog is not available for breeding."),
  "inactive owned anchors and public candidates are excluded"
);

const publicStudQuery = section(studsPage, "const dogs =", "const dogIds =");
const publicStudWhere = section(publicStudQuery, "where: {", "select: {");
assert.equal(
  publicStudWhere.includes("isBreedingActive"),
  false,
  "inactive active listings remain visible on the public stud board"
);
assert.ok(
  publicStudQuery.includes("isBreedingActive: true,") &&
    studsPage.includes('"Breeding Inactive"'),
  "public board loads and labels participation state"
);
assert.match(
  studsPage,
  /!dog\.isBreedingActive\s*\?\s*"Breeding Inactive"\s*:\s*breedingEligibility\.isEligible\s*\?\s*"Available"\s*:\s*"Recovery"/,
  "Breeding Inactive takes primary status precedence over Stud Recovery"
);
assert.ok(studsPage.includes("href={`/stud-contract?sireDogId=${dog.id}&source=public-stud`}"), "public offer links to contract review");
const actionExpression = section(studContractPage, "const actionAvailable =", ";").replace("const actionAvailable =", "").trim();
const actionAvailable = new Function("sire", "dam", "offer", "mismatch", "contractEligibility", "damAvailability", "availability", `return Boolean(${actionExpression});`) as (...args: any[]) => boolean;
const availableArgs = [{ isBreedingActive: true }, { isBreedingActive: true }, {}, false, { eligible: true }, { isEligible: true }, { isEligible: true }];
assert.equal(actionAvailable(...availableArgs), true, "eligible active dogs retain contract actions");
for (const [sireActive, damActive] of [[false, true], [true, false], [false, false]]) {
  assert.equal(actionAvailable({ isBreedingActive: sireActive }, { isBreedingActive: damActive }, ...availableArgs.slice(2)), false, "inactive participants cannot use contract actions");
}
for (const [index, value] of [[2, null], [3, true], [4, { eligible: false }], [5, { isEligible: false }], [6, { isEligible: false }]] as const) {
  const args = [...availableArgs]; args[index] = value as never;
  assert.equal(actionAvailable(...args), false, "existing contract eligibility conditions remain required");
}
assert.match(studContractPage, /dam && actionAvailable && offer\?\.approvalMode === "AUTOMATIC" \? <AutomaticStudContractConfirmation/);
assert.match(studContractPage, /pendingManualRequest \?[\s\S]*Stud approval pending[\s\S]*: dam && actionAvailable && offer\?\.approvalMode === "MANUAL" \? <ManualStudContractRequest/);
assert.match(studContractPage, /!sire\.isBreedingActive\s*\? "Breeding Inactive"/);
assert.match(studContractPage, /!dam\.isBreedingActive\s*\? "Breeding Inactive"/);
assert.ok(
  studsPage.includes("href={`/dogs/${dog.id}`}"),
  "inactive public studs retain View Dog navigation"
);
assert.equal(
  studsPage.includes('data: { status: "CANCELLED" }'),
  false,
  "public stud discovery never cancels an existing listing"
);

assert.match(
  marketService,
  /ownerKennelId: buyer\.id,[\s\S]{0,180}isBreedingActive: true/,
  "player-sale acquisition resets breeding participation"
);
assert.match(
  foundationService,
  /ownerKennelId: kennel\.id,[\s\S]{0,180}isBreedingActive: true/,
  "Foundation acquisition explicitly resets breeding participation"
);
assert.equal(
  source("apps/web/server/services/rehome.service.ts").includes(
    "isBreedingActive: true"
  ),
  false,
  "terminal rehome does not masquerade as playable ownership acquisition"
);
assert.equal(
  source("apps/web/server/services/accountClosure.service.ts").includes(
    "isBreedingActive: true"
  ),
  false,
  "account closure does not reset a non-acquired dog"
);

for (const expected of [
  "getSessionUserId()",
  "ownerKennelId !== kennel.id",
  'typeof candidate === "boolean"',
  "data: { isBreedingActive }",
  "select: { isBreedingActive: true }",
  "status: 401",
  "status: 403",
  "status: 400",
]) {
  assert.ok(mutationRoute.includes(expected), `breeding-active mutation contract includes ${expected}`);
}

for (const expected of [
  'role="group"',
  'aria-label="Breeding"',
  "aria-pressed={isBreedingActive}",
  "aria-pressed={!isBreedingActive}",
  "aria-busy={isPending || undefined}",
  "role=\"alert\"",
  "if (isPending || nextValue === isBreedingActive) return;",
  "setBreedingActive(true)",
  "setBreedingActive(false)",
  "JSON.stringify({ isBreedingActive: nextValue })",
  "router.refresh()",
]) {
  assert.ok(control.includes(expected), `segmented control includes ${expected}`);
}
assert.ok(
  /breedingParticipation=\{viewerContext\.canManage \?\s*<BreedingActiveControl[\s\S]*?\/>\s*:\s*null\}/.test(dogPage),
  "Dog Profile renders the control only for the server-authorized manager"
);
assert.match(
  dogService,
  /canBreed: isOwnedByCurrentKennel && dog\.isBreedingActive && breedingEligible/,
  "Breed Dog stays unavailable while inactive without changing biological eligibility"
);
assert.match(
  dogService,
  /canOfferAtStud[\s\S]{0,280}dog\.isBreedingActive/,
  "Offer Dog At Stud remains participation-gated"
);

for (const relativePath of [
  "apps/web/server/services/showEntry.service.ts",
  "apps/web/server/services/judging.service.ts",
  "apps/web/server/services/publishShowResultsJob.service.ts",
]) {
  assert.equal(
    source(relativePath).includes("isBreedingActive"),
    false,
    `${relativePath} remains isolated from breeding participation`
  );
}

console.log("Breeding Active state regression checks passed.");
