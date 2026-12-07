import { Prisma, type PrismaClient } from "@prisma/client";
import { loadBreedColorProfile } from "./foundationColor.service";
import { inspectHistoricalColorCompleteness, newHistoricalColorRetryMetrics, runHistoricalColorTransaction, verifyHistoricalColorUnderActivationBarrier } from "./historicalColorOrchestration.service";

type Profile = ReturnType<typeof loadBreedColorProfile>;
function assertSelection(breedCode2: string, datasetRevision: string, profile: Profile) {
  if (!/^[A-Z]{2}$/.test(breedCode2) || !datasetRevision || datasetRevision.trim() !== datasetRevision || profile.breed.breedCode2 !== breedCode2 || profile.datasetRevision !== datasetRevision) throw new Error("Color activation: breed or reference revision mismatch.");
}

/** Read-only operational preview; it is not protected against concurrent writers. */
export async function inspectBreedColorActivation(args: { db: PrismaClient; breedCode2: string; datasetRevision: string; profile: Profile }) {
  const { db, breedCode2, datasetRevision, profile } = args; assertSelection(breedCode2, datasetRevision, profile);
  const breed = await db.breed.findUnique({ where: { code2: breedCode2 }, select: { colorActivationState: true, colorDatasetRevision: true } });
  if (!breed) throw new Error("Color activation: breed not found.");
  if ((breed.colorActivationState === "INITIALIZING" || breed.colorActivationState === "ACTIVE") && breed.colorDatasetRevision !== datasetRevision) throw new Error("Color activation: pinned reference revision mismatch.");
  const { dogs: _dogs, ...counts } = await inspectHistoricalColorCompleteness(db, profile);
  return { breedCode2, datasetRevision, state: breed.colorActivationState, ...counts, protected: false, eligibleForProtectedCheck: breed.colorActivationState === "INITIALIZING" && counts.uninitialized === 0 && counts.invalid === 0 };
}

/** Caller must supply a fresh READ COMMITTED transaction; no Dog or attempt locks are acquired. */
export async function activateBreedColorInTransaction(args: { tx: Prisma.TransactionClient; breedCode2: string; datasetRevision: string; profile: Profile }) {
  const { tx, breedCode2, datasetRevision, profile } = args; assertSelection(breedCode2, datasetRevision, profile);
  // The verifier takes the exclusive Breed barrier before the fresh population scan.
  // No foundation advisory lock is needed: this path never takes that lock or modifies inventory.
  const counts = await verifyHistoricalColorUnderActivationBarrier(tx, profile);
  if (!counts.readyForFurtherVerification) throw new Error("Color activation: population is incomplete or invalid.");
  const result = await tx.breed.updateMany({ where: { code2: breedCode2, colorActivationState: "INITIALIZING", colorDatasetRevision: datasetRevision }, data: { colorActivationState: "ACTIVE" } });
  if (result.count !== 1) throw new Error("Color activation: breed state changed before activation.");
  return { breedCode2, datasetRevision, state: "ACTIVE" as const, totalObserved: counts.totalObserved };
}

/** Starts a new READ COMMITTED transaction for each bounded conflict retry. */
export async function activateBreedColor(args: { db: PrismaClient; breedCode2: string; datasetRevision: string; profile: Profile }) {
  const { db, breedCode2, datasetRevision, profile } = args; assertSelection(breedCode2, datasetRevision, profile);
  const retryMetrics = newHistoricalColorRetryMetrics();
  const result = await runHistoricalColorTransaction(() => db.$transaction((tx) => activateBreedColorInTransaction({ tx, breedCode2, datasetRevision, profile }), { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 60_000 }), retryMetrics);
  return { ...result, retryMetrics };
}

export function parseBreedColorActivationArgs(args: readonly string[]) {
  const modes = args.filter((arg) => arg === "--inspect" || arg === "--activate");
  if (modes.length !== 1 || args.some((arg) => !["--inspect", "--activate", "--confirm-deployment-ready"].includes(arg) && !/^--(breed|revision)=/.test(arg))) throw new Error("Select exactly one mode and one explicit breed and revision.");
  const get = (name: string) => { const values = args.filter((arg) => arg.startsWith(`${name}=`)); if (values.length !== 1) throw new Error(`${name} must be supplied exactly once.`); return values[0].slice(name.length + 1); };
  const breedCode2 = get("--breed"), datasetRevision = get("--revision"), confirmations = args.filter((arg) => arg === "--confirm-deployment-ready").length;
  if (!/^[A-Z]{2}$/.test(breedCode2) || !datasetRevision || datasetRevision.trim() !== datasetRevision || (modes[0] === "--activate" ? confirmations !== 1 : confirmations !== 0)) throw new Error("Invalid selection or missing deployment-readiness confirmation.");
  return { breedCode2, datasetRevision, mode: modes[0] === "--activate" ? "activate" as const : "inspect" as const };
}
