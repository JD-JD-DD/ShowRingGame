
# Color Assessment Architecture Decision Record

## 1. Document Status

| Field | Value |
| --- | --- |
| Decision status | Owner approved |
| Implementation status | Pending |
| Decision date | December 7, 2026 |
| Scope | Canine Color terminology and breed-standard Color assessment |
| Development phase | Color Release 1B — Alpha |
| Governing authority | Master File |

This document establishes the approved architectural direction for breed-specific Color terminology, observable phenotype presentation and breed-standard Color assessments.

It supersedes the proposed architectural direction contained in the preceding Color assessment investigation.

Individual implementation stages remain subject to the Codex Development Protocol and owner authorization.

## 2. Purpose

The Color system must accurately communicate a dog's observable appearance using terminology familiar to breeders and exhibitors.

Players must receive sufficient observable information to make informed breeding and exhibition decisions without requiring genetic testing to discover characteristics that would ordinarily be visible on a real dog.

Breed-standard Color assessments must be collected and represented independently of genetic availability, phenotype expression and Color terminology.

Structured assessment information will support player-facing presentation and future judging development.

The current workstream collects, structures and presents Color information. It does not establish numerical judging consequences for non-DQ assessments.

## 3. Scope

This architecture applies exclusively to Color.

Complete breed standards will be retained as research source material.

The current workstream does not extract, classify or implement unrelated breed-standard provisions concerning:

- Structure.
- Movement.
- Dentition.
- Height.
- Temperament.
- Coat texture.
- Other non-Color conformation characteristics.

Those characteristics remain separate development workstreams.

## 4. Approved Governing Principles

### 4.1 Observable Information Must Remain Visible

Player-facing Color information substitutes for characteristics that a breeder or exhibitor could ordinarily observe through visual examination.

Simplifying technical phenotype terminology must not conceal meaningful observable differences.

Multiple normalized phenotypes may share a recognizable Color name only where additional presentation preserves meaningful distinctions relevant to breeding, exhibition and breed-standard evaluation.

Players must not need genetic testing to discover an observable Color characteristic.

### 4.2 Color Assessment Is Contextual, Not Biological

A phenotype describes a dog's observable appearance.

A breed standard establishes how that appearance is evaluated within a particular breed.

An observable characteristic may be desirable in one breed, undesirable in another, expressly permitted in another and disqualifying in another.

Assessment classifications must therefore belong to the relationship between breed identity and observable phenotype characteristics.

Assessment classifications must not be intrinsic biological properties of a phenotype or genotype.

### 4.3 Genetic Availability Is Independent of Breed-Standard Acceptance

An undesirable, faulty or disqualifying Color is not necessarily genetically impossible.

A breed standard mentioning a particular Color or fault does not independently establish:

- Its genetic mechanism.
- Its population prevalence.
- Its inheritance pattern.
- Its appropriate founder allele frequency.

Genetic availability and founder calibration remain governed by their existing scientific evidence and simulation authorities.

### 4.4 Research and Gameplay Consequences Are Separate

The Color terminology research process will collect relevant breed-standard Color information even when the current simulation cannot express or evaluate the characteristic.

Collecting information does not authorize new genetic mechanisms, phenotype changes or judging consequences.

Research coverage may be more comprehensive than executable runtime assessment coverage.

## 5. Authoritative System Boundaries

The Color system consists of separate, cooperating authorities.

| Authority | Responsibility |
| --- | --- |
| Genetics | Inherited alleles and genetic state |
| Phenotype expression | Determines observable characteristics from genetic and other supported biological inputs |
| Normalized phenotype | Canonical representation of observable Color characteristics |
| Color terminology | Recognizable breed-specific descriptive names |
| Color assessment | Breed-standard evaluation of observable characteristics |
| Color presentation | Consistent communication of descriptive Color, modifiers and applicable assessments |
| Genetic testing | Authorized disclosure of inherited genetic information |
| Judging | Evaluation of applicable structured findings under established judging rules |

No authority may substitute terminology for biological information or infer biological information from assessment classifications.

Judging must not parse player-facing Color names to determine Color compliance or fault severity.

## 6. Color Terminology

### 6.1 Descriptive Names

Color names must use recognizable terminology appropriate to the breed.

