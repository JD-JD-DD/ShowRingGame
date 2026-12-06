#!/usr/bin/env python3
"""Offline S1/S2 identity assessment; uncertain identities remain unresolved."""
import csv
import hashlib
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[3]
DERIVED = ROOT / "derived"
S1_FILE = ROOT / "pone.0223995.s003.docx"
S1_SHA256 = "998df75b9c91423cd394d1778ab148653399447fadeac8ac427dbbb853664f55"
S1 = "https://doi.org/10.1371/journal.pone.0223995.s003"
S2 = "https://doi.org/10.1371/journal.pone.0223995.s004"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
PILOTS = {"LR", "GR", "WV", "DP", "AS", "GD", "BC", "GW", "DL", "PS", "QK"}
COLOR_GENES = {"ASIP", "MC1R", "TYRP1", "CBD103", "MITF", "PSMB71", "RALY"}
# Explicit physical-variety records, retained for review rather than merging identities.
VARIETIES = {"DH": ("DACH", "Dachshund"), "PM": ("MPOO", "Poodle (Miniature)"), "TP": ("TPOO", "Poodle (Toy)")}
# Reviewed naming correspondences; these never change catalog identity.
DOCUMENTED_ALIASES = {
    "DP": ("Doberman Pinscher", "DOBP", "Dobermann Pinscher", "https://www.fci.be/en/nomenclature/DOBERMANN-143.html"),
    "PS": ("Poodle Standard", "SPOO", "Poodle (Standard)", "https://www.akc.org/dog-breeds/poodle-standard/"),
    "SP": ("Spinone Italiano", "SPIN", "Italian Spinone", "https://www.fci.be/en/nomenclature/ITALIAN-SPINONE-165.html"),
    "SI": ("Shiba Inu", "SHIB", "Japanese Shiba Inu", "https://ngdc.cncb.ac.cn/idog/dogph/breed/getBreedDetail.action?breedId=217"),
    "CR": ("Curly-Coated Retriever", "CCRT", "Curly Coated Retriever", S1),
    "FR": ("Flat-Coated Retriever", "FCR", "Flat Coated Retriever", S1),
}

def read(path):
    with path.open(encoding="utf-8-sig", newline="") as f: return list(csv.DictReader(f))

def write(name, fields, rows):
    with (DERIVED / name).open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        w.writeheader(); w.writerows(rows)

def read_s1():
    if hashlib.sha256(S1_FILE.read_bytes()).hexdigest() != S1_SHA256:
        raise ValueError("S1 checksum differs from documented source; review before extraction.")
    with ZipFile(S1_FILE) as z: doc = ET.fromstring(z.read("word/document.xml"))
    tables = doc.findall(".//" + W + "tbl")
    if len(tables) != 1: raise ValueError("Unexpected S1 table count")
    result = []
    for i, row in enumerate(tables[0].findall(W + "tr"), 1):
        cells = ["".join(t.text or "" for t in c.iter(W + "t")) for c in row.findall(W + "tc")]
        if i == 1:
            if cells != ["Breed", "Abbreviation", "Clade", "n"]: raise ValueError("Unexpected S1 headings")
            continue
        if len(cells) != 4 or not cells[0] or not cells[1] or not cells[3].isdigit(): raise ValueError(f"Invalid S1 row {i}")
        result.append(dict(original_breed_name=cells[0], original_abbreviation=cells[1], phylogenetic_clade=cells[2], published_sample_count=cells[3], source_reference=f"{S1}#row-{i}"))
    return result

def group_id(abbreviation):
    return re.sub(r" \([^()]+\)$", "", abbreviation).upper()

def base_name(row):
    name, abbreviation = row["original_breed_name"], row["original_abbreviation"]
    if re.search(r" \([^()]+\)$", abbreviation) and re.search(r" \([^()]+\)$", name):
        return re.sub(r" \([^()]+\)$", "", name)
    return name

