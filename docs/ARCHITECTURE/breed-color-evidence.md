# Breed Color evidence and provenance

For archived external source materials and research boundaries, see the [Dreger et al. (2019) research archive](../RESEARCH/canine-genetics/dreger-2019/README.md).

The repository-owned authoring files in `apps/web/prisma/data` are `breed_color_sources.csv` and `breed_color_allele_evidence.csv`. Incomplete research coverage is valid. The pure validator in `breedColorEvidence.service.ts` consumes these files and the canonical breed catalog without database access or runtime CSV reads.

Sources have a stable `source_id`, `title`, `author_or_organization`, optional `publication_date`, retrievable `reference` (URL, DOI, or other reference), and optional `notes`. All headers are required; the ID, title, author/organization, and reference values must be nonempty. Publication dates are recorded as supplied when known.

Evidence records have a unique stable `evidence_id`, `dataset_revision`, compatible `genotype_version`, `breed_code2`, `locus`, `allele`, `classification`, `source_id`, `population_context`, and `notes`. All headers and the first seven values are required. Codes and case-sensitive locus/allele symbols are validated against canonical authorities. A supplied source must exist; CONFIRMED, INFERRED, and NOT_DETECTED require a source. INFERRED, NOT_DETECTED, and UNKNOWN require explanatory notes; NOT_DETECTED also requires the investigated population or sampling context. UNKNOWN may omit the source. Other context and notes may be supplied where known.

- **CONFIRMED:** Direct genetic evidence supports the allele or its modeled functional equivalent.
- **INFERRED:** Documented naturally occurring phenotype supports a reasoned genetic inference, not direct genetic confirmation.
- **NOT_DETECTED:** The allele was not identified in the specified investigated population; this does not establish genetic absence.
- **UNKNOWN:** Evidence is insufficient to establish availability; this does not mean absent or impossible.

Retain separate records for independent, supporting, or conflicting observations. Do not automatically reconcile them, assign a missing-evidence default, or infer founder frequencies. Breed-standard acceptance does not establish genetic availability or absence. Founder populations are intended to be unrestricted natural populations with evidence-based calibration, independent of show-standard acceptance. Research, frequencies, and future competition or standard-compliance decisions are separate stages.

## Breed research policy

ShowRing simulates genetic inheritance and established breed populations rather than adjudicating breed purity or historical ancestry. Documented alleles circulating within established breed populations may be included regardless of disputed historical origins; historical outcrossing allegations alone are not grounds for genetic exclusion. Recent experimental crossbreeding alone does not establish allele availability within an established breed population. Allele inclusion requires supporting evidence, and uncertainty must remain explicitly documented.

Founder frequencies should reflect realistic population prevalence using documented evidence and transparent simulation assumptions. Parent club positions on Color acceptance inform standard compliance, not genetic availability. Naturally occurring nonstandard Colors remain eligible for inheritance and registration under existing game rules. Show-standard disqualifications remain separate from genetic availability and breeding eligibility; all other existing eligibility rules continue to apply. ShowRing neither endorses nor condemns particular Color breeding programs.

## Population seeding philosophy

Provisional founder calibration represents realistic breed populations rather than idealized show populations. Consider breed history, effective breeding population, geography, selection priorities, and working and show subpopulations. Research sample size affects confidence, not necessarily actual genetic diversity. Preserve documented hidden variation and permit naturally occurring nonstandard Colors; nondetection does not establish absence. Unsupported allele availability may receive a provisional zero sampling frequency, which is not a claim of biological absence. Use transparent functional approximations where biology exceeds the current simulation model.

Do not introduce breed-age coefficients, population multipliers, or diversity bonuses. Subsequent generations evolve through inheritance and player selection without automatic population correction. Calibration revisions must not rewrite existing inherited genetic information. Initial assignments remain provisional, subject to synthetic testing, Alpha feedback, and the planned population reset.

**Release communication requirement — Stage 17: Release validation and player feedback:** The Release 1B Color announcements on Discord and in the in-game Community must explicitly communicate ShowRing's neutral position on disputed Color origins, breed purity, genetic availability, and breed-standard acceptance, consistent with this policy.

The same announcements must explain the intentional transition policy protecting existing dogs and breeding programs while introducing realistic genetic consequences for future generations:

