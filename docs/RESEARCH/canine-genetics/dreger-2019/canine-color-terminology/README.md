
# Canine Color Terminology and Breed Assessment Research

## Purpose

This research directory supports the development of accurate, recognizable, breed-specific Color terminology and Color-related breed-standard assessments in ShowRing Game.

## Starting a Breed Research Session

Begin with the [Master File](../../../../PRODUCT/master-file.md), [Codex Development Protocol](../../../../ARCHITECTURE/codex-development-protocol.md), [Color evidence and current implementation](../../../../ARCHITECTURE/breed-color-evidence.md), and the [approved Color Assessment Architecture Decision Record](color-assessment-architecture-decision-record.md). Then use the [breed research template](breed-color-research-template.md), the relevant archived standard and registration references, and the [population inventory](../derived/initial-release-breed-population-inventory.csv) and [foundation phenotype inventory](../derived/active-breed-founder-color-inventory.csv). These inventories are point-in-time research inputs, not runtime authorities. Review the [calibration reassessment](../initial-release-calibration-reassessment.md) when relevant and distinguish its screening conclusions from accepted calibration.

The [archived AKC standards](standards/AKC/) currently include [Golden Retriever](standards/AKC/GoldenRetriever.pdf) and [Bedlington Terrier](standards/AKC/BedlingtonTerrier.pdf). The `registration-colors/`, `glossary/`, and `breed-analysis/` locations described below are intended for references and individual breed analyses as they are added; they may not exist yet. Record missing material explicitly instead of treating it as unavailable evidence of absence.

An individual breed research session is repeatable Color-only fact-finding using the template. Preserve source references, observable distinctions, classifications, qualifications, exceptions and model limitations; record unsupported characteristics without redesigning architecture. Research proposals remain distinct from owner approval and implementation authorization. Retain complete standards as source material without extracting unrelated conformation requirements.

The objectives are to:

- Present Colors using terminology familiar to breeders and exhibitors.
- Preserve meaningful observable phenotype distinctions.
- Support informed player breeding decisions.
- Document breed-specific Color preferences, faults, serious faults and explicit disqualifications.
- Identify limitations in the current Color phenotype model.
- Establish a maintainable, evidence-supported reference library for future development.

## Scope

This research workstream is limited exclusively to Color.

Complete breed standards are retained as source material for current and future development. However, this workstream does not extract or classify unrelated requirements concerning structure, movement, height, dentition, temperament, coat texture or other conformation characteristics.

## Research Principles

### Observable Color Information

Player-facing Color descriptions substitute for information that a breeder or exhibitor could ordinarily obtain through visual examination of a real dog.

Breed-specific terminology must simplify technical phenotype descriptions without concealing meaningful observable distinctions.

Multiple normalized phenotypes may share a familiar Color name only where doing so does not remove information relevant to breeding, exhibition or breed-standard evaluation.

Observable characteristics must not require genetic testing to discover.

Hidden inherited genetic information remains subject to the established genetic-testing and visibility rules.

### Genetic Availability and Breed Standards

Genetic availability, phenotype expression, terminology and breed-standard assessment are separate authorities.

A Color being undesirable, nonstandard or disqualifying does not establish that it is genetically impossible.

Similarly, a breed standard mentioning a particular fault does not independently establish its genetic mechanism or population prevalence.

Documented naturally occurring genetic variation should not be excluded solely because it is undesirable in the show ring.

### Terminology Authority

ShowRing Game primarily follows American Kennel Club breed standards and American dog-show terminology.

Recognized terminology from parent clubs and other authoritative sources may supplement AKC terminology where appropriate.

International terminology differences should be documented when relevant, but should not result in inconsistent naming within the game.

### Breed-Standard Assessments

Collect Color-specific classifications and qualifications supported by the applicable breed standard, including:

- Desirable characteristics.
- Acceptable or expressly permitted characteristics.
- Undesirable characteristics.
- Faults.
- Serious faults.
- Explicit disqualifications.

