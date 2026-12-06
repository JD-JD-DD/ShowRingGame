#!/usr/bin/env python3
"""Join existing reviewed crosswalks and S2; never generate simulation parameters."""
import csv
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DERIVED = ROOT / "derived"
PILOTS = ["LR", "GR", "WV", "DP", "AS", "GD", "BC", "GW", "DL", "PS", "QK"]
LOCI = ["A", "B", "D", "E", "K", "M", "S", "I", "T/R", "H"]
QUESTIONS = {
    "A": "Historical ASIP and RALY results do not uniquely resolve modern haplotypes; obtain supporting evidence.",
    "B": "Brown variants are consolidated; rounded marginals and untested TYRP1 variants prevent exact conversion.",
    "D": "S2 does not test MLPH dilution; obtain breed-specific evidence.",
    "E": "Preserve unsupported EG and tested-only wild-type limitations; assess available evidence.",
    "K": "KB or kbr is combined; obtain evidence before estimating individual allele frequencies.",
    "M": "S2 does not test PMEL merle; obtain breed-specific evidence and address viability separately.",
    "S": "MITF SINE observations do not establish v1 functional allele distribution or S expression mappings.",
    "I": "S2 does not measure the v1 functional intensity locus; research intensity variation.",
    "T/R": "S2 does not test ticking/roaning; published T is a tail marker and is excluded.",
    "H": "S2 orientation is source-specific and frequencies are rounded; review evidence and viability separately.",
}

def read(name):
    with (DERIVED / name).open(encoding="utf-8-sig", newline="") as f: return list(csv.DictReader(f))

def main():
    crosswalk = read("breed_crosswalk.csv")
    allele_rows = read("allele_crosswalk.csv")
    observations = read("published_allele_frequencies.csv")
    allele_map = {(r["original_research_marker"], r["original_allele_designation"]): r for r in allele_rows}
    if len(allele_map) != len(allele_rows): raise ValueError("Duplicate allele mapping")
    dane = {(r["original_allele_designation"], r["published_frequency"]) for r in observations if r["original_breed_population"] == "DANE" and r["original_gene"] == "PSMB71"}
    if dane != {("H", "0.79"), ("h", "0.21")}: raise ValueError("S2 DANE PSMB71 evidence changed")
    for research, modeled in (("H", "h"), ("h", "H")):
        r = allele_map[("PSMB71", research)]
        if r["candidate_alleles"] != modeled or r["mapping_classification"] != "DIRECT_EQUIVALENT": raise ValueError("PSMB71 mapping not resolved as documented")
    selected = defaultdict(dict)
    names = {}
    for row in crosswalk:
        code = row["showring_code2"]
        if code not in PILOTS: continue
        names[code] = row["showring_breed_name"]
        label = row["research_population_label"]
        status = row["match_classification"]
        if not label: continue
        if status in ("DIRECT_MATCH", "DOCUMENTED_ALIAS", "SUBPOPULATION_MATCH") or (code == "LR" and label == "LAB (UK Show)" and status == "AMBIGUOUS"):
            if label in selected[code]: raise ValueError(f"Duplicate selected population: {code} {label}")
            selected[code][label] = row
    if set(names) != set(PILOTS): raise ValueError("Missing pilot breed identity")
    if set(selected["PS"]) != {"SPOO"}: raise ValueError("Standard Poodle must use only SPOO")
    for code in PILOTS:
        if not any(r["match_classification"] != "AMBIGUOUS" for r in selected[code].values()): raise ValueError(f"Missing verified pilot population: {code}")
    by_population = defaultdict(list)
    for row in observations: by_population[row["original_breed_population"]].append(row)
    output = []
    for code in PILOTS:
        combined_exists = any(r["combined_population"] == "combined" and r["match_classification"] != "AMBIGUOUS" for r in selected[code].values())
        for locus in LOCI:
            entries = []
            for label, identity in sorted(selected[code].items()):
                for obs in by_population[label]:
                    mapping = allele_map.get((obs["original_gene"], obs["original_allele_designation"]))
                    if mapping is None: raise ValueError(f"Missing allele mapping: {label} {obs['original_gene']}/{obs['original_allele_designation']}")
                    if mapping["showring_locus"] != locus: continue
                    role = "UNRESOLVED_SUBGROUP" if identity["match_classification"] == "AMBIGUOUS" else "COMBINED_PREFERRED" if identity["combined_population"] == "combined" else "SUBGROUP" if combined_exists else "SINGLE_POPULATION"
                    question = QUESTIONS[locus]
                    if role == "UNRESOLVED_SUBGROUP": question += " S1 UK versus S2 UK Show identity remains unresolved; do not treat as verified."
                    entries.append(dict(breed_code2=code, breed_name=names[code], canonical_locus=locus, evidence_status="PUBLISHED_OBSERVATION", research_marker=obs["original_gene"], research_allele=obs["original_allele_designation"], published_frequency=obs["published_frequency"], published_sample_size=obs["published_sample_size"], research_population=label, population_role=role, identity_classification=identity["match_classification"], showring_genotype_version=mapping["showring_genotype_version"], canonical_allele_correspondence=mapping["candidate_alleles"], mapping_classification=mapping["mapping_classification"], source_reference=obs["source_table_reference"], mapping_source_reference=mapping["supporting_source_reference"], identity_source_reference=identity["source_reference"], remaining_calibration_question=question))
            if not entries:
                entries.append(dict(breed_code2=code, breed_name=names[code], canonical_locus=locus, evidence_status="NO_S2_OBSERVATION", research_marker="", research_allele="", published_frequency="", published_sample_size="", research_population="", population_role="", identity_classification="", showring_genotype_version="showring-color-v1", canonical_allele_correspondence="", mapping_classification="", source_reference="https://doi.org/10.1371/journal.pone.0223995.s004", mapping_source_reference="", identity_source_reference="", remaining_calibration_question=QUESTIONS[locus]))
            output.extend(entries)
    fields = ["breed_code2", "breed_name", "canonical_locus", "evidence_status", "research_marker", "research_allele", "published_frequency", "published_sample_size", "research_population", "population_role", "identity_classification", "showring_genotype_version", "canonical_allele_correspondence", "mapping_classification", "source_reference", "mapping_source_reference", "identity_source_reference", "remaining_calibration_question"]
    with (DERIVED / "pilot_calibration_evidence.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator="\n"); writer.writeheader(); writer.writerows(output)
    print(f"Pilot breeds={len(PILOTS)}; loci per breed={len(LOCI)}; rows={len(output)}; explicit no-S2 rows={sum(r['evidence_status']=='NO_S2_OBSERVATION' for r in output)}")

if __name__ == "__main__": main()
