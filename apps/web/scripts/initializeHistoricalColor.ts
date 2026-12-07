import { db } from "../lib/db";
import { loadBreedColorProfile } from "../server/services/foundationColor.service";
import { HISTORICAL_COLOR_MAX_UNIT, initializeHistoricalBreed } from "../server/services/historicalColorOrchestration.service";

async function main() {
  const args = process.argv.slice(2); const modes = args.filter((arg) => arg === "--inspect" || arg === "--execute");
  const read = (name: string) => { const matches = args.filter((arg) => arg.startsWith(`${name}=`)); if (matches.length !== 1) throw new Error(`${name} must be supplied exactly once.`); return matches[0].slice(name.length + 1); };
  if (modes.length !== 1 || args.some((arg) => !["--inspect", "--execute"].includes(arg) && !/^--(breeds|revision|unit-size)=/.test(arg))) throw new Error("Select exactly one of --inspect or --execute, plus --breeds=CODE[,CODE] and --revision=REVISION.");
  const breeds = read("--breeds").split(","), revision = read("--revision");
  if (!breeds.length || breeds.some((code) => !/^[A-Z]{2}$/.test(code)) || new Set(breeds).size !== breeds.length || !revision || revision.trim() !== revision) throw new Error("Invalid breed selection or revision.");
  const sizes = args.filter((arg) => arg.startsWith("--unit-size=")); if (sizes.length > 1) throw new Error("Duplicate unit size.");
  const maxUnit = sizes.length ? Number(sizes[0].slice("--unit-size=".length)) : HISTORICAL_COLOR_MAX_UNIT;
  if (!Number.isSafeInteger(maxUnit) || maxUnit < 1 || maxUnit > HISTORICAL_COLOR_MAX_UNIT) throw new Error(`Unit size must be between 1 and ${HISTORICAL_COLOR_MAX_UNIT}.`);
  // Assemble every explicitly selected profile before allowing any database mutation.
  const profiles = breeds.map((breed) => loadBreedColorProfile(breed, revision));
  for (const profile of profiles) {
    const result = await initializeHistoricalBreed({ db, profile, mode: modes[0] === "--inspect" ? "inspect" : "execute", maxUnit });
    console.log(JSON.stringify(result));
    if (result.invalidOrBlocked > 0) process.exitCode = 1;
  }
}
main().catch((error) => { console.error("Historical Color initialization stopped:", error instanceof Error ? error.message : "unknown failure"); process.exitCode = 1; }).finally(() => db.$disconnect());
