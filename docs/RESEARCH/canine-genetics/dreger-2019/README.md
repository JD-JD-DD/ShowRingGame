# Dreger et al. (2019): canine genetics research archive

This directory preserves external research sources for provenance. These files are immutable research materials, not authoritative ShowRing simulation reference data.

## Publication

Dreger, Dayna L.; Hooser, Blair N.; Hughes, Angela M.; Ganesan, Balasubramanian; Donner, Jonas; Anderson, Heidi; Holtvoigt, Lauren; and Ekenstedt, Kari J. (2019). “True Colors: Commercially-acquired morphological genotypes reveal hidden allele variation among dog breeds, informing both trait ancestry and breed potential.” *PLOS ONE* 14(10): e0223995. Published October 28, 2019. [Publication DOI](https://doi.org/10.1371/journal.pone.0223995). Dreger and Hooser are joint first authors.

The title above is the title in the [publisher's publication record](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0223995). The associated [Dryad research dataset](https://doi.org/10.5061/dryad.ghx3ffbj4) was published there on April 7, 2020.

## Archived files

Sizes are exact bytes; SHA-256 digests describe the local archived files. File purposes are from the publisher's supplementary descriptions and the Dryad dataset record; the files have not been extracted or transformed.

| Original filename | Purpose and source reference | Size (bytes) | SHA-256 | Redistribution license status |
| --- | --- | ---: | --- | --- |
| [Breed_Paper_Data_Upload_100319.xlsx](Breed_Paper_Data_Upload_100319.xlsx) | Study genotype dataset; listed in the [Dryad dataset record](https://datadryad.org/dataset/doi:10.5061/dryad.ghx3ffbj4). | 940,315 | `F9BC5D2DB968DBB9F173A24AEB103B3696E49D24567E387D953293467DAECE14` | Dryad's current general policy publishes accepted datasets under [CC0](https://creativecommons.org/publicdomain/zero/1.0/); a dataset- or file-specific license statement was not visible in the inspected record. Confirm the applicable source-specific terms before redistribution. |
| [pone.0223995.s004.docx](pone.0223995.s004.docx) | S2 Table: allele frequencies for tested breeds and genes. [S2 DOI](https://doi.org/10.1371/journal.pone.0223995.s004). | 330,157 | `7D19A45CD0A4E07FDB65F9CE91218D33A4B0BDDC4C7B6459521737740366111E` | The article's linked license is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); an independent file-specific license notice for S2 was not verified. See licensing notes below. |
| [pone.0223995.s005.docx](pone.0223995.s005.docx) | S3 Table: studied phenotypes described as faults by breed and registry, with reported probability estimates. [S3 DOI](https://doi.org/10.1371/journal.pone.0223995.s005). | 79,276 | `21A8AE7EFC8D45586FC7C49837C4E6816CE722888DE96594B01BC8C54ECC16FC` | The article's linked license is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); an independent file-specific license notice for S3 was not verified. See licensing notes below. |

### Licensing and provenance limits

The publication-specific copyright notice links to CC BY 4.0 and requires credit to the original authors and source. The [general PLOS licensing policy](https://journals.plos.org/plosone/s/licenses-and-copyright) describes CC BY 4.0 or comparable open licenses and notes that third-party content can have separate rights. The article identifies S2 and S3 as its supporting information, but a separate license statement for each downloaded supplementary file was not independently verified. Treat the article's license and general policy as evidence, not as a separately verified file-level notice.

The [general Dryad publication policy](https://datadryad.org/publication_policy) states that accepted datasets are made available under CC0. The inspected [specific Dryad record](https://datadryad.org/dataset/doi:10.5061/dryad.ghx3ffbj4) identifies the workbook but did not visibly provide a dataset-specific license statement. The local checksums establish a baseline for future integrity checks; they do not establish byte-for-byte identity with a publisher-hosted download.

## Research boundaries

- Keep original files unchanged; store derived research data separately with its own provenance.
- Published sample frequencies are observations, not automatically approved ShowRing founder frequencies. Preserve population subdivisions and sampling context.
- Missing tests do not establish allele absence. Preserve the original allele nomenclature until an explicit reconciliation is approved.
- Do not read these research files during gameplay or bypass the [canonical Color reference-data contracts](../../../ARCHITECTURE/breed-color-evidence.md). Research evidence, simulation calibration, and show-standard acceptance remain separate.

## Offline structured extraction

Run from any directory with Python 3.9 or later; only the Python standard library is required:

```powershell
python docs/RESEARCH/canine-genetics/dreger-2019/extract_research.py
```

The script checks all three original SHA-256 digests before and after extraction, reads the workbook and S2 only, and writes deterministic UTF-8 CSVs in `derived/`. Re-running overwrites those derived files only. It does not read the S3 content, access a database, map ShowRing breed codes, or populate runtime reference data.

The workbook contains one worksheet (`Sheet1`): a `Sample name` column and 17 marker columns, listed explicitly in the extractor. Its 12,802 data rows have 239 distinct original breed labels and 277 breed/population groups after splitting a trailing numeric sample suffix and an optional `^` population separator. These are **row counts**, not verified unique individuals: 135 sample labels recur. Rows are retained without deduplication because the source does not establish whether repeated labels refer to the same individual. The 2019 article describes 11,790 canids; the difference from the workbook row count remains unresolved.

The S2 DOCX contains five tables (a–e) covering ASIP, MC1R, TYRP1, CBD103, MITF, PSMB71, RALY, FGF5, KRT71, Ear Set, BMP3, and T. The extractor preserves the S2 table's original gene and displayed allele labels, its `KB or kbr` classification, frequency strings, sample sizes, asterisk annotations, and original breed/population labels. Merged cells are expanded for reading; the merged KRT71 sample-size header is treated as one field. The S2 footnote explains a value rounded to `0.00*`; no values are normalized or corrected.

### Derived outputs and limitations

- `derived/allele_observations.csv`: original workbook breed and population labels, marker column, raw allele symbol, tested row count, missing/untested row count, unresolved row count, raw symbol count, callable allele count, calculated frequency, and source. Two raw symbols are counted only where the entire column uses exactly two nucleotide symbols (`A`, `C`, `G`, `T`) or insertion/deletion symbols (`I`, `D`) in two-character calls. This is a **syntactic marker-level interpretation**, not a verified mapping to the paper's biological allele names. Frequencies have 12 decimal places; blank means no interpretable denominator. A marker with more than two observed symbols is quarantined in full, with blank allele/count/frequency fields.
- `derived/unresolved_genotypes.csv`: workbook row number, original sample label, breed, population, marker, original call, reason, and source for every nonmissing call in a quarantined or otherwise uninterpretable marker column. This preserves calls without asserting absence.
- `derived/published_allele_frequencies.csv`: exact original S2 breed/population label plus parsed breed, population and combined designation; original gene and displayed allele label; published sample-size and frequency strings; and S2 table/row reference. Combined rows are published summaries only and are never added to workbook counts.

The workbook `-` and blank calls are counted as missing/untested, not reference alleles. For every breed/population and marker, the extractor asserts `tested + missing + unresolved = source rows` and `sum(raw symbol counts) = 2 × tested`; it also checks frequency numerators against denominators. Eight markers meet the conservative two-symbol test. The other nine—ASIP_recessive_black, MC1R_Eg, MC1R_e, CBD103, TYRP1_bc, TYRP1_bs, PSMB7, KRT71, and T-box_transcription_factor—contain more than two raw symbols and are quarantined pending an authoritative encoding explanation. This policy does not establish that any observed call is biologically invalid.

The retained markers include non-Color traits: FGF5 and KRT71 (coat length/curl), T-box_transcription_factor (tail), Skull_shape_CFA32_8196098, and Ear_morphology_chr10_11072007. RALY is included as a tested marker even though it is not a separate locus in the current Color model. Other Color mechanisms absent from this paper's tested markers must not be inferred.

### Representative cross-source review

The following is a **candidate comparison**, not an allele reconciliation: the workbook calls its marker `MC1R_Em` and uses raw `G`; S2 reports `EM` under `MC1R`. Similar numbers do not prove the raw-symbol-to-biological-allele mapping. Breed abbreviations below are research labels, not ShowRing code assignments. Population labels are kept as supplied; `UK` and `UK Show` are not silently equated.

| Research breed / S2 label | Workbook population: tested rows, raw G frequency | S2 population: published n, EM frequency | Observation |
| --- | --- | --- | --- |
| Labrador Retriever / LAB | US_Field: 180, 0.130556; US_Show: 93, 0.005376; UK: 106, 0.028302 | US Field: 175, 0.13; US Show: 92, 0.01; UK Show: 104, 0.03 | Candidate frequency values are consistent with two-decimal rounding; sample counts differ and UK population names differ. |
| Golden Retriever / GOLD | UK: 39, 0; US: 143, 0 | UK: 39, 0.00; US: 141, 0.00 | Candidate values agree numerically; UK n matches and US n differs. |
| Dobermann Pinscher / DOBP | Unspecified: 115, 0.160870 | DOBP: 115, 0.16 | Candidate frequency is consistent with rounding and n matches. |
| Great Dane / DANE | Unspecified: 87, 0.551724 | DANE: 85, 0.55 | Candidate frequency is consistent with rounding; n differs. |
| Wirehaired Vizsla / WVIZ | Unspecified: 15, 0 | WVIZ: 13, 0.00 | Candidate values agree numerically; n differs. |

Until the study's sample identity, population-label correspondence, and marker encoding are independently established, none of these are confirmed biological allele matches. Multi-marker haplotype reconstruction and comparisons for quarantined markers remain unresolved; in particular, `KB or kbr` is not split. No discrepancy is silently repaired. The sample-size differences may have several causes and require investigation.

## Provisional breed crosswalk and coverage

Published S2 observations are the primary research evidence for this work; the raw workbook observations and unresolved calls remain available for future reconciliation. `python docs/RESEARCH/canine-genetics/dreger-2019/assess_breed_coverage.py`, run from the repository root, produces `derived/breed_crosswalk.csv` and `derived/research_coverage.csv` without changing the earlier extraction outputs. The script checks the current released catalog count and release threshold (19); re-audit those rules if they change.

**Identity blocker:** The publication identifies S1 Table ([DOI](https://doi.org/10.1371/journal.pone.0223995.s003)) as the source of breed names and abbreviations. S1 is not among the offline archived files. S2 supplies abbreviations, while the workbook supplies names; neither inspected source establishes a complete correspondence between the two. The five associations in the preceding review remain candidates, not verified matches. Do not infer other correspondences by name similarity, or treat related breeds and physical varieties as equivalent. Obtain and inspect S1 and any necessary breed/variety documentation before promoting candidates to direct, alias, or subpopulation matches.

The crosswalk includes every released catalog breed and every distinct S2 population label. `AMBIGUOUS` rows represent catalog identities awaiting confirmation; five breeds have candidate S2 labels from the previous review. `NO_MATCH` rows inventory S2 population labels with **no verified catalog mapping**; this is not a finding that a breed or population is absent from the game or the research. An S2 label that appears on a candidate row also remains in the unmapped inventory, so crosswalk row counts are not counts of unique populations. No rows are classified as `DIRECT_MATCH`, `DOCUMENTED_ALIAS`, `SUBPOPULATION_MATCH`, or `VARIETY_REVIEW_REQUIRED` without a documented identity basis. Original S2 names are left blank where the authoritative abbreviation expansion is unavailable; the five candidate rows include the original workbook names but do not assert that the name and abbreviation correspond.

The inventory contains 286 distinct S2 population labels, including 30 explicitly combined labels. Combined and subdivided labels remain distinct; no populations are combined or weighted. `COYO (Eastern)`, `COYO (Western)`, `DING`, and `WOLF` remain unmapped research labels, including the publication's wild-canid populations. Other unmapped labels may include breeds outside the catalog or experimental populations; the offline sources do not justify assigning all of them to those categories.

`research_coverage.csv` has one row for each of the 314 released catalog breeds. Verified population and marker fields are blank and the classification is `UNKNOWN_IDENTITY`, not confirmed absence. Candidate S2 marker labels are shown separately for the five candidate associations. S2 contains Color-related study labels ASIP, MC1R, TYRP1, CBD103, MITF, PSMB71, and RALY; these labels are retained as published, not reconciled to ShowRing allele nomenclature. The paper does not supply a complete set of all ten ShowRing Color mechanisms. Research coverage is not initialization readiness, and a source observation is not an approved founder frequency.