ShowRing Game primarily follows AKC breed standards and American dog-show terminology.

Other authoritative breed literature may supplement this terminology where appropriate.

Color terminology describes appearance rather than breed-standard assessment.

Examples:

- Light Golden.
- Golden.
- Dark Golden.
- Liver.
- Blue.
- Black and Tan.

Assessment classifications such as Undesirable, Fault, Serious Fault and Disqualification must not be embedded permanently in descriptive Color names.

### 6.2 Observable Modifiers

Meaningful observable modifiers must remain available to the player.

Modifiers may describe supported characteristics such as:

- White markings.
- Tan markings.
- Pattern.
- Mask.
- Brindle.
- Pigmentation.
- Ticking.
- Roaning.
- Other breed-specific observable characteristics.

Modifiers must be derived from established observable phenotype information.

Modifiers must not disclose hidden inherited alleles.

The presentation architecture should support composable descriptive information rather than requiring a unique terminology name for every possible combination of Color, markings and breed-standard assessments.

Existing exact phenotype terminology mappings may remain in use until an alternative composition mechanism is separately approved.

Do not introduce an unnecessary generalized terminology-composition engine solely to implement the initial breed pilot.

### 6.3 Generic Fallback

Where recognizable breed-specific terminology has not been established, retain an accurate generic phenotype description.

Do not force unsupported or unusual phenotypes into familiar breed-specific names.

Generic fallback presentation must preserve meaningful observable characteristics.

## 7. Color Assessment Authority

### 7.1 Architectural Direction

Generalize the existing breed Color compliance authority into a multi-finding Color assessment authority.

Reuse the existing normalized phenotype condition model and reference-data architecture where appropriate.

Avoid creating competing Color compliance or assessment authorities.

Retain a compatibility boundary that preserves established Color DQ behavior.

Color assessments remain reference-data driven.

Do not add assessment classification fields to individual Dog records merely to support current player presentation.

### 7.2 Assessment Classifications

The following six canonical classifications are approved.

| Classification | Meaning |
| --- | --- |
| DESIRABLE | An observable characteristic explicitly favored by the applicable breed standard |
| ACCEPTABLE | An observable characteristic expressly accepted or permitted by the applicable breed standard |
| UNDESIRABLE | An observable characteristic explicitly identified as undesirable |
| FAULT | An observable characteristic identified as faulty or requiring penalty |
| SERIOUS_FAULT | An observable characteristic explicitly identified as a serious fault |
| DISQUALIFICATION | An observable characteristic explicitly identified as disqualifying |

These classifications represent categorical information.

They do not establish numerical penalties, scoring weights or fixed relationships between judging outcomes.

Do not assign numeric severity values as part of the assessment classification authority.

Registration terminology classifications must not automatically establish show-standard assessments.

### 7.3 Absence of Assessment

An absence of applicable assessment findings is valid.

A missing assessment must not automatically establish:

- Acceptance.
- Desirability.
- Undesirability.
- Fault.
- Serious fault.
- Disqualification.

Do not generate an artificial NORMAL, STANDARD, ACCEPTABLE or NO_FAULT classification merely because no assessment rule applies.

A valid phenotype with no applicable findings remains unclassified by the assessment authority.

An empty findings collection is the recommended evaluator representation.

Player presentation renders no assessment label when no finding exists.

## 8. Assessment Reference Model

### 8.1 Required Information

The generalized reference authority must support the following information.

| Field concept | Responsibility |
| --- | --- |
| Rule ID | Stable identifier for an individual authored assessment rule |
| Breed code | Canonical breed identity |
| Phenotype version | Supported normalized phenotype version |
| Concern ID | Identifies the observable characteristic being assessed |
| Observable conditions | Establishes when the assessment applies |
| Assessment classification | Canonical breed-standard assessment |
| Reason code | Stable identifier describing the specific finding |
| Player-readable reason | Explains the observable characteristic responsible for the assessment |
| Source references | Identifies supporting authoritative material |
| Assessment rationale | Documents interpretation, qualifications and simulation conventions |

These field concepts are approved.

Exact CSV header names, TypeScript structures and reference-loading contracts must be established through focused implementation design and validation.

### 8.2 Rule Identity

