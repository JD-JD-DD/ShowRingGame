-- Color is independent of the existing conformation genetics fields.
CREATE TYPE "BreedColorActivationState" AS ENUM ('PENDING', 'INITIALIZING', 'ACTIVE');

ALTER TABLE "Breed"
  ADD COLUMN "colorActivationState" "BreedColorActivationState" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "colorDatasetRevision" TEXT;

ALTER TABLE "Dog"
  ADD COLUMN "colorGenotype" TEXT,
  ADD COLUMN "colorPhenotype" JSONB,
  ADD COLUMN "colorDatasetRevision" TEXT;

-- JSON null is a JSON value, not the SQL NULL used for an uninitialized dog.
ALTER TABLE "Dog" ADD CONSTRAINT "Dog_color_state_check" CHECK (
  ("colorGenotype" IS NULL AND "colorPhenotype" IS NULL AND "colorDatasetRevision" IS NULL)
  OR
  ("colorGenotype" IS NOT NULL AND "colorPhenotype" IS NOT NULL
    AND "colorPhenotype" <> 'null'::jsonb AND "colorDatasetRevision" IS NOT NULL)
);

ALTER TABLE "Breed" ADD CONSTRAINT "Breed_color_activation_check" CHECK (
  ("colorActivationState" = 'PENDING' AND "colorDatasetRevision" IS NULL)
  OR
  ("colorActivationState" IN ('INITIALIZING', 'ACTIVE')
    AND "colorDatasetRevision" IS NOT NULL AND "colorDatasetRevision" ~ '[^[:space:]]')
);
