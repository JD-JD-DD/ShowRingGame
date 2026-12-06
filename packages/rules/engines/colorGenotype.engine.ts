/** Independent structural contract; allele biology is not defined here. */
export const COLOR_GENOTYPE_V1 = "showring-color-v1" as const;
export const COLOR_GENOTYPE_V1_LOCI = ["A", "B", "D", "E", "K", "M", "S", "I", "T/R", "H"] as const;

export type ColorLocusV1 = typeof COLOR_GENOTYPE_V1_LOCI[number];
export type ColorGenotypeV1 = {
  version: typeof COLOR_GENOTYPE_V1;
  loci: ReadonlyArray<{ locus: ColorLocusV1; alleles: readonly [string, string] }>;
};

function hasKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value);
  return keys.length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}

/** Checks structure and locus membership only; symbolic alleles have no biological meaning yet. */
export function assertColorGenotype(value: unknown): asserts value is ColorGenotypeV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Color genotype object.");
  const genotype = value as Record<string, unknown>;
  if (!hasKeys(genotype, ["version", "loci"])) throw new Error("Invalid Color genotype fields.");
  if (genotype.version !== COLOR_GENOTYPE_V1) throw new Error("Unsupported Color genotype version.");
  if (!Array.isArray(genotype.loci)) throw new Error("Color loci must be an array.");
  const required = new Set<string>(COLOR_GENOTYPE_V1_LOCI);
  const seen = new Set<string>();
  for (const entry of genotype.loci) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) || !hasKeys(entry, ["locus", "alleles"])) throw new Error("Invalid Color locus entry.");
    const { locus, alleles } = entry as Record<string, unknown>;
    if (typeof locus !== "string" || !required.has(locus)) throw new Error("Unknown Color locus.");
    if (seen.has(locus)) throw new Error(`Duplicate Color locus: ${locus}.`);
    seen.add(locus);
    if (!Array.isArray(alleles) || alleles.length !== 2 || !alleles.every((allele) => typeof allele === "string" && /^[A-Za-z][A-Za-z0-9_+-]*$/.test(allele))) throw new Error(`Invalid allele pair for Color locus ${locus}.`);
  }
  if (seen.size !== required.size) throw new Error("Missing Color locus.");
}

/** Canonical JSON: lexically ordered locus entries; allele order is preserved. */
export function serializeColorGenotype(genotype: ColorGenotypeV1): string {
  assertColorGenotype(genotype);
  const loci = genotype.loci.map(({ locus, alleles }) => ({ locus, alleles: [...alleles] })).sort((a, b) => a.locus < b.locus ? -1 : a.locus > b.locus ? 1 : 0);
  return JSON.stringify({ version: genotype.version, loci });
}

export function deserializeColorGenotype(encoded: string): ColorGenotypeV1 {
  let parsed: unknown;
  try { parsed = JSON.parse(encoded); } catch { throw new Error("Malformed Color genotype JSON."); }
  assertColorGenotype(parsed);
  return parsed;
}