Each authored assessment rule must have a stable, unique identifier.

Rule identity must remain separate from Concern ID and Reason Code.

A Rule ID identifies a specific assessment condition and its authored outcome.

### 8.3 Concern Identity

A Concern ID identifies the observable characteristic being evaluated.

Concern identity must not encode the assessment outcome.

For example:

- COLOR_INTENSITY
- WHITE_MARKINGS
- VISIBLE_PIGMENT
- MERLE_PATTERN
- MASK
- BRINDLE
- TICKING_ROANING

These examples illustrate potential concerns rather than establishing an exhaustive controlled vocabulary.

Concern applicability is scoped to the relevant breed and phenotype version.

Alternative rules evaluating the same observable characteristic should share the same Concern ID.

Concern identifiers must remain stable and must not depend on player-facing language.

### 8.4 Reason Identity

Reason codes identify the specific applicable finding.

For example:

- EXCESSIVELY_PALE
- EXCESSIVELY_DARK

Both findings may belong to the COLOR_INTENSITY concern while describing different observable conditions.

The player-readable reason must accurately explain why the assessment applies.

Do not construct assessment reasons from hidden genetic information.

## 9. Assessment Condition Matching

### 9.1 Observable Conditions

Assessment conditions must evaluate supported normalized phenotype characteristics.

Reuse the existing exact-match, AND and wildcard condition semantics where sufficient.

Assessment conditions must not evaluate:

- Hidden inherited alleles.
- Founder allele frequencies.
- Displayed Color names.
- Genetic carrier status.
- Player breeding preferences.

Assessment rules must apply to the relevant breed and phenotype version.

### 9.2 Multiple Independent Findings

A dog may have multiple applicable Color assessments when independent observable concerns are present.

For example, a dog may have:

- An undesirable shade.
- A separate fault involving white markings.

Both findings must remain independently identifiable.

Do not collapse multiple concerns into a single highest-severity classification.

The assessment authority records findings rather than determining their combined judging impact.

### 9.3 Alternative Rules Within a Concern

The initial implementation must require alternative assessment conditions within the same breed, phenotype version and concern to be mutually exclusive.

Reject overlapping or duplicate conditions within the same concern.

Do not permit contradictory applicable findings for the same concern.

Do not use CSV row order to establish precedence.

Do not assume the most specific condition automatically takes precedence.

### 9.4 Overlap Across Independent Concerns

Overlapping conditions may be permitted across independent concerns where multiple findings legitimately apply to the same phenotype.

Validation must distinguish independent findings from duplicated evaluation of the same observable characteristic.

Human research review remains necessary to establish that separately authored concerns are genuinely independent.

### 9.5 Exceptions and Additional Matching Complexity

Retain all relevant breed-standard exceptions in research documents.

Where a standard requires conditions that cannot be represented accurately through the initial matching model, do not create an approximate executable rule without explicit owner approval.

Introduce exception, exclusion or precedence functionality only when demonstrated breed-standard requirements justify it.

Any extension requires separate design, validation and authorization.

## 10. Research Findings and Executable Rules

Not every documented breed-standard provision will become an executable assessment rule immediately.

A documented characteristic may require:

- Greater observable phenotype detail.
- Age-related expression.
- Marking location.
- Marking extent.
- Coat development.
- Localized pigmentation information.
- Other biological functionality not currently modeled.

Retain these findings in the breed's research record.

Record the limitation and supporting source.

Do not author an executable rule when required observable information is unavailable.

Do not infer a fault from an insufficiently detailed phenotype.

Do not infer acceptance from an insufficiently detailed phenotype.

Do not introduce unsupported genetic mechanisms merely to reproduce a characteristic mentioned in a breed standard.

This approach avoids unnecessary runtime complexity while retaining information for future development.

## 11. Assessment Evaluator

The generalized evaluator must consume:

- Canonical breed identity.
- Applicable Color activation state.
- Persisted normalized phenotype.
- Supported phenotype version.
- Validated current assessment reference data.

The evaluator must not regenerate phenotype information from genotype.

The evaluator must distinguish:

### Pending

Color information is not available for assessment under the established activation contract.

### Unavailable

Required phenotype or reference information is invalid or unavailable.

### Available — No Findings