- Existing living dogs assigned genotypes that would ordinarily prevent survival will remain alive, and their assigned genotypes will be preserved without alteration or replacement.
- These dogs retain their ability to reproduce under otherwise applicable breeding rules; their offspring inherit alleles normally, including alleles associated with nonviability.
- Genetic viability and mortality rules apply prospectively to offspring conceived under the activated reproductive mechanics. New foundation dogs must satisfy applicable genetic viability requirements.
- Existing dogs, litters, pedigrees, titles, and historical results will not be retroactively altered.

The announcements must not imply that every nonstandard Color or double-merle genotype is lethal. Precise reproductive timing and viability implementation remain within their assigned development stages.

The announcements must also explain that players may discover unexpected Colors in existing dogs, including dogs they have owned, bred, or campaigned extensively, and that some assigned Colors may be nonstandard or disqualifying under applicable breed standards. A disqualifying Color does not itself cause a dog to die or become breeding-ineligible. Existing titles, achievements, pedigrees, and breeding history remain intact, and these dogs retain their genetic contribution to future generations. Existing entry rules and prospective Color compliance consequences apply as approved.

Explain that initial breed-specific Color distributions are provisional, evidence-informed estimates. Encourage players to contribute breed knowledge and report unexpected outcomes; evidence-supported calibration corrections may be incorporated into the planned reset. Acknowledge potential disappointment without diminishing the value of existing dogs or their accomplishments. Despite possible unexpected assignments, players are gaining a new inherited trait system that creates additional opportunities for breeding, selection, and pedigree research.

The announcements must explain incremental breed availability and that pending breeds remain fully playable under existing rules. Invite breed-specific research and calibration feedback, and explain that Alpha findings may inform calibration of subsequent breed additions.

The announcements must explain that players initially see phenotype-derived Color terminology, not underlying genetic test results; dogs sharing a displayed Color may carry different inherited alleles, and breed-specific names do not always correspond directly to individual genetic mechanisms. Apparently unexpected offspring Colors may result from hidden inherited variation, terminology, genetic interactions, calibration assumptions, or implementation defects. Encourage players to report unexpected offspring Colors and contribute breed-specific knowledge or research.

Request the breed, sire and dam profile links or identifiers, offspring or litter identifiers, displayed parental Colors, observed offspring Colors, expected outcome, reason for the expectation, and supporting references where available. References are encouraged but are not required to submit feedback.

Investigate each report individually. Distinguish inheritance defects, phenotype expression defects, incorrect terminology mappings, population calibration concerns, incorrect standard compliance, known simulation limitations, valid but unexpected genetic outcomes, and misunderstandings of inheritance or terminology. Authorized administrators may review actual inherited genetics through appropriate administrative access. Do not assume a defect or a player misunderstanding before investigation; where an outcome is valid, provide a respectful, educational explanation without exposing undiscovered genotypes through ordinary player feedback responses. Preserve historical outcomes and apply approved corrections prospectively.

**Stage 17 implementation task — Minimal feedback submission:** Add an accessible Send Feedback action and simple free-text message form with submission confirmation and basic duplicate-submission and abuse protection. The server must identify the authenticated sender, determine the designated owner-inbox recipient, and generate the real-world submission timestamp; client-supplied sender, recipient, and timestamp values are not authoritative. Reuse the Messaging & Notices domain, canonical messaging service, conversation records, inbox presentation, and unread indicators wherever appropriate. Evaluate whether existing persistence permits this without a schema change, while preserving normal messaging permissions, privacy, authorization, and moderation behavior.

Discord and Community remain available feedback channels. Full ticket management is not required for Color Release 1B; ticket status, administrative assignment, prioritization, automated entity association, dashboards, advanced investigation tools, and separate support notifications remain possible future enhancements tracked under `DESIGN-TBD-009` in the Master File.

## Founder frequency authoring

`breed_color_founder_frequencies.csv` is a separate authoring dataset. Every row has `dataset_revision`, `genotype_version`, `breed_code2`, `locus`, `allele`, `frequency`, `classification`, `evidence_ids`, `population_context`, and `calibration_rationale` headers. All values except `evidence_ids` and `population_context` are required. The stable combination of revision, genotype version, breed, locus, and allele identifies an assignment. Alleles are case-sensitive and come from the Color allele authority.

