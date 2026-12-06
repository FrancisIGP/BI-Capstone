#!/usr/bin/env python3
"""Rebuild public/data/*.json from the Excel source files in data/.

Usage:
    pip install openpyxl
    python scripts/build_data.py                 # write public/data/*.json + manifest.json
    python scripts/build_data.py --check         # rebuild in memory and compare with public/data
    python scripts/build_data.py --out some/dir  # write somewhere else

Every output dataset has the shape
    {"id", "title", "unit", "source", "sheet", "rows": [{"item", "period", "value"}]}
so the React app can read all groups the same way.
"""
import argparse, hashlib, json, math, re, sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = ROOT / "public" / "data"

FILES = {
    "worldbank": ["GDP CURRENT USD.xlsx", "GDP GROWTH ANNUAL % .xlsx", "GDP per Capita Current USD.xlsx"],
    "national": ["01Summary_2018PSNA_Qrt_15.xlsx"],
    "regional": ["2018-2025 GRDP_Reg_(with NIR as of April 2026).xlsx"],
    "cpi": ["CPI Regional Index.xlsx"],
    "household": ["Household Expenditure.xlsx"],
    "expenditure": ["Regional Expenditure.xlsx"],
}


# ----------------------------------------------------------------- helpers
def grid(path, sheet=None):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    names = [sheet] if sheet else wb.sheetnames
    return {n: [list(r) for r in wb[n].iter_rows(values_only=True)] for n in names}


def clean(s):
    return re.sub(r"\s+", " ", str(s)).strip().lstrip(".").strip() if s is not None else ""


def number(v):
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    return None


def period(v):
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def cell(row, i):
    return row[i] if i < len(row) else None


def dataset(id_, title, unit, source, sheet, rows):
    return {"id": id_, "title": title, "unit": unit, "source": source, "sheet": sheet, "rows": rows}


# ------------------------------------------------------------- World Bank
WB_UNITS = {"NY.GDP.MKTP.CD": "Current US$", "NY.GDP.PCAP.CD": "Current US$", "NY.GDP.MKTP.KD.ZG": "%"}


def build_worldbank():
    out = []
    for name in FILES["worldbank"]:
        rows = grid(DATA / name, "Data")["Data"]
        header = rows[3]
        ph = next(r for r in rows[4:] if clean(cell(r, 0)) == "Philippines")
        code, title = clean(cell(ph, 3)), clean(cell(ph, 2))
        years = [(i, period(h)) for i, h in enumerate(header) if i >= 4 and h is not None]
        data = [{"item": "Philippines", "period": y, "value": number(cell(ph, i))} for i, y in years]
        out.append(dataset(code, title, WB_UNITS.get(code, ""), name, "Data", [d for d in data if d["value"] is not None]))
    return out


# ------------------------------------------------- PSA tables with Table N.M headers
YEAR = re.compile(r"^(\d{4})(?:\s*-\s*(\d{4}))?$")


def year_label(v):
    """2018 / 2018.0 / '2018' -> '2018'; '2000 - 2001' (growth tables) -> '2001' (the later year)."""
    if isinstance(v, (int, float)) and not isinstance(v, bool) and 1900 < v < 2100:
        return str(int(v))
    m = YEAR.match(str(v).strip()) if v is not None else None
    return (m.group(2) or m.group(1)) if m else None


def unit_for(basis, sheet_unit_text):
    b = basis.lower()
    if b.startswith("growth") or "share" in b or b.startswith("percent"):
        return "In Percent"
    if "implicit" in b:
        return "Index (2018 = 100)"
    return sheet_unit_text