A valid observable phenotype is available, but no applicable assessment finding exists.

### Available — Findings Present

One or more structured applicable assessment findings exist.

Each finding must retain sufficient information to identify:

- Applicable rule.
- Breed.
- Concern.
- Classification.
- Specific reason.

The exact TypeScript return contract remains an implementation detail.

Unsupported research provisions remain documented outside executable evaluation until their required observable information can be represented.

## 12. Player-Facing Color Presentation

### 12.1 Presentation Composition

The player-facing Color section must communicate:

1. Recognizable descriptive Color terminology.
2. Meaningful observable modifiers.
3. Applicable breed-standard assessment labels.
4. Accessible explanations of applicable assessment findings.

Color names and assessment labels remain separate.

For example:

Color: Light Golden
Assessment: Undesirable
Reason: Excessively pale Color intensity.

A different dog may display:

Color: Light Golden

No assessment is displayed when no applicable finding exists.

### 12.2 Assessment Tags

Applicable assessments should be presented using consistent, recognizable tags.

Potential visual treatments include:

| Classification | Illustrative visual treatment |
| --- | --- |
| Desirable | Green |
| Acceptable | Neutral |
| Undesirable | Yellow |
| Fault | Orange |
| Serious Fault | Red |
| Disqualification | Distinct critical red treatment |

The palette is illustrative.

Exact Colors, visual hierarchy and tag placement remain presentation implementation decisions.

Tags must use explicit text rather than relying on Color alone.

The presentation must preserve:

- Theme compatibility.
- Readable contrast.
- Keyboard accessibility.
- Screen-reader accessibility.
- Mobile usability.
- Localization readiness.

### 12.3 Assessment Explanations

Each applicable assessment must have an accessible explanation identifying the specific observable characteristic responsible for the finding.

For example:

Undesirable — Excessively pale Color intensity.

Fault — Applicable observable white-marking characteristic.

The white-marking example is illustrative and does not establish a particular breed-specific fault rule.

### 12.4 Multiple Assessment Tags

Where multiple independent concerns apply, present the applicable findings independently.

Do not replace all findings with a single generalized severity label.

Do not concatenate assessment classifications into the descriptive Color name.

### 12.5 No Assessment Presentation

Where no applicable assessment finding exists:

- Display the descriptive Color.
- Display relevant observable modifiers.
- Leave assessment presentation empty.

Do not render an unnecessary acceptance statement, empty badge, placeholder or no-fault indicator.

A missing assessment is not a guarantee of breed-standard acceptance.

## 13. Genetic Testing and Phenotype Consistency

### 13.1 Approved Presentation Invariant

The observable phenotype information presented through Color genetic testing must agree with the observable Color information presented on the dog's public profile.

Both presentation surfaces must consume the same canonical:

- Persisted normalized phenotype.
- Applicable Color terminology.
- Observable modifiers.
- Applicable breed-standard assessment findings.

Genetic testing must not produce a contradictory visible Color description.

### 13.2 Additional Genetic Information

Color genetic testing expands the player's knowledge by revealing authorized inherited genetic information.

This may include:

- Allele combinations.
- Recessive alleles.
- Carrier status.
- Hidden inherited patterns.
- Other established genetic-testing results.

This information remains governed by the existing genetic-testing authority.

Hidden genotype information must not be exposed through public terminology or assessment labels.

### 13.3 No Independent Phenotype Reconstruction

Public Color presentation and genetic-testing phenotype presentation must not independently reconstruct or reinterpret observable appearance from genotype.

Both must reuse the established phenotype and presentation authorities.

A terminology or assessment update must remain consistent across applicable player-facing surfaces.

## 14. Reference Revision Independence

### 14.1 Approved Revision Boundaries

Genetic and expression reference revisions remain pinned according to their existing biological and historical contracts.

Current Color terminology must be independently maintainable.

Current Color assessment references must be independently maintainable.

Terminology and assessment updates must not require changes to a dog's recorded genetic or expression revision.

### 14.2 Existing Limitation

Current terminology is selected using the dog's recorded expression dataset revision.

Independent terminology selection therefore requires a separately authorized implementation change.

The current Color compliance authority already operates independently of founder dataset revisions.