Frequencies are decimal probabilities from 0 to 1 with at most six decimal places, stored by the validator as exact integer millionths. Zero means not sampled, not biological impossibility; missing is not zero. No equal-frequency default or automatic normalization is applied.

Classifications are **MEASURED** (directly measured allele frequencies), **INFERRED** (estimated from documented population observations), **ESTIMATED** (evidence-informed simulation estimate), and **ASSUMED** (explicit simulation assumption when evidence is insufficient). Each record requires a calibration rationale. MEASURED, INFERRED, and ESTIMATED require one or more evidence IDs; ASSUMED may omit them. Separate multiple IDs with `|`. Every supplied ID must refer to validated evidence for the same breed, genotype version, and locus; evidence for a different allele at that locus can support a complementary or distribution-level estimate. Evidence classifications do not by themselves determine frequencies.

Authoring validation accepts incomplete profiles. Explicit initialization-readiness validation selects one breed, genotype version, and dataset revision and requires every supported allele at every v1 locus, including explicit zeroes, with each locus totaling exactly 1. Revisions remain distinct; a revised profile does not alter existing dogs. This contract neither implements founder sampling nor filters by show-standard acceptance or viability.

## White spotting expression authoring

`breed_color_spotting_expression.csv` is an authoring dataset. Its required headers are `dataset_revision`, `genotype_version`, `phenotype_version`, `breed_code2`, `genetic_state`, `white_spotting`, `evidence_classification`, `source_ids`, `population_context`, and `expression_rationale`. All values except source IDs and population context are required. The revision, versions, breed, and canonical unordered S state uniquely identify a mapping. Supported S states and white spotting values are owned by the existing Color expression engine.

**DOCUMENTED** means supported by documented genotype-to-phenotype observations; **INFERRED** means reasonably inferred from relevant evidence; **ASSUMED** is an explicit simulation assumption where evidence is insufficient. DOCUMENTED and INFERRED require at least one valid source ID. ASSUMED may omit sources, but every record requires a rationale. Separate multiple source IDs with `|`.

Authoring permits incomplete profiles. Before initialization, select a breed, genotype and phenotype versions, and dataset revision; context assembly requires all ten explicit S-state mappings and supplies the existing `WhiteSpottingExpressionContext` without defaults. A zero founder frequency does not remove a mapping requirement. Different breeds or revisions may express the same S state differently; no universal dominance hierarchy, standard acceptance, or historical reclassification is implied.

## Breed Color terminology authoring

`breed_color_terminology.csv` is an authoring dataset. Its required headers are `dataset_revision`, `phenotype_version`, `breed_code2`, `color_id`, `display_name`, `classification`, `source_ids`, and `naming_rationale`. Every value except `source_ids` is required. The revision, phenotype version, breed, and exact canonical Color identifier uniquely identify a mapping. The identifier is a JSON tuple: quote it as a CSV field and escape embedded quotes by doubling them. Validation delegates identifier canonicality, component validity, and usable names to the existing terminology and identification authorities; the embedded phenotype version must match the declared version.

**DOCUMENTED** denotes established breed terminology supported by a source and requires at least one valid source ID. **DESCRIPTIVE** denotes deliberately selected descriptive terminology and may omit sources. Separate multiple source IDs with `|`; every record requires a naming rationale. Several identifiers can share one display name, and different breed or revision contexts can name an identical identifier differently.

Context assembly selects one breed, phenotype version, and revision. Missing mappings and empty contexts are valid and use the existing generic descriptive fallback. These names do not establish allele availability, founder frequencies, or standard acceptance; no exhaustive terminology coverage is required.

## Unified validation and profile assembly

`breedColorReferenceData.service.ts` accepts the canonical breed catalog and five Color CSV contents, validates them once in dependency order, and returns the validated authoring dataset. Header-only and incomplete research datasets are valid at this boundary. It performs no file reads or database operations. `assembleBreedColorProfile` selects a canonical breed, genotype version, phenotype version, and dataset revision explicitly; it requires complete founder frequencies and spotting mappings and returns those together with breed identity and the existing expression and terminology contexts. `assembleBreedColorProfiles` applies the same selection to an explicitly supplied collection of breed codes. Empty terminology remains valid. Simulation datasets must match the selected revision; cited research evidence retains its independent revision. Neither function selects a latest revision or normalizes missing data.

For owner-operated validation from `apps/web`, using the installed workspace tools:

