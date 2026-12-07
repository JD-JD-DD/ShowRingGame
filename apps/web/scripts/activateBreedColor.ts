import { db } from "../lib/db";
import { loadBreedColorProfile } from "../server/services/foundationColor.service";
import { activateBreedColor, inspectBreedColorActivation, parseBreedColorActivationArgs } from "../server/services/breedColorActivation.service";
import { HistoricalColorRetriesExhausted } from "../server/services/historicalColorOrchestration.service";

async function main() {
  const selection = parseBreedColorActivationArgs(process.argv.slice(2));
  const profile = loadBreedColorProfile(selection.breedCode2, selection.datasetRevision);
  const args = { db, breedCode2: selection.breedCode2, datasetRevision: selection.datasetRevision, profile };
  console.log(JSON.stringify(selection.mode === "inspect" ? await inspectBreedColorActivation(args) : await activateBreedColor(args)));
}
main().catch((error) => { if (error instanceof HistoricalColorRetriesExhausted) console.error(JSON.stringify({ error: error.message, classification: error.classification, retryMetrics: error.metrics })); else console.error("Color activation stopped. Check the selected revision, breed state, population completeness, and deployment prerequisites."); process.exitCode = 1; }).finally(() => db.$disconnect());