### 14.3 Preservation Requirements

Terminology and assessment updates must not require:

- Genetic reassignment.
- Phenotype regeneration.
- Founder recalibration.
- Population reinitialization.
- Changes to historical outcomes.

Reference selection must continue to respect breed identity and phenotype-version compatibility.

### 14.4 Reference Loading and Freshness

Reference loading must provide a consistent validated dataset to its consumers.

Implementation must address:

- Reference selection.
- Cache freshness.
- Deployment consistency across workers.
- Validation failures.
- Compatibility with existing judging freshness safeguards.

A reference loading failure must not silently become an empty successful assessment result.

Exact loading, caching and release-selection mechanisms require focused implementation review.

Do not introduce historical compliance-rule replay.

Published judging outcomes remain stored historical facts.

## 15. Existing Disqualification Compatibility

### 15.1 DQ Compatibility Boundary

Generalized assessment evaluation must retain a compatibility boundary for current Color DQ consumers.

Only an applicable explicit DISQUALIFICATION finding may produce a Color DQ outcome.

Non-DQ assessment classifications must not automatically exclude a dog from competition.

### 15.2 Existing DQ Semantics

Preserve established Color DQ behavior.

A disqualified entry:

- Retains JUDGED status.
- Retains its permanent dqCode.
- Receives no competitive rank or placement.
- Does not participate in competitive scoring.
- Does not contribute to championship or grand championship competition or defeat counts.
- Receives no points, majors or awards.

An all-DQ breed block publishes judged DQ results rather than being cancelled.

Color DQ does not independently alter:

- Show entry availability.
- Normal entry fees.
- Breed registration.
- Breeding eligibility.
- Fertility.
- Lifecycle.
- Existing historical achievements.

### 15.3 Multiple DQ Findings

The generalized assessment authority may need to represent multiple independent DQ findings.

The current judging publication contract expects an established DQ outcome and associated reason information.

Before enabling multiple applicable DQ rules, establish and validate a deterministic compatibility mechanism that preserves existing publication and audit semantics.

Do not silently select a DQ reason based on CSV row order.

This compatibility detail requires source-level implementation design.

No production DQ authoring or activation is authorized by this document.

## 16. Future Judging Integration

The Color assessment authority will provide structured findings for future judging development.

Future judging may consider:

- Desirable observable characteristics.
- Undesirable observable characteristics.
- Faults.
- Serious faults.
- Multiple independent concerns.
- Applicable breed-specific priorities.
- Judge-specific consideration of non-DQ findings.
- Interaction with future Breed Essential systems.

Judging must consume structured findings rather than player-facing labels.

Assessment classifications do not independently establish numerical judging penalties.

The following remain deferred:

- Numerical assessment weighting.
- Combined impact of multiple findings.
- Judge-specific fault sensitivity.
- Competitive evaluation of desirable characteristics.
- Breed Essential integration.
- Future judging audit structure.

These are intentionally deferred gameplay decisions, not unresolved requirements of the current research and presentation architecture.

Any future judging integration must preserve sufficient event-time information to explain published outcomes without re-evaluating them against later standards.

## 17. Database and Persistence

No production database migration is presently indicated for generalized Color assessment reference authoring and current player-facing presentation.

Assessments are derived from the applicable breed standard and observable phenotype.

They are not permanent inherited properties of individual dogs.

Do not persist current assessment findings on Dog records solely to support presentation.

Future judging may require immutable event-time assessment information.

Existing audit storage may be sufficient, but its suitability must be evaluated when non-DQ findings are integrated into judging.

Do not introduce speculative persistence structures for future judging requirements.

## 18. Golden Retriever Worked Example

### 18.1 Recognized Color Terminology

| Observable intensity | Descriptive Color |
| --- | --- |
| VERY_LOW | Light Golden |
| LOW | Light Golden |
| MEDIUM | Golden |
| HIGH | Dark Golden |
| VERY_HIGH | Dark Golden |

Retain observable white-marking descriptions where applicable.

Examples:

- Light Golden with small white markings.
- Golden with small white markings.
- Dark Golden with small white markings.

Assessment classifications remain separate from these descriptive names.

### 18.2 Proposed Structured Assessments

The following illustrates the approved assessment representation.