```powershell
node ../../node_modules/tsx/dist/cli.mjs scripts/validateBreedColorReferenceData.ts authoring
node ../../node_modules/tsx/dist/cli.mjs scripts/validateBreedColorReferenceData.ts readiness <dataset_revision> <genotype_version> <phenotype_version> <breed_code2> [breed_code2 ...]
```

The eleven pilot profiles are authored under revision `pilot-11-v1` for synthetic testing; their research evidence uses separate revisions. The readiness arguments above are placeholders to replace with the explicit revision and version values. The equivalent package command is `pnpm run validate:breed-color --` followed by the same arguments. The command reads the catalog and five files once per invocation and does not mutate data or access the database.

### Stage 9F.4: pilot acceptance and Stage 10 readiness

The eleven pilot profiles (LR, GR, WV, DP, GW, AS, BC, GD, DL, PS, and QK) are accepted as provisional simulation calibration. Stage 9 is complete and Stage 10 research and calibration continue. At pilot closeout, 183 released breeds had verified Dreger correspondence; subsequent review increased this to 187. Correspondence is research coverage, not a completed or initialization-ready Color profile. Full-catalog coverage of all 314 released breeds is a long-term goal, not a Release 1B prerequisite.

The [synthetic population analysis](../RESEARCH/canine-genetics/dreger-2019/pilot-synthetic-analysis.md) validated eleven profiles using 110,000 founder candidates and 33,000 offspring candidates across three successive generations. No mechanical or reference-data defects were identified; deterministic reproducibility, twelve Color regressions, and web TypeScript validation passed. Independent locus sampling remains the initial calibration approach. No further pilot frequency refinement is required before Stage 10.

Retain the report's calibration concerns for subsequent Alpha feedback and evidence-supported refinement, including Great Dane viability-aware and correlation review, Cocker parti-color, German Wirehaired Pointer spotting and roaning, and Doberman mask and saddle proportions. Existing v1 limitations remain: Dalmatian spotting development, progressive greying, precise mantle markings, advanced merle variants, and breed-population correlations. Mechanical correctness remains distinct from Alpha realism calibration; acceptance does not resolve these limitations or authorize historical changes.

## Incremental Color release and activation

Release 1B initially targets the 187 breeds with verified Dreger research correspondence. Every included breed must pass reference-data readiness and applicable release validation; correspondence alone is insufficient. The remaining 127 released breeds form a subsequent research and activation backlog. Full-catalog Color coverage is not required for the initial release, and current Stage 10B calibration continues.

- **Stage 11 — Persistence:** Support explicitly uninitialized Color genotype and phenotype fields. Null means Color has not been initialized, not an unknown genetic allele.
- **Stage 12 — Foundation initialization:** Initialize Color for activated breeds. Pending breeds retain existing foundation generation without Color assignment.
- **Stage 13 — Offspring inheritance:** Activate Color inheritance for initialized breeding populations; pending populations retain existing breeding behavior. Prevent partially initialized pedigrees from introducing inconsistent inherited state.
- **Stage 14 — Existing population initialization:** Provide a reusable process for individual breeds and explicit breed batches, including deceased ancestors. Preserve parent-before-offspring traversal, deterministic inheritance, existing assigned genotypes, safe retry, and resumability. Before implementation of breed activation, assess pedigree dependencies and concurrent breeding, foundation creation, and whelping. Do not expose a partially initialized population as fully activated.
- **Stage 15 — Presentation:** Display assigned Color for initialized dogs and a clear Color pending status for breeds awaiting initialization. Later activation must not require breed-specific UI changes. Color genetic testing must not be available to dogs without initialized Color genetics.
- **Stage 16 — Compliance:** Apply Color compliance only where the required phenotype and breed compliance authority are available. Pending Color must not itself create a fault, DQ, or eligibility restriction.
- **Stage 17 — Release communication and feedback:** Explain incremental availability, existing gameplay for pending breeds, and the role of breed-specific research and Alpha calibration feedback, alongside all existing requirements above. Implement the bounded minimal feedback submission task described above; full ticket management remains deferred.

The same initialization and activation workflow must support both remaining existing breeds and future newly released breeds. Subsequent calibration changes preserve existing initialized genotypes and history. Detailed activation architecture, transaction boundaries, and operational procedures remain within their assigned implementation stages; existing lifecycle, breeding, viability, and historical preservation policies remain in force.
