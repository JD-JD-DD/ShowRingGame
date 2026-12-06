-- CreateEnum
CREATE TYPE "ReproductiveColorViabilityPolicy" AS ENUM ('PROSPECTIVE', 'GRANDFATHERED');

-- AlterTable
ALTER TABLE "BreedingAttempt" ADD COLUMN     "colorDatasetRevision" TEXT,
ADD COLUMN     "colorViabilityPolicy" "ReproductiveColorViabilityPolicy",
ADD COLUMN     "geneticViabilitySummary" JSONB;

-- Legacy NULL means grandfathered; prospective attempts require a pinned revision.
ALTER TABLE "BreedingAttempt" ADD CONSTRAINT "BreedingAttempt_color_viability_policy_check" CHECK (
  ("colorViabilityPolicy" IS NULL AND "colorDatasetRevision" IS NULL)
  OR
  ("colorViabilityPolicy" IS NOT NULL AND "colorViabilityPolicy" = 'GRANDFATHERED'
    AND ("colorDatasetRevision" IS NULL OR "colorDatasetRevision" ~ '[^[:space:]]'))
  OR
  ("colorViabilityPolicy" IS NOT NULL AND "colorViabilityPolicy" = 'PROSPECTIVE'
    AND "colorDatasetRevision" IS NOT NULL AND "colorDatasetRevision" ~ '[^[:space:]]')
);

-- SQL NULL means no finalized summary; JSON null is never a finalized summary.
ALTER TABLE "BreedingAttempt" ADD CONSTRAINT "BreedingAttempt_genetic_viability_summary_check" CHECK (
  "geneticViabilitySummary" IS NULL OR jsonb_typeof("geneticViabilitySummary") = 'object'
);