| Field | Excessively pale shade | Excessively dark shade |
| --- | --- | --- |
| Breed code | GR | GR |
| Concern ID | COLOR_INTENSITY | COLOR_INTENSITY |
| Observable condition | VERY_LOW | VERY_HIGH |
| Classification | UNDESIRABLE | UNDESIRABLE |
| Reason code | EXCESSIVELY_PALE | EXCESSIVELY_DARK |
| Player-readable reason | Excessively pale Color intensity | Excessively dark Color intensity |

The specific identifier examples remain subject to implementation naming conventions.

These conditions do not require separate rules for each white-marking combination.

The intensity assignments are owner-approved simulation conventions informed by the AKC breed standard.

They are not AKC-defined genetic or molecular thresholds.

### 18.3 Expected Presentation

VERY_LOW:

Color: Light Golden
Assessment: Undesirable
Reason: Excessively pale Color intensity.

LOW:

Color: Light Golden

MEDIUM:

Color: Golden

HIGH:

Color: Dark Golden

VERY_HIGH:

Color: Dark Golden
Assessment: Undesirable
Reason: Excessively dark Color intensity.

Where minimal white markings apply, retain the descriptive modifier.

Do not automatically assign a white-marking assessment.

### 18.4 Research Provisions Requiring Additional Observable Detail

The Golden Retriever standard includes provisions concerning:

- A few permitted white hairs on the chest.
- White markings evaluated according to extent.
- Noticeable black or other off-color hair.
- Age-related whitening.
- Latitude for certain light-colored puppies.

The current normalized phenotype does not establish all information necessary to evaluate these provisions accurately.

In particular:

- MINIMAL white spotting does not establish chest location or hair count.
- Broad spotting categories do not establish precise marking extent.
- Hidden pigment-associated alleles do not establish visible off-color hair.
- Current intensity does not establish future coat development.

Retain these findings and qualifications in the Golden Retriever research record.

Do not author unsupported executable assessment conditions.

The puppy qualification must be retained for future evaluation before establishing age-sensitive judging consequences.

## 19. Research Methodology

Use breed-color-research-template.md for every breed.

Collect:

| Information | Intended use |
| --- | --- |
| Recognized Color terminology | Immediate player-facing presentation |
| Observable Color distinctions | Informed breeding decisions |
| Desirable characteristics | Future judging considerations |
| Undesirable characteristics | Future judging considerations |
| Faults | Future fault evaluation |
| Serious faults | Future fault evaluation |
| Explicit disqualifications | Existing DQ authority |
| Characteristics not currently modeled | Future development reference |
| Source and standard revision | Research provenance |

Also retain expressly permitted characteristics, applicable qualifications and exceptions.

Preserve complete breed standards as source material.

Do not extend current extraction and classification work beyond Color.

Research findings must distinguish direct source provisions from simulation interpretations.

## 20. Implementation Sequence

Implementation must proceed through small, independently authorized and validated stages.

### Stage T0-D — Architecture Documentation

Record approved design decisions.

Update relevant Master File and Color architecture references.

Distinguish approved architecture from existing implementation.

### Stage T1-A — Generalized Reference Structure

Establish the generalized assessment reference schema.

Implement authoring validation.

Support canonical classifications, concern identity, source references and observable conditions.

Validate independent findings and reject duplicate or conflicting conditions within concerns.

Use synthetic fixtures.

Keep production assessment records unchanged.

### Stage T1-B — Assessment Evaluation and DQ Compatibility

Implement generalized structured finding evaluation.

Preserve pending, unavailable and no-findings behavior.

Preserve existing DQ consumer compatibility.

Validate current judging and publication semantics.

Do not introduce non-DQ judging consequences.

### Stage T1-C — Independent Terminology Selection

Establish current terminology selection independently of pinned genetic and expression revisions.

Preserve phenotype-version compatibility.

Validate reference selection, fallback behavior and reference freshness.

### Stage T1-D — Shared Color Presentation

Establish consistent presentation of:

- Descriptive Color names.
- Observable modifiers.
- Applicable assessment labels.
- Player-readable assessment reasons.

Reuse the shared presentation authority across applicable public and genetic-testing phenotype displays.

Validate accessibility, theme compatibility and localization readiness.

