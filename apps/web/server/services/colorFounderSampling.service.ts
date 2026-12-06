import { createHash } from "node:crypto";
import { COLOR_ALLELES_V1, assertDefinedColorAlleles, getColorAlleles, resolveColorLocusV1 } from "../../../../packages/rules/engines/colorAlleles.engine";
import { COLOR_GENOTYPE_V1, COLOR_GENOTYPE_V1_LOCI, type ColorGenotypeV1, type ColorLocusV1 } from "../../../../packages/rules/engines/colorGenotype.engine";
import type { assembleBreedColorProfile } from "./breedColorReferenceData.service";
import { validateFounderFrequencyProfile } from "./breedColorFounderFrequency.service";
import { prepareColorPersistence } from "./colorPersistence.service";

type BreedColorProfile = ReturnType<typeof assembleBreedColorProfile>;
export type ColorFounderDraw = { founderId: string; locus: ColorLocusV1; copy: 0 | 1; attempt: number };
export type ColorFounderRandom = (address: ColorFounderDraw) => number;
export const COLOR_FOUNDER_MAX_ATTEMPTS = 128;

/** Independent, domain-separated, addressable integer draws without modulo bias. */
export function colorFounderRandomMillionth(address: ColorFounderDraw): number {
  for (let nonce = 0; ; nonce++) {
    const digest = createHash("sha256").update(JSON.stringify(["showring-color-founder-v1", address.founderId, address.locus, address.copy, address.attempt, nonce])).digest();
    const value = digest.readUInt32BE(0);
    if (value < 4_294_000_000) return value % 1_000_000;
  }
}

/** Samples complete candidates only; the optional random source is intended for deterministic testing. */
export function sampleFounderColor(args: {
  founderId: string;
  breedCode2: string;
  profile: BreedColorProfile;
  purpose: "HISTORICAL" | "FOUNDATION";
  maxAttempts?: number;
  randomMillionth?: ColorFounderRandom;
}) {
  const { founderId, breedCode2, profile, purpose } = args;
  if (typeof founderId !== "string" || !founderId.trim() || founderId.trim() !== founderId) throw new Error("Color founder: stable founder identity is required.");
  if (purpose !== "HISTORICAL" && purpose !== "FOUNDATION") throw new Error("Color founder: invalid sampling purpose.");
  if (!breedCode2 || breedCode2 !== profile.breed.breedCode2 || profile.genotypeVersion !== COLOR_GENOTYPE_V1) throw new Error("Color founder: breed or genotype version mismatch.");
  const maxAttempts = args.maxAttempts ?? COLOR_FOUNDER_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > COLOR_FOUNDER_MAX_ATTEMPTS) throw new Error("Color founder: invalid attempt boundary.");
  const selection = { breedCode2, genotypeVersion: profile.genotypeVersion, datasetRevision: profile.datasetRevision };
  validateFounderFrequencyProfile(profile.founderFrequencies, selection);
  const distributions = new Map(COLOR_GENOTYPE_V1_LOCI.map((locus) => {
    const alleles = getColorAlleles(COLOR_GENOTYPE_V1, locus);
    const rows = profile.founderFrequencies.filter((row) => row.locus === locus);
    if (rows.length !== alleles.length || rows.some((row) => row.breedCode2 !== breedCode2 || row.datasetRevision !== profile.datasetRevision || row.genotypeVersion !== profile.genotypeVersion || !alleles.includes(row.allele) || !Number.isInteger(row.frequencyMillionths) || row.frequencyMillionths < 0 || row.frequencyMillionths > 1_000_000) || new Set(rows.map((row) => row.allele)).size !== alleles.length) throw new Error(`Color founder: invalid frequency distribution at ${locus}.`);
    return [locus, alleles.map((allele) => rows.find((row) => row.allele === allele)!)] as const;
  }));
  if (profile.founderFrequencies.length !== [...distributions.values()].reduce((sum, rows) => sum + rows.length, 0)) throw new Error("Color founder: unsupported frequency records.");
  const random = args.randomMillionth ?? colorFounderRandomMillionth;
  for (let attempt = 0; attempt < (purpose === "HISTORICAL" ? 1 : maxAttempts); attempt++) {
    const sample = (locus: ColorLocusV1, copy: 0 | 1) => {
      const draw = random({ founderId, locus, copy, attempt });
      if (!Number.isInteger(draw) || draw < 0 || draw >= 1_000_000) throw new Error("Color founder: random draw must be an integer in 0..999999.");
      let cumulative = 0;
      for (const row of distributions.get(locus)!) {
        cumulative += row.frequencyMillionths;
        if (draw < cumulative) return row.allele;
      }
      throw new Error(`Color founder: incomplete frequency distribution at ${locus}.`);
    };
    const genotype: ColorGenotypeV1 = { version: COLOR_GENOTYPE_V1, loci: COLOR_GENOTYPE_V1_LOCI.map((locus) => ({ locus, alleles: [sample(locus, 0), sample(locus, 1)] })) };
    assertDefinedColorAlleles(genotype);
    const h = genotype.loci.find((entry) => entry.locus === "H")!;
    if (purpose === "FOUNDATION" && resolveColorLocusV1(genotype.version, "H", h.alleles) === COLOR_ALLELES_V1.H.states[2]) continue;
    return { genotype, persistence: prepareColorPersistence({ breedCode2, genotype, profile }), attempts: attempt + 1 };
  }
  throw new Error(`Color founder: no viable candidate within ${maxAttempts} attempts.`);
}
