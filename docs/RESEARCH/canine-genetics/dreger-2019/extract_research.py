#!/usr/bin/env python3
"""Offline extraction of the archived OOXML research files; no application imports."""
import csv
import hashlib
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "derived"
SOURCES = {
    "Breed_Paper_Data_Upload_100319.xlsx": "f9bc5d2db968dbb9f173a24aeb103b3696e49d24567e387d953293467daece14",
    "pone.0223995.s004.docx": "7d19a45cd0a4e07fdb65f9ce91218d33a4b0bddc4c7b6459521737740366111e",
    "pone.0223995.s005.docx": "21a8ae7efc8d45586fc7c49837c4e6816ce722888de96594b01bc8c54ecc16fc",
}
X = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
# Exact workbook columns; no biological allele mapping is inferred.
MARKERS = ["ASIP_yellow-tan", "ASIP_black-and-tan", "ASIP_recessive_black", "MC1R_Em", "MC1R_Eg", "MC1R_e", "CBD103", "TYRP1_bc", "TYRP1_bs", "MITF_SINE", "PSMB7", "RALY", "FGF5", "KRT71", "T-box_transcription_factor", "Skull_shape_CFA32_8196098", "Ear_morphology_chr10_11072007"]
WORKBOOK = "https://doi.org/10.5061/dryad.ghx3ffbj4"
S2 = "https://doi.org/10.1371/journal.pone.0223995.s004"

def verify_sources():
    for name, expected in SOURCES.items():
        actual = hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
        if actual != expected:
            raise ValueError(f"Source checksum mismatch: {name}: {actual}")

def workbook_rows():
    with ZipFile(ROOT / "Breed_Paper_Data_Upload_100319.xlsx") as z:
        shared = ET.fromstring(z.read("xl/sharedStrings.xml"))
        strings = ["".join(t.text or "" for t in item.iter(X + "t")) for item in shared]
        with z.open("xl/worksheets/sheet1.xml") as f:
            for _, row in ET.iterparse(f, events=("end",)):
                if row.tag != X + "row":
                    continue
                values = [""] * 18
                for cell in row.findall(X + "c"):
                    col = re.match(r"([A-Z]+)", cell.attrib["r"]).group(1)
                    index = 0
                    for char in col: index = index * 26 + ord(char) - 64
                    value = cell.find(X + "v")
                    raw = value.text if value is not None and value.text is not None else ""
                    values[index - 1] = strings[int(raw)] if cell.get("t") == "s" and raw else raw
                yield values
                row.clear()

def write_csv(name, headers, rows):
    with (OUT / name).open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(headers)
        writer.writerows(rows)

def population_name(sample):
    group, separator, serial = sample.rpartition("_")
    if not separator or not serial.isdigit():
        raise ValueError(f"Unrecognized sample identifier: {sample!r}")
    breed, has_population, population = group.partition("^")
    return breed, population if has_population else ""