### Stage T2 — Golden Retriever Pilot

Complete the breed research record.

Author approved Golden Retriever terminology and supported assessment records.

Validate actual foundation phenotypes and relevant descendant combinations.

Confirm that genetic state, normalized phenotypes and historical outcomes remain unchanged.

### Stage T3 — Pilot Evaluation

Review player presentation, research completeness and reference authoring usability.

Resolve demonstrated limitations through focused changes.

Do not expand the architecture speculatively.

### Stage T4 — Incremental Breed Expansion

Apply the established research template and validated authoring process to subsequent breeds.

Prioritize existing active Color populations.

Additional breed activation requires separate owner approval.

### Future Stage — Non-DQ Judging Integration

Develop the gameplay consequences of structured Color assessments.

This stage is outside the current terminology and research workstream.

## 21. Required Validation Principles

Each implementation stage must include applicable focused regression coverage.

Validation must establish:

- Recognized Color terminology remains accurate.
- Observable distinctions are preserved.
- Assessment classifications remain separate from Color names.
- Assessments are specific to breed and observable conditions.
- No matching assessment produces no displayed label.
- Explicit acceptance is distinguishable from missing assessment information.
- Multiple independent concerns remain independently identifiable.
- Duplicate or contradictory findings are rejected.
- Hidden genotype information is not exposed publicly.
- Public and genetic-testing phenotype descriptions remain consistent.
- Existing DQ behavior remains intact.
- Non-DQ findings do not alter competitive judging.
- Genetic and expression revision assignments remain unchanged.
- Published historical results remain unchanged.

The outstanding database-backed all-DQ publication validation remains a separate obligation.

## 22. Decision Register

| Decision | Status |
| --- | --- |
| Color terminology describes appearance | Approved |
| Observable phenotype distinctions must remain visible | Approved |
| Color assessment remains separate from descriptive Color | Approved |
| Assessment applies to breed and observable phenotype | Approved |
| Generalize the existing compliance authority | Approved |
| Six canonical assessment classifications | Approved |
| Reference-data-driven assessments | Approved |
| Stable Rule IDs | Approved |
| Stable Concern IDs | Approved |
| Stable Reason Codes | Approved |
| Multiple independent findings | Approved |
| Mutually exclusive alternatives within a concern | Approved |
| No implicit assessment from missing rules | Approved |
| No displayed assessment label when no finding applies | Approved |
| Unsupported provisions retained as research | Approved |
| Independent current terminology selection | Approved |
| Independent current assessment selection | Approved |
| Shared public and genetic-testing phenotype presentation | Approved |
| Existing DQ compatibility | Required |
| Current assessment persistence on Dog records | Not required |
| Numerical non-DQ judging consequences | Deferred |
| Broader conformation fault research | Out of scope |

## 23. Remaining Implementation Details

The following technical details require focused source-level design.

They do not reopen the approved architectural decisions.

- Exact generalized CSV header names.
- TypeScript reference and evaluator contracts.
- Identifier naming and validation conventions.
- Initial controlled concern vocabulary.
- Reference release-selection mechanism.
- Reference caching and worker consistency.
- Deterministic handling of multiple applicable DQ findings.
- Shared presentation implementation boundaries.
- Assessment tag placement and visual styling.
- Localization-ready assessment labels and reasons.

Complex exception semantics may be introduced only when actual breed-standard requirements demonstrate their necessity.

Future judging weighting and immutable judging audit requirements remain deliberately deferred.

## 24. Preservation and Authorization

Preserve:

- Existing inherited genetic information.
- Persisted normalized phenotypes.
- Existing founder and expression revisions.
- Pedigree relationships.
- Breed registration.
- Breeding eligibility.
- Current judging behavior.
- Existing Color DQ semantics.
- Published judging outcomes.
- Historical achievements.
- Player genetic-information visibility boundaries.
- Temporal Integrity and Historical Permanence.

Further Color initialization and breed activation remain suspended until separately authorized.

This decision record establishes approved architecture.

It does not independently authorize implementation, production mutations, reference-rule activation, database migrations, commits, pushes or deployments.

All implementation remains governed by the Master File, applicable architecture documentation, the Codex Development Protocol and explicit owner authorization.