def build_table_sheet(rows, prefix, name, sheet, unit, label_col, first_col, quarterly, keep=lambda num_id: True):
    """Parse one sheet that contains several 'Table N.M ...' blocks."""
    starts = []
    for i, r in enumerate(rows):
        for c in (0, 1):
            if re.match(r"^Table \d+\.\d+", clean(cell(r, c))):
                starts.append(i)
                break
    out = []
    for n, s in enumerate(starts):
        end = starts[n + 1] if n + 1 < len(starts) else len(rows)
        block = rows[s:end]
        title = clean(next(cell(block[0], c) for c in (0, 1) if re.match(r"^Table", clean(cell(block[0], c)))))
        basis = next((clean(cell(r, c)) for r in block[1:6] for c in (0, 1) if re.match(r"^(At |Growth|Percent|Share|Per capita|Implicit)", clean(cell(r, c)), re.I)), "")
        num_id = re.match(r"^Table (\d+\.\d+)", title).group(1)
        if not keep(num_id):
            continue
        # header rows: the first row after the title with several numeric years
        hdr = next(k for k, r in enumerate(block) if sum(year_label(v) is not None for v in r[first_col:]) >= 2)
        periods = {}
        if quarterly:
            year = None
            qrow = block[hdr + 1]
            for c in range(first_col, len(block[hdr])):
                if year_label(block[hdr][c]):
                    year = year_label(block[hdr][c])
                q = cell(qrow, c)
                if q and year:
                    periods[c] = f"{year} {clean(q)}"
        else:
            for c in range(first_col, len(block[hdr])):
                if year_label(block[hdr][c]):
                    periods[c] = year_label(block[hdr][c])
        rows_out = []
        body = block[hdr + 2:]
        counts = {}
        for r in body:  # if any name repeats inside a table (e.g. "Compensation"), every item gets its Excel row number
            nm = clean(cell(r, label_col))
            counts[nm] = counts.get(nm, 0) + 1
        has_repeats = any(v > 1 for k, v in counts.items() if k)
        for j, r in enumerate(body):
            item = clean(cell(r, label_col))
            if not item:
                continue
            if has_repeats:
                item = f"{item} (row {s + hdr + 2 + j + 1})"
            vals = {c: number(cell(r, c)) for c in periods}
            if all(v is None for v in vals.values()):
                continue
            for c, p in periods.items():
                if vals[c] is not None:
                    rows_out.append({"item": item, "period": p, "value": vals[c]})
        full_title = f"{title} \u2014 {basis}" if basis else title
        out.append(dataset(f"{prefix}-{num_id}", full_title, unit_for(basis, unit), name, sheet, rows_out))
    return out


def sheet_unit(rows):
    m = next((clean(r[0]) for r in rows[:4] if r and clean(r[0]).lower().startswith("unit")), "")
    return re.sub(r"^unit:\s*", "", m, flags=re.I)


ALL_TABLES = False  # set by --all-tables


def keep_psna(num_id):
    """Default: levels and growth rates (x.1-x.4) of sections 1-3, as used by the dashboard.
    With --all-tables the implicit price index (x.5), shares (x.6/x.7) and per-capita tables (4.x) are kept too."""
    major, minor = (int(x) for x in num_id.split("."))
    return ALL_TABLES or (major <= 3 and minor <= 4)


def keep_grdp(num_id):
    return ALL_TABLES or int(num_id.split(".")[1]) <= 4


def build_national():
    name = FILES["national"][0]
    rows = grid(DATA / name, "Summary")["Summary"]
    return build_table_sheet(rows, "Summary", name, "Summary", sheet_unit(rows), 0, 1, True, keep_psna)


def build_regional():
    name = FILES["regional"][0]
    wb = grid(DATA / name)
    out = []
    for sheet, rows in wb.items():
        out += build_table_sheet(rows, sheet, name, sheet, sheet_unit(rows), 1, 2, False, keep_grdp)
    return out


