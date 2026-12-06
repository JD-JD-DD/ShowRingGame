# Pilot Color synthetic population analysis

**Stage 9F.4 acceptance:** All eleven `pilot-11-v1` profiles are accepted as provisional simulation calibration, and no further pilot frequency refinement is required before Stage 10. Independent locus sampling remains the initial approach. The concerns and limitations below remain open for Alpha feedback and evidence-supported refinement; acceptance does not equate mechanical correctness with proven population realism. See [Color evidence and Stage 10 readiness](../../../ARCHITECTURE/breed-color-evidence.md#stage-9f4-pilot-acceptance-and-stage-10-readiness).

Stage 9F.3, `pilot-11-v1`, seed `showring-pilot-9F3-v1`. From `apps/web`, run:

```powershell
node ../../node_modules/tsx/dist/cli.mjs scripts/analyzePilotColorPopulation.ts > ../../docs/RESEARCH/canine-genetics/dreger-2019/derived/pilot-synthetic-report.json
```

The [detailed JSON](derived/pilot-synthetic-report.json) contains expected and observed allele frequencies and counts, all locus genotype counts, canonical Color identifiers and descriptions, masked allele summaries, normalized components, and each generation's candidate and illustrative cohort counts. This is offline test-local sampling, not production initialization. It uses 10,000 independently sampled diploid candidates per breed and 1,000 offspring candidates per breed in each of three successive generations. Parent selection and locus/parent contributions use deterministic addressed test randomness; selection is with replacement and does not model pedigree, sex, compatibility, reproductive loss timing, or founder correlation. Only H/H is excluded from illustrative subsequent cohorts; no assumption is made that double merle is universally lethal. Founders and offspring are not actual dogs.

Counts below are raw founder candidates out of 10,000. Pigment is normalized visible eumelanin; `none` includes masked pigment. Merle counts are normalized visible patterns, not all M carriers. Maximum z is the largest absolute binomial allele-frequency diagnostic for that breed (20,000 sampled allele copies); zero/one-frequency alleles were checked exactly. Z values are descriptive, not proof of representative sampling or biological realism.

| Breed | Selected observed outcomes | H/H | Exact names / fallback | Max absolute z |
| --- | --- | ---: | --- | ---: |
| LR | 2,937 recessive red; 4,880 black and 2,183 brown visible pigment; 2,937 have A/K masked by E | 0 | 0 / 10,000 | 1.78 |
| GR | 10,000 recessive red; intensity very low/low/medium/high/very high = 418/2,000/3,642/3,029/911 | 0 | 0 / 10,000 | 1.33 |
| WV | 10,000 recessive red; 9,504 Golden Rust and 486 Golden Rust with minimal white; 10 other descriptions use fallback | 0 | 9,990 / 10 | 1.31 |
| DP | 9,611 black-back/tan-point and 389 saddle; 2,940 applicable masks; 160 diluted black and 84 diluted brown | 0 | 0 / 10,000 | 1.41 |
| GW | 36 no white, 955 minimal, 16 Irish, 8,993 piebald; 8,699 roan and 1,237 ticked; 9,598 brown and 400 black visible pigment | 0 | 0 / 10,000 | 2.05 |
| AS | 3,489 visible merle; 7,890 black and 2,027 brown visible pigment; 7,014 black-back/tan-point; 7,941 Irish spotting | 0 | 0 / 10,000 | 2.38 |
| BC | 7,434 solid, 752 agouti, 633 black-back, 478 saddle, 380 dominant yellow, 283 shaded yellow and 40 recessive red; 1,579 visible merle | 0 | 0 / 10,000 | 1.98 |
| GD | 762 harlequin and 1,974 merle patterns; 2,209 dominant yellow and 1,264 applicable brindle; 362 diluted black | 230 | 0 / 10,000 | 2.05 |
| DL | 8,374 Black spotted and 1,584 Liver spotted; 42 fallback; all 10,000 have broad extreme-white/roaning components | 0 | 9,958 / 42 | 2.63 |
| PS | 3,706 recessive red; 6,170 visible black and 55 visible brown; 2,252 piebald; 3,768 dogs have applicable intensity | 0 | 0 / 10,000 | 2.62 |
| QK | 4,976 solid, 2,945 recessive red and 1,200 black-back/tan-point; 7,486 piebald, 2,192 roan and 2,394 ticked | 0 | 0 / 10,000 | 2.57 |

GD H/H offspring candidates in generations 1, 2 and 3 were 14, 16 and 10 of 1,000, respectively; all other breeds produced zero H/H candidates in these draws. Each H/H candidate was excluded before the next illustrative cohort. Every offspring allele was checked against its actual ordered parent and the v1 allele authority. Targeted cases showed E/e carriers producing recessive red, B/b carriers producing brown, and a legacy H/H parent passing H. Two runs produced identical bytes.

## Findings and limitations

- **Mechanical defect:** none identified by these checks. They do not prove absence of defects or evaluate real reproductive viability.
- **Reference-data defect:** none identified; all eleven supplied profiles passed assembly. Sparse exact terminology is intentional: nine breeds use generic fallback for all candidates, and 42 DL cases are outside the two narrow spotted mappings.
- **Calibration concerns:** GD's 230 H/H candidates and its independently mixed M/H, pigment and spotting combinations require viability-aware and correlation review; the 75%-scale QK piebald result, GW spotting/roan mix, DP mask and saddle rates, and other breed distributions require owner/Alpha review. These observations alone do not establish a deviation from real population prevalence.
- **Known v1 limitations:** DL roaning is a functional approximation and cannot model characteristic spot shape, distribution or age development; PS progressive greying, exact GD mantle placement, advanced merle variants and breed population correlations are not represented. Generic terms are not standard compliance or competition-variety decisions.
- **Expected variation:** recessive alleles can remain hidden and be transmitted; low-frequency, nonstandard or unusual outcomes are not automatically defects. Rounding, independent draws and the chosen seed cause sampling variation.
