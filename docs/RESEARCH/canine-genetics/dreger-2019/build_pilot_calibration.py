#!/usr/bin/env python3
"""Join existing reviewed crosswalks and S2; never generate simulation parameters."""
import csv
import argparse
import json
import hashlib
from decimal import Decimal, InvalidOperation
from collections import Counter, defaultdict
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

def prepared_batch(path, released_names, coverage, worksheet):
    """Validate one optional offline batch before recording research progress."""
    if not path.exists(): return set()
    batch = json.loads(path.read_text(encoding="utf-8"))
    with (REPO / "apps/web/prisma/data/breed_color_founder_frequencies.csv").open(encoding="utf-8-sig", newline="") as f: canonical_pilot = [r for r in csv.DictReader(f) if r["breed_code2"] == "LR" and r["dataset_revision"] == "pilot-11-v1"]
    allele_sets = {locus: {r["allele"] for r in canonical_pilot if r["locus"] == locus} for locus in LOCI}
    with (REPO / "apps/web/prisma/data/breed_color_spotting_expression.csv").open(encoding="utf-8-sig", newline="") as f: states = {r["genetic_state"] for r in csv.DictReader(f) if r["breed_code2"] == "LR" and r["dataset_revision"] == "pilot-11-v1"}
    if any(not v for v in allele_sets.values()) or len(states) != 10: raise ValueError("Canonical pilot allele or spotting records are incomplete; run the existing readiness validator.")
    profiles = batch["profiles"]
    codes = [r["breed_code2"] for r in profiles]
    if len(set(codes)) != len(codes) or any(c in PILOTS or c not in released_names or not coverage[c]["verified_research_populations"] for c in codes): raise ValueError("Batch must contain unique verified nonpilot released breeds.")
    for profile in profiles:
        code = profile["breed_code2"]
        if profile["breed_name"] != released_names[code] or profile["research_population"] != coverage[code]["verified_research_populations"] or set(profile["loci"]) != set(LOCI): raise ValueError(f"Invalid batch identity or loci: {code}")
        for locus, allowed in allele_sets.items():
            item = profile["loci"][locus]
            if set(item["frequencies"]) != set(allowed) or item["classification"] not in ("MEASURED", "INFERRED", "ESTIMATED", "ASSUMED") or not item["rationale"]: raise ValueError(f"Invalid batch allele or rationale: {code} {locus}")
            try: values = [Decimal(str(v)) for v in item["frequencies"].values()]
            except InvalidOperation as e: raise ValueError(f"Invalid frequency: {code} {locus}") from e
            if any(not v.is_finite() or v < 0 or v > 1 for v in values) or sum(values) != 1: raise ValueError(f"Invalid batch frequency sum: {code} {locus}")
            observed = [r for r in worksheet if r["breed_code2"] == code and r["canonical_locus"] == locus and r["evidence_status"] == "PUBLISHED_OBSERVATION" and r["population_role"] in ("COMBINED_PREFERRED", "SINGLE_POPULATION")]
            expected_refs = {r["source_reference"] for r in observed}
            expected_samples = {(r["research_population"], r["published_sample_size"]) for r in observed}
            if set(item["s2_source_rows"]) != expected_refs or {(r["population"], r["n"]) for r in item["s2_population_sample_sizes"]} != expected_samples: raise ValueError(f"Batch research provenance differs from worksheet: {code} {locus}")
            supplemental = {r["source_reference"] for r in worksheet if r["breed_code2"] == code and r["canonical_locus"] == locus and r["evidence_status"] == "PUBLISHED_OBSERVATION" and r["identity_classification"] != "AMBIGUOUS"}
            if not set(item.get("supplemental_source_rows", [])) <= supplemental: raise ValueError(f"Batch supplemental reference not verified: {code} {locus}")
        spot = profile["spotting_expression"]
        if set(spot["states"]) != states or not set(spot["states"].values()) <= {"NONE", "MINIMAL", "IRISH", "PIEBALD", "EXTREME_WHITE"} or spot["classification"] not in ("DOCUMENTED", "INFERRED", "ASSUMED") or not spot["rationale"]: raise ValueError(f"Invalid batch spotting context: {code}")
        if not profile["breed_specific_evidence"]["source"].startswith("https://") or not profile["terminology_considerations"]: raise ValueError(f"Missing batch evidence or terminology: {code}")
    return set(codes)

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
        prepared = {}
        for batch_number in (1, 2, 3, 4):
            codes = prepared_batch(DERIVED / f"calibration_batch_10b_{batch_number}.json", released_names, coverage, output)
            if set(prepared) & codes: raise ValueError("A breed occurs in multiple calibration batches.")
            prepared.update({code: batch_number for code in codes})
        # A matching manifest is emitted only after the canonical authoring and readiness
        # authorities have validated this exact set of CSV bytes; it is not activation.
        release_revision = "release-1b-initial-v1"
        data_dir = REPO / "apps/web/prisma/data"
        freq_file = data_dir / "breed_color_founder_frequencies.csv"
        spot_file = data_dir / "breed_color_spotting_expression.csv"
        with freq_file.open(encoding="utf-8-sig", newline="") as f: authored_freq = Counter(r["breed_code2"] for r in csv.DictReader(f) if r["dataset_revision"] == release_revision)
        with spot_file.open(encoding="utf-8-sig", newline="") as f: authored_spot = Counter(r["breed_code2"] for r in csv.DictReader(f) if r["dataset_revision"] == release_revision)
        manifest_path = DERIVED / "initial_release_readiness.json"
        manifest_ok = False
        if manifest_path.exists():
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            expected_target = {code for code in selected_codes if coverage[code]["verified_research_populations"]}
            expected_files = {"breed_color_sources.csv", "breed_color_allele_evidence.csv", "breed_color_founder_frequencies.csv", "breed_color_spotting_expression.csv", "breed_color_terminology.csv"}
            hashes = manifest.get("canonicalCsvSha256", {})
            manifest_ok = (manifest.get("revision") == release_revision and manifest.get("genotypeVersion") == "showring-color-v1" and manifest.get("phenotypeVersion") == "showring-color-phenotype-v1" and set(manifest.get("breedCodes", [])) == expected_target and len(manifest.get("breedCodes", [])) == len(expected_target) and set(hashes) == expected_files and all(hashlib.sha256((data_dir / name).read_bytes()).hexdigest() == value for name, value in hashes.items()))
        for code in selected_codes:
            cov = coverage[code]
            selected_rows = [r for r in output if r["breed_code2"] == code and r["evidence_status"] == "PUBLISHED_OBSERVATION" and r["identity_classification"] != "AMBIGUOUS"]
            present = {r["canonical_locus"] for r in selected_rows}
            authored = authored_freq[code] == 30 and authored_spot[code] == 10
            progress.append(dict(breed_code2=code, breed_name=names[code], pilot_profile="COMPLETED" if code in PILOTS else "NOT_PILOT", verified_dreger_correspondence="YES" if cov["verified_research_populations"] else "NO", initial_release_scope="TARGET_RESEARCH_SUPPORTED" if cov["verified_research_populations"] else "DEFERRED_RESEARCH_BACKLOG", correspondence_status=cov["overall_research_coverage"], unresolved_correspondence=cov["outstanding_identity_questions"], verified_populations=cov["verified_research_populations"], candidate_populations=cov["candidate_research_populations"], loci_with_verified_s2=" | ".join(locus for locus in LOCI if locus in present), loci_without_verified_s2=" | ".join(locus for locus in LOCI if locus not in present), additional_evidence_required="YES; S2 is partial and mapping or population calibration requires review", calibration_status="PILOT_ACCEPTED_PROVISIONAL" if code in PILOTS else f"BATCH_10B_{prepared[code]}_ACCEPTED_PROVISIONAL" if prepared.get(code) in (1, 2) else f"BATCH_10B_{prepared[code]}_PREPARED_PROVISIONAL" if prepared.get(code) in (3, 4) else "NOT_STARTED", canonical_data_status="AUTHORED" if authored else "INCOMPLETE" if authored_freq[code] or authored_spot[code] else "NOT_AUTHORED", reference_data_readiness="VALIDATED" if authored and manifest_ok and cov["verified_research_populations"] else "NOT_VALIDATED", production_activation_status="PENDING" if cov["verified_research_populations"] else "DEFERRED"))
        with (DERIVED / "catalog_research_progress.csv").open("w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(progress[0]), lineterminator="\n"); writer.writeheader(); writer.writerows(progress)
    print(f"Breeds={len(selected_codes)}; loci per breed={len(LOCI)}; rows={len(output)}; missing or unverified rows={sum(r['evidence_status'] != 'PUBLISHED_OBSERVATION' for r in output)}; output={output_name}")

if __name__ == "__main__": main()