def main():
    catalog = read(REPO / "apps/web/prisma/data/breeds.csv")
    released = [r for r in catalog if r["playable"] == "TRUE" and int(r["release_version"]) <= 19]
    if len(released) != 314 or len({r["code2"] for r in released}) != 314 or any(not re.fullmatch(r"[A-Z]{2}", r["code2"]) for r in released): raise ValueError("Released catalog changed or contains invalid codes; re-audit release rules.")
    if not PILOTS <= {r["code2"] for r in released}: raise ValueError("Pilot missing from catalog")
    definitions = read_s1()
    write("study_breed_definitions.csv", ["original_breed_name", "original_abbreviation", "phylogenetic_clade", "published_sample_count", "source_reference"], definitions)
    by_id = defaultdict(list)
    by_name = defaultdict(set)
    for row in definitions:
        identifier = group_id(row["original_abbreviation"])
        by_id[identifier].append(row)
        by_name[base_name(row).casefold()].add(identifier)
    s2 = read(DERIVED / "published_allele_frequencies.csv")
    populations = {}
    markers = defaultdict(set)
    for row in s2:
        key = (row["original_breed_identifier"].upper(), row["original_breed_population"])
        populations[key] = row
        if row["original_gene"] in COLOR_GENES and row["published_sample_size"].isdigit() and int(row["published_sample_size"]) > 0 and row["published_frequency"]:
            markers[key].add(row["original_gene"])
    crosswalk, coverage, linked = [], [], set()
    for breed in released:
        code, name = breed["code2"], breed["breed_name"]
        matches = by_name.get(name.casefold(), set())
        candidate, classification, reason = None, "AMBIGUOUS", "No exact S1 breed name; alias, absence, or variety relationship requires review."
        support_reference = ""
        if len(matches) == 1:
            candidate = next(iter(matches)); classification = "DIRECT_MATCH"; reason = "S1 breed name matches catalog name (case-insensitive); breed identity only."
        elif len(matches) > 1:
            reason = "Multiple S1 identifiers share this breed name."
        elif code in DOCUMENTED_ALIASES:
            expected_catalog, candidate, expected_s1, support_reference = DOCUMENTED_ALIASES[code]
            if name != expected_catalog or len(by_id[candidate]) != 1 or by_id[candidate][0]["original_breed_name"] != expected_s1:
                raise ValueError(f"Documented correspondence no longer matches catalog and S1: {code}")
            classification = "DOCUMENTED_ALIAS"; reason = ("Owner-approved research correspondence with cited breed reference; no change to catalog or breeding identity." if code in PILOTS else "Documented research naming correspondence; no change to catalog or breeding identity.")
        elif code in VARIETIES:
            candidate, expected = VARIETIES[code]
            if not any(expected.casefold() in row["original_breed_name"].casefold() for row in by_id[candidate]): raise ValueError(f"Missing expected S1 variety {code}")
            classification = "VARIETY_REVIEW_REQUIRED"; reason = "S1 explicitly names a physical variety; catalog/competition identity relationship requires review."
        options = sorted((key, value) for key, value in populations.items() if key[0] == candidate) if candidate else []
        verified_labels, candidate_labels, available, candidate_markers, questions = [], [], set(), set(), []
        if options:
            for key, row in options:
                research_label = key[1]
                entries = by_id[candidate]
                exact_population = [item for item in entries if item["original_abbreviation"].casefold() == research_label.casefold()]
                combined = research_label.lower().endswith(" combined")
                # A multi-population S2 label may only be verified when it has an
                # exact S1 abbreviation; a combined aggregate is explicitly labeled.
                row_class, row_reason = classification, reason
                if classification == "DIRECT_MATCH" and len(entries) > 1 and not combined:
                    if len(exact_population) == 1:
                        row_class = "SUBPOPULATION_MATCH"; row_reason = "Exact S1 population abbreviation and breed name."
                    else:
                        row_class = "AMBIGUOUS"; row_reason = "Breed matches S1, but S2 population label does not exactly match an S1 abbreviation."
                chosen = exact_population or entries
                original_names = " | ".join(dict.fromkeys(item["original_breed_name"] for item in chosen))
                if row_class in ("DIRECT_MATCH", "DOCUMENTED_ALIAS", "SUBPOPULATION_MATCH"):
                    verified_labels.append(research_label); available.update(markers[key]); linked.add(key)
                else:
                    candidate_labels.append(research_label); candidate_markers.update(markers[key]); questions.append(f"{research_label}: {row_reason}")
                crosswalk.append(dict(showring_code2=code, showring_breed_name=name, research_identifier=row["original_breed_identifier"], research_breed_name=original_names, research_population=row["original_population"], research_population_label=research_label, combined_population="combined" if combined else "", match_classification=row_class, mapping_rationale=row_reason, source_reference=f"{S1}; {S2}" + (f"; {support_reference}" if support_reference else "")))
        else:
            if candidate and classification == "DIRECT_MATCH": reason = "S1 breed name matches; no verified corresponding S2 identifier."
            questions.append(reason)
            crosswalk.append(dict(showring_code2=code, showring_breed_name=name, research_identifier=candidate or "", research_breed_name=" | ".join(r["original_breed_name"] for r in by_id.get(candidate, [])), research_population="", research_population_label="", combined_population="", match_classification=classification, mapping_rationale=reason, source_reference=S1))
        if classification in ("AMBIGUOUS", "VARIETY_REVIEW_REQUIRED") and not questions: questions.append(reason)
        coverage.append(dict(showring_code2=code, showring_breed_name=name, verified_research_populations=" | ".join(verified_labels), candidate_research_populations=" | ".join(candidate_labels), available_color_markers=" | ".join(sorted(available)), candidate_s2_markers=" | ".join(sorted(candidate_markers)), missing_marker_coverage="S2 does not cover all v1 mechanisms; unspecified or unverified is not absence", overall_research_coverage="VERIFIED_S2_PARTIAL" if verified_labels else "VERIFIED_S1_ONLY" if classification in ("DIRECT_MATCH", "DOCUMENTED_ALIAS") else "VARIETY_REVIEW_REQUIRED" if classification == "VARIETY_REVIEW_REQUIRED" else "UNKNOWN_IDENTITY", outstanding_identity_questions=" | ".join(dict.fromkeys(questions))))
    for key, row in sorted(populations.items()):
        if key in linked: continue
        entries = by_id.get(key[0], [])
        is_wild = bool(entries) and all(r["phylogenetic_clade"].strip() == "Wild" for r in entries)
        classification = "NO_MATCH" if is_wild else "AMBIGUOUS"
        reason = "S1 identifies wild canid populations, not catalog dog breeds." if is_wild else "S2 population not linked to a verified catalog identity; requires S1/S2 and variety review."
        combined = key[1].lower().endswith(" combined")
        crosswalk.append(dict(showring_code2="", showring_breed_name="", research_identifier=row["original_breed_identifier"], research_breed_name=" | ".join(dict.fromkeys(r["original_breed_name"] for r in entries)), research_population=row["original_population"], research_population_label=key[1], combined_population="combined" if combined else "", match_classification=classification, mapping_rationale=reason, source_reference=f"{S1}; {S2}"))
    write("breed_crosswalk.csv", ["showring_code2", "showring_breed_name", "research_identifier", "research_breed_name", "research_population", "research_population_label", "combined_population", "match_classification", "mapping_rationale", "source_reference"], crosswalk)
    write("research_coverage.csv", ["showring_code2", "showring_breed_name", "verified_research_populations", "candidate_research_populations", "available_color_markers", "candidate_s2_markers", "missing_marker_coverage", "overall_research_coverage", "outstanding_identity_questions"], coverage)
    print(f"S1 rows={len(definitions)}; released={len(released)}; verified S2 breeds={sum(bool(r['verified_research_populations']) for r in coverage)}; S2 population labels={len(populations)}; crosswalk classes={dict(Counter(r['match_classification'] for r in crosswalk))}")
    print(f"Coverage classes={dict(Counter(r['overall_research_coverage'] for r in coverage))}; pilots={len(PILOTS)}")

if __name__ == "__main__": main()