def extract_workbook():
    rows = iter(workbook_rows())
    headers = next(rows)
    if headers[0] != "Sample name" or headers[1:] != MARKERS:
        raise ValueError("Workbook column structure changed")
    rows = list(rows)
    # Count only columns that are consistently two-symbol across the entire
    # workbook, using raw nucleotide or insertion/deletion symbols. A column
    # containing a third symbol remains entirely unresolved rather than
    # choosing a presumed valid pair from the data.
    encodings = {}
    for index, marker in enumerate(MARKERS, 1):
        calls = {row[index] for row in rows if row[index] not in ("", "-")}
        symbols = set("".join(calls))
        valid = all(len(call) == 2 for call in calls) and (symbols <= set("ACGT") or symbols <= set("ID")) and len(symbols) == 2
        encodings[marker] = "".join(sorted(symbols)) if valid else ""
    groups = defaultdict(lambda: defaultdict(Counter))
    sample_counts = Counter()
    sample_ids = set()
    unresolved = []
    total = 0
    duplicate_labels = 0
    for row_index, row in enumerate(rows, 2):
        sample = row[0]
        if sample in sample_ids: duplicate_labels += 1
        sample_ids.add(sample)
        breed, population = population_name(sample)
        key = (breed, population)
        sample_counts[key] += 1
        total += 1
        for marker, call in zip(headers[1:], row[1:]):
            if call in ("", "-"):
                groups[key][marker]["missing"] += 1
            elif encodings[marker] and len(call) == 2 and all(char in encodings[marker] for char in call):
                groups[key][marker]["tested"] += 1
                for allele in call: groups[key][marker][allele] += 1
            else:
                groups[key][marker]["unresolved"] += 1
                unresolved.append((row_index, sample, breed, population, marker, call, "outside observed biallelic encoding; interpretation unresolved", WORKBOOK))
    output = []
    for (breed, population), markers in sorted(groups.items()):
        for marker, counts in markers.items():
            tested, missing, unknown = counts["tested"], counts["missing"], counts["unresolved"]
            assert tested + missing + unknown == sample_counts[(breed, population)]
            assert sum(counts[a] for a in encodings[marker]) == 2 * tested
            if not encodings[marker]:
                output.append((breed, population, marker, "", 0, missing, unknown, "", "", "", WORKBOOK))
            for allele in encodings[marker]:
                number = counts[allele]
                freq = f"{number / (2 * tested):.12f}" if tested else ""
                assert not tested or 0 <= number <= 2 * tested
                output.append((breed, population, marker, allele, tested, missing, unknown, number, 2 * tested, freq, WORKBOOK))
    write_csv("allele_observations.csv", ["original_breed", "original_population", "tested_marker", "raw_allele_symbol", "tested_individuals", "missing_untested_individuals", "unresolved_individuals", "allele_count", "callable_alleles", "calculated_frequency", "source_reference"], output)
    write_csv("unresolved_genotypes.csv", ["workbook_row", "sample_id", "original_breed", "original_population", "tested_marker", "original_genotype", "reason", "source_reference"], unresolved)
    return total, len({k[0] for k in sample_counts}), len(sample_counts), len(output), len(unresolved), duplicate_labels

def cells(row):
    result = []
    for cell in row.findall(W + "tc"):
        text = "".join(node.text or "" for node in cell.iter(W + "t"))
        span = cell.find(f"{W}tcPr/{W}gridSpan")
        result.extend([text] * (int(span.get(W + "val")) if span is not None else 1))
    return result

def extract_s2():
    with ZipFile(ROOT / "pone.0223995.s004.docx") as z:
        doc = ET.fromstring(z.read("word/document.xml"))
    tables = doc.findall(".//" + W + "tbl")
    if len(tables) != 5: raise ValueError("S2 table structure changed")
    output = []
    for table_index, table in enumerate(tables):
        table_rows = [cells(row) for row in table.findall(W + "tr")]
        gene, labels = table_rows[:2]
        for row_index, row in enumerate(table_rows[2:], 3):
            if len(row) != len(labels) or len(gene) != len(labels): raise ValueError(f"S2 table {table_index + 1} row {row_index}: unexpected grid")
            original = row[0]
            if not original: continue
            group = ""; sample_size = ""
            for i in range(1, len(labels)):
                if labels[i] == "n" and (i == 1 or labels[i - 1] != "n"):
                    group = gene[i].strip(); sample_size = row[i]
                elif labels[i] == "n":
                    continue
                elif labels[i] and group:
                    match = re.fullmatch(r"(.+?)\s+\((.+)\)", original)
                    combined = original.endswith(" combined")
                    breed = original[:-9] if combined else match.group(1) if match else original
                    population = match.group(2) if match else ""
                    output.append((original, breed, population, "combined" if combined else "", group, labels[i], sample_size, row[i], f"{S2}#table-{chr(97 + table_index)}-row-{row_index}"))
    write_csv("published_allele_frequencies.csv", ["original_breed_population", "original_breed_identifier", "original_population", "combined_population_designation", "original_gene", "original_allele_designation", "published_sample_size", "published_frequency", "source_table_reference"], output)
    return len(output)

def main():
    verify_sources()
    OUT.mkdir(exist_ok=True)
    result = extract_workbook()
    published = extract_s2()
    verify_sources()
    print(f"Workbook rows={result[0]}, breed labels={result[1]}, breed/population groups={result[2]}, markers={len(MARKERS)}, allele rows={result[3]}, unresolved calls={result[4]}, repeated sample labels={result[5]}, S2 rows={published}")

if __name__ == "__main__": main()