Collect this information for future use even where the corresponding judging behavior has not yet been implemented.

Do not assign unsupported classifications or numerical judging penalties during research.

An absence of an established assessment does not imply acceptance, fault or disqualification.

### Model Limitations

Where the current phenotype model cannot accurately represent a characteristic described by a breed standard, document the limitation.

Do not conceal missing biological functionality through misleading terminology.

Do not introduce genetic variation solely to reproduce a characteristic mentioned in a breed standard.

## Directory Organization

### standards/AKC/

Original AKC breed standards retained as primary source material.

Preserve original filenames and available approval, revision and reformatting dates.

### registration-colors/

AKC breed-specific registration Color and marking references, including registration codes and standard or alternate classifications where available.

Registration terminology does not independently establish show-standard acceptance or genetic availability.

### glossary/

General canine Color terminology references and research notes.

### breed-analysis/

Individual breed Color research records prepared using the standardized breed Color research template.

### breed-color-research-template.md

The standard information collection template used for every breed.

### color-assessment-architecture-decision-record.md

The owner-approved architectural direction for breed-specific Color terminology, observable phenotype presentation, structured Color assessments and future judging integration.

This document distinguishes approved architectural decisions, current implementation boundaries and intentionally deferred gameplay decisions.

## Research Workflow

1. Identify the breed using the canonical ShowRing breed code.
2. Obtain and retain the applicable AKC breed standard.
3. Collect recognized registration Color and marking terminology.
4. Review supplementary breed-specific references where necessary.
5. Extract Color-related information using the standard research template.
6. Review the breed's existing foundation phenotype inventory.
7. Cross-reference actual normalized phenotypes with recognized breed terminology.
8. Propose terminology mappings that preserve meaningful observable distinctions.
9. Record applicable Color assessments and their supporting references.
10. Identify characteristics that cannot be accurately represented by the current phenotype model.
11. Submit proposed terminology and assessment records for owner review.
12. Implement only explicitly approved changes through the appropriate canonical authorities.

## Initial Development Strategy

Further Color population initialization and breed activation remain suspended while terminology development proceeds.

The currently active Color populations serve as an extended Alpha pilot.

Initial terminology work prioritizes actual historical foundation phenotypes, including foundation dogs in all preserved lifecycle states.

Foundation terminology provides the initial coverage baseline. Descendant phenotypes and additional combinations may be reviewed subsequently.

Begin with a limited number of representative breeds to establish and refine the research, authoring, validation and presentation methodology.

Expand coverage incrementally based on research findings, player feedback and owner approval.

No additional breed activation is authorized by completion of research alone.

## Research Inventories

The following existing research inventories establish the initial population and phenotype baseline:

- [initial-release-breed-population-inventory.csv](../derived/initial-release-breed-population-inventory.csv)
- [active-breed-founder-color-inventory.csv](../derived/active-breed-founder-color-inventory.csv)

These inventories describe a recorded population snapshot.

They are research inputs rather than runtime terminology or assessment authorities.

Population counts may change through normal gameplay.

## Implementation Boundaries

This directory contains research and design-support materials.

Research findings do not automatically authorize:

- Changes to inherited genetics.
- Changes to persisted phenotypes.
- Founder recalibration.
- New breed activation.
- Changes to judging behavior.
- Historical corrections.
- Database migrations.

All implementation remains subject to the Master File, applicable architecture documentation, the Codex Development Protocol and explicit owner approval.

Temporal Integrity and Historical Permanence remain authoritative.

## Alpha Development

Alpha feedback is an important source of breed-specific knowledge and practical usability observations.

Player feedback should be evaluated against supporting evidence and actual simulation behavior.

Distinguish terminology concerns, phenotype limitations, founder calibration concerns, inheritance defects and legitimate population variation.

The objective is a realistic and understandable dog breeding simulation, not an exhaustive molecular genetics research platform.
