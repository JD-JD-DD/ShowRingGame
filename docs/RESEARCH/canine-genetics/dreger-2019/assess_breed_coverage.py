#!/usr/bin/env python3
"""Conservative offline coverage inventory; published S1 abbreviation key is absent."""
import csv
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[3]
CATALOG = REPO / "apps/web/prisma/data/breeds.csv"
DERIVED = ROOT / "derived"
S2 = "https://doi.org/10.1371/journal.pone.0223995.s004"
# These associations were explicitly labelled candidates in this archive's
# earlier cross-source review. They are not verified S1 definitions.
CANDIDATES = {"LR": ("LAB", "Labrador Retriever"), "GR": ("GOLD", "Golden Retriever"), "DP": ("DOBP", "Dobermann Pinscher"), "GD": ("DANE", "Great Dane"), "WV": ("WVIZ", "Wirehaired Vizsla")}
PILOTS = {"LR", "GR", "WV", "DP", "AS", "GD", "BC", "GW", "DL", "PS", "QK"}
COLOR_GENES = {"ASIP", "MC1R", "TYRP1", "CBD103", "MITF", "PSMB71", "RALY"}

def read(path):
    with path.open(encoding="utf-8-sig", newline="") as f: return list(csv.DictReader(f))

def write(name, fields, rows):
    with (DERIVED / name).open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        w.writeheader(); w.writerows(rows)

def main():
    catalog = read(CATALOG)
    released = [r for r in catalog if r["playable"] == "TRUE" and int(r["release_version"]) <= 19]
    if len(released) != 314 or len({r["code2"] for r in released}) != len(released) or any(len(r["code2"]) != 2 or not r["code2"].isalpha() or not r["code2"].isupper() for r in released):
        raise ValueError("Released catalog changed or contains invalid breed identities; re-audit release rules.")
    if not PILOTS <= {r["code2"] for r in released}: raise ValueError("Pilot breed missing from released catalog.")
    s2 = read(DERIVED / "published_allele_frequencies.csv")
    populations = {}
    markers = defaultdict(set)
    for r in s2:
        key = (r["original_breed_identifier"], r["original_breed_population"])
        populations[key] = r
        if r["original_gene"] in COLOR_GENES and r["published_sample_size"].isdigit() and int(r["published_sample_size"]) > 0 and r["published_frequency"]:
            markers[key].add(r["original_gene"])
    if not {item[0] for item in CANDIDATES.values()} <= {key[0] for key in populations}: raise ValueError("Candidate study abbreviation absent from S2.")
    workbook_names = {r["original_breed"] for r in read(DERIVED / "allele_observations.csv")}
    if not {item[1] for item in CANDIDATES.values()} <= workbook_names: raise ValueError("Candidate workbook breed name missing.")
    crosswalk = []
    coverage = []
    for breed in released:
        code, name = breed["code2"], breed["breed_name"]
        candidate = CANDIDATES.get(code)
        options = sorted((key, r) for key, r in populations.items() if key[0] == candidate[0]) if candidate else []
        rationale = "S1 published abbreviation definitions are not archived; candidate association from prior archive review is unverified." if candidate else "S1 published abbreviation definitions are not archived; no verified correspondence can be established offline."
        if options:
            for (identifier, population_label), row in options:
                crosswalk.append(dict(showring_code2=code, showring_breed_name=name, research_identifier=identifier, research_breed_name=candidate[1], research_population=row["original_population"], research_population_label=population_label, combined_population=row["combined_population_designation"], match_classification="AMBIGUOUS", mapping_rationale=rationale, source_reference=f"{S2}; README.md#representative-cross-source-review"))
        else:
            crosswalk.append(dict(showring_code2=code, showring_breed_name=name, research_identifier="", research_breed_name="", research_population="", research_population_label="", combined_population="", match_classification="AMBIGUOUS", mapping_rationale=rationale, source_reference=S2))
        candidate_markers = sorted({marker for key, _ in options for marker in markers[key]})
        coverage.append(dict(showring_code2=code, showring_breed_name=name, verified_research_populations="", candidate_research_populations=" | ".join(key[1] for key, _ in options), available_color_markers="", candidate_s2_markers=" | ".join(candidate_markers), missing_marker_coverage="UNKNOWN: breed correspondence not verified", overall_research_coverage="UNKNOWN_IDENTITY", outstanding_identity_questions=rationale))
    # Inventory every S2 population as unmapped even when it is a candidate above;
    # candidate rows do not make it a verified match. Original labels are intact.
    for (identifier, label), row in sorted(populations.items()):
        crosswalk.append(dict(showring_code2="", showring_breed_name="", research_identifier=identifier, research_breed_name="", research_population=row["original_population"], research_population_label=label, combined_population=row["combined_population_designation"], match_classification="NO_MATCH", mapping_rationale="No verified correspondence; missing published S1 abbreviation definitions. Not an assertion that no match exists.", source_reference=S2))
    write("breed_crosswalk.csv", ["showring_code2", "showring_breed_name", "research_identifier", "research_breed_name", "research_population", "research_population_label", "combined_population", "match_classification", "mapping_rationale", "source_reference"], crosswalk)
    write("research_coverage.csv", ["showring_code2", "showring_breed_name", "verified_research_populations", "candidate_research_populations", "available_color_markers", "candidate_s2_markers", "missing_marker_coverage", "overall_research_coverage", "outstanding_identity_questions"], coverage)
    counts = Counter(r["match_classification"] for r in crosswalk)
    print(f"Released={len(released)}; verified=0; candidate breeds={len(CANDIDATES)}; S2 population labels={len(populations)}; crosswalk rows={len(crosswalk)}; classifications={dict(counts)}; pilots={len(PILOTS)}")
    print("S2 study marker labels: " + ", ".join(sorted({gene for genes in markers.values() for gene in genes})))

if __name__ == "__main__": main()
