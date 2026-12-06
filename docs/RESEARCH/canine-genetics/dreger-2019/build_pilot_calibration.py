#!/usr/bin/env python3
"""Join existing reviewed crosswalks and S2; never generate simulation parameters."""
import csv
import argparse
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DERIVED = ROOT / "derived"
REPO = ROOT.parents[3]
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
    parser = argparse.ArgumentParser(description="Assemble research-only S2 evidence for released breeds.")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--all", action="store_true", help="write the complete released-catalog worksheet and progress inventory")
    group.add_argument("--breeds", nargs="+", metavar="CODE", help="write a worksheet for explicitly selected released breed codes")
    args = parser.parse_args()
    with (REPO / "apps/web/prisma/data/breeds.csv").open(encoding="utf-8-sig", newline="") as f: catalog = list(csv.DictReader(f))
    released = [r for r in catalog if r["playable"] == "TRUE" and int(r["release_version"]) <= 19]
    if len(released) != 314 or len({r["code2"] for r in released}) != 314: raise ValueError("Released catalog changed; review release rules.")
    released_names = {r["code2"]: r["breed_name"] for r in released}
    requested = args.breeds if args.breeds else [r["code2"] for r in released] if args.all else PILOTS
    if len(set(requested)) != len(requested) or any(code not in released_names for code in requested): raise ValueError("Breed codes must be unique released catalog identities.")
    selected_codes = requested if not args.breeds else [r["code2"] for r in released if r["code2"] in requested]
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
    names = {code: released_names[code] for code in selected_codes}
    for row in crosswalk:
        code = row["showring_code2"]
        if code not in names: continue
        if row["showring_breed_name"] != names[code]: raise ValueError(f"Crosswalk catalog mismatch: {code}")
        label = row["research_population_label"]
        status = row["match_classification"]
        if not label: continue
        if status in ("DIRECT_MATCH", "DOCUMENTED_ALIAS", "SUBPOPULATION_MATCH") or (code == "LR" and label == "LAB (UK Show)" and status == "AMBIGUOUS"):
            if label in selected[code]: raise ValueError(f"Duplicate selected population: {code} {label}")
            selected[code][label] = row
    if "PS" in names and set(selected["PS"]) != {"SPOO"}: raise ValueError("Standard Poodle must use only SPOO")
    for code in set(PILOTS) & set(names):
        if not any(r["match_classification"] != "AMBIGUOUS" for r in selected[code].values()): raise ValueError(f"Missing verified pilot population: {code}")
    by_population = defaultdict(list)
    for row in observations: by_population[row["original_breed_population"]].append(row)
    output = []
    coverage = {row["showring_code2"]: row for row in read("research_coverage.csv")}
    if set(coverage) != set(released_names): raise ValueError("Coverage inventory must match the released catalog.")
    for code in selected_codes:
        combined_exists = any(r["combined_population"] == "combined" and r["match_classification"] != "AMBIGUOUS" for r in selected[code].values())
        for locus in LOCI:
            entries = []
            for label, identity in sorted(selected[code].items()):
                for obs in by_population[label]:
                    mapping = allele_map.get((obs["original_gene"], obs["original_allele_designation"]))
                    if mapping is None: raise ValueError(f"Missing allele mapping: {label} {obs['original_gene']}/{obs['original_allele_designation']}")
                    if mapping["showring_locus"] != locus: continue
                    if not obs["published_sample_size"].isdigit() or int(obs["published_sample_size"]) == 0 or not obs["published_frequency"]: continue
                    role = "UNRESOLVED_SUBGROUP" if identity["match_classification"] == "AMBIGUOUS" else "COMBINED_PREFERRED" if identity["combined_population"] == "combined" else "SUBGROUP" if combined_exists else "SINGLE_POPULATION"
                    question = QUESTIONS[locus]
                    if role == "UNRESOLVED_SUBGROUP": question += " S1 UK versus S2 UK Show identity remains unresolved; do not treat as verified."
                    entries.append(dict(breed_code2=code, breed_name=names[code], canonical_locus=locus, evidence_status="PUBLISHED_OBSERVATION", research_marker=obs["original_gene"], research_allele=obs["original_allele_designation"], published_frequency=obs["published_frequency"], published_sample_size=obs["published_sample_size"], research_population=label, population_role=role, identity_classification=identity["match_classification"], showring_genotype_version=mapping["showring_genotype_version"], canonical_allele_correspondence=mapping["candidate_alleles"], mapping_classification=mapping["mapping_classification"], source_reference=obs["source_table_reference"], mapping_source_reference=mapping["supporting_source_reference"], identity_source_reference=identity["source_reference"], remaining_calibration_question=question))
            if not entries:
                no_verified = not selected[code] and code not in PILOTS
                question = QUESTIONS[locus] + (" No verified S2 population for this breed; identity or study coverage remains unresolved." if no_verified else "")
                entries.append(dict(breed_code2=code, breed_name=names[code], canonical_locus=locus, evidence_status="NO_VERIFIED_S2_OBSERVATION" if no_verified else "NO_S2_OBSERVATION", research_marker="", research_allele="", published_frequency="", published_sample_size="", research_population="", population_role="", identity_classification="", showring_genotype_version="showring-color-v1", canonical_allele_correspondence="", mapping_classification="", source_reference="https://doi.org/10.1371/journal.pone.0223995.s004", mapping_source_reference="", identity_source_reference="", remaining_calibration_question=question))
            output.extend(entries)
    fields = ["breed_code2", "breed_name", "canonical_locus", "evidence_status", "research_marker", "research_allele", "published_frequency", "published_sample_size", "research_population", "population_role", "identity_classification", "showring_genotype_version", "canonical_allele_correspondence", "mapping_classification", "source_reference", "mapping_source_reference", "identity_source_reference", "remaining_calibration_question"]
    output_name = "catalog_calibration_evidence.csv" if args.all else "selected_calibration_evidence.csv" if args.breeds else "pilot_calibration_evidence.csv"
    with (DERIVED / output_name).open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator="\n"); writer.writeheader(); writer.writerows(output)
    if args.all:
        progress = []
        for code in selected_codes:
            cov = coverage[code]
            selected_rows = [r for r in output if r["breed_code2"] == code and r["evidence_status"] == "PUBLISHED_OBSERVATION" and r["identity_classification"] != "AMBIGUOUS"]
            present = {r["canonical_locus"] for r in selected_rows}
            progress.append(dict(breed_code2=code, breed_name=names[code], pilot_profile="COMPLETED" if code in PILOTS else "NOT_PILOT", verified_dreger_correspondence="YES" if cov["verified_research_populations"] else "NO", correspondence_status=cov["overall_research_coverage"], unresolved_correspondence=cov["outstanding_identity_questions"], verified_populations=cov["verified_research_populations"], candidate_populations=cov["candidate_research_populations"], loci_with_verified_s2=" | ".join(locus for locus in LOCI if locus in present), loci_without_verified_s2=" | ".join(locus for locus in LOCI if locus not in present), additional_evidence_required="YES; S2 is partial and mapping or population calibration requires review", calibration_status="PILOT_ACCEPTED_PROVISIONAL" if code in PILOTS else "NOT_STARTED"))
        with (DERIVED / "catalog_research_progress.csv").open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(progress[0]), lineterminator="\n"); writer.writeheader(); writer.writerows(progress)
    print(f"Breeds={len(selected_codes)}; loci per breed={len(LOCI)}; rows={len(output)}; missing or unverified rows={sum(r['evidence_status'] != 'PUBLISHED_OBSERVATION' for r in output)}; output={output_name}")

if __name__ == "__main__": main()
