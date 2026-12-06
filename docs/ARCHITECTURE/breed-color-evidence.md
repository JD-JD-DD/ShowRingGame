# Breed Color evidence and provenance

The repository-owned authoring files in `apps/web/prisma/data` are `breed_color_sources.csv` and `breed_color_allele_evidence.csv`. They are initially header-only; incomplete research coverage is valid. The pure validator in `breedColorEvidence.service.ts` consumes these files and the canonical breed catalog without database access or runtime CSV reads.

Sources have a stable `source_id`, `title`, `author_or_organization`, optional `publication_date`, retrievable `reference` (URL, DOI, or other reference), and optional `notes`. All headers are required; the ID, title, author/organization, and reference values must be nonempty. Publication dates are recorded as supplied when known.

Evidence records have a unique stable `evidence_id`, `dataset_revision`, compatible `genotype_version`, `breed_code2`, `locus`, `allele`, `classification`, `source_id`, `population_context`, and `notes`. All headers and the first seven values are required. Codes and case-sensitive locus/allele symbols are validated against canonical authorities. A supplied source must exist; CONFIRMED, INFERRED, and NOT_DETECTED require a source. INFERRED, NOT_DETECTED, and UNKNOWN require explanatory notes; NOT_DETECTED also requires the investigated population or sampling context. UNKNOWN may omit the source. Other context and notes may be supplied where known.

- **CONFIRMED:** Direct genetic evidence supports the allele or its modeled functional equivalent.
- **INFERRED:** Documented naturally occurring phenotype supports a reasoned genetic inference, not direct genetic confirmation.
- **NOT_DETECTED:** The allele was not identified in the specified investigated population; this does not establish genetic absence.
- **UNKNOWN:** Evidence is insufficient to establish availability; this does not mean absent or impossible.

Retain separate records for independent, supporting, or conflicting observations. Do not automatically reconcile them, assign a missing-evidence default, or infer founder frequencies. Breed-standard acceptance does not establish genetic availability or absence. Founder populations are intended to be unrestricted natural populations with evidence-based calibration, independent of show-standard acceptance. Research, frequencies, and future competition or standard-compliance decisions are separate stages.