# -------------------------------------------------- PXWeb style workbooks
def build_blocks(file, group, unit):
    """Household / regional expenditure: one sheet, side-by-side 'At ... Prices' blocks."""
    name = FILES[group][0]
    sheet, rows = next(iter(grid(DATA / name).items()))
    title = clean(rows[0][0])
    labels = [(c, clean(v)) for c, v in enumerate(rows[2]) if v]
    out = []
    for k, (c0, label) in enumerate(labels):
        c1 = labels[k + 1][0] if k + 1 < len(labels) else len(rows[3])
        periods = {c: (year_label(rows[3][c]) or period(rows[3][c])) for c in range(c0, c1) if cell(rows[3], c) is not None}
        data = []
        body = [r for r in rows[4:] if clean(cell(r, 0)) and not clean(cell(r, 0)).startswith("<") and len(clean(cell(r, 0))) <= 90]
        for c, p in periods.items():  # period-major, like the original snapshot
            for r in body:
                v = number(cell(r, c))
                if v is not None:
                    data.append({"item": clean(cell(r, 0)), "period": p, "value": v})
        out.append(dataset(f"{group}-{k}", f"{title} \u2014 {label}", unit, name, sheet, data))
    return out


def build_cpi():
    name = FILES["cpi"][0]
    sheet, rows = next(iter(grid(DATA / name).items()))
    periods = {c: period(v) for c, v in enumerate(rows[2]) if c >= 2 and v is not None}
    region, data = "", []
    for r in rows[4:]:
        if cell(r, 0):
            region = clean(cell(r, 0))
        group = clean(cell(r, 1))
        if not group:
            continue
        for c, p in periods.items():
            v = number(cell(r, c))
            if v is not None:
                data.append({"item": f"{region.upper() if region.isupper() else region} | {group}", "period": p, "value": v})
    return [dataset("cpi", "Annual average commodity CPI", "Index (2018 = 100)", name, sheet, data)]


BUILDERS = {
    "worldbank": build_worldbank,
    "national": build_national,
    "regional": build_regional,
    "cpi": build_cpi,
    "household": lambda: build_blocks(None, "household", "Million PHP"),
    "expenditure": lambda: build_blocks(None, "expenditure", "%"),
}


# ------------------------------------------------------------------ main
def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compare(new, old):
    """Return a short report comparing rebuilt datasets with the existing JSON snapshot."""
    problems = []
    old_by = {d["id"]: d for d in old}
    new_by = {d["id"]: d for d in new}
    if set(old_by) != set(new_by):
        problems.append(f"dataset ids differ (missing {sorted(set(old_by) - set(new_by))[:4]}, extra {sorted(set(new_by) - set(old_by))[:4]})")
    for k in sorted(set(old_by) & set(new_by)):
        a = {(r["item"], r["period"]): r["value"] for r in old_by[k]["rows"]}
        b = {(r["item"], r["period"]): r["value"] for r in new_by[k]["rows"]}
        miss, extra = set(a) - set(b), set(b) - set(a)
        diff = [x for x in set(a) & set(b) if abs(a[x] - b[x]) > 1e-6 * max(1, abs(a[x]))]
        if miss or extra or diff:
            problems.append(f"{k}: missing {len(miss)}, extra {len(extra)}, different {len(diff)}")
    return problems


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--check", action="store_true", help="rebuild in memory and compare with the existing JSON")
    ap.add_argument("--all-tables", action="store_true", help="also keep PSA implicit price index, share and per-capita tables")
    args = ap.parse_args()
    global ALL_TABLES
    ALL_TABLES = args.all_tables
    out = Path(args.out)
    bad = 0
    for group, build in BUILDERS.items():
        datasets = build()
        rows = sum(len(d["rows"]) for d in datasets)
        if args.check:
            old = json.loads((out / f"{group}.json").read_text(encoding="utf-8"))
            issues = compare(datasets, old)
            print(f"{group:12} {len(datasets):3} datasets {rows:6} rows  {'OK' if not issues else 'DIFFERS'}")
            for i in issues[:8]:
                print("   -", i)
            bad += bool(issues)
        else:
            out.mkdir(parents=True, exist_ok=True)
            (out / f"{group}.json").write_text(json.dumps(datasets, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            print(f"wrote {group}.json  ({len(datasets)} datasets, {rows} rows)")
    if not args.check:
        manifest = [{"file": f, "sha256": sha256(DATA / f)} for fs in FILES.values() for f in fs]
        manifest.sort(key=lambda m: m["file"])
        (out / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        print("wrote manifest.json")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
