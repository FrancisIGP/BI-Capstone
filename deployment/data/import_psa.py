"""Import the processed PSA and World Bank workbook datasets into the GDPeso warehouse.

Input is public/data/*.json, produced from the Excel files in data/ by scripts/build_data.py.
Operator-only: needs a MySQL option file for an account that can INSERT.

    python deployment/data/import_psa.py --dry-run
    python deployment/data/import_psa.py --mysql /usr/bin/mysql --defaults-file /path/to/private.cnf
    python deployment/data/import_psa.py ... --replace      # reload after the source files changed
"""

import argparse
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
import re
import subprocess

SCHEMA = "2026_3dsa_4_GDPeso"
GROUPS = ("worldbank", "national", "regional", "cpi", "household", "expenditure")
TABLES = ("dim_psa_dataset", "fact_psa_observation")
BATCH = 500
FIELDS = {"id", "title", "unit", "source", "sheet", "rows"}
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
LIMIT = Decimal(10) ** 17
STEP = Decimal("0.000001")


def check_text(value, name, longest):
    if not isinstance(value, str) or not value.strip() or len(value) > longest or CONTROL.search(value):
        raise ValueError(f"Unexpected {name}")
    return value


def load(directory):
    """Read and validate every group file. Returns [(group, order, dataset)]."""
    out = []
    for group in GROUPS:
        datasets = json.loads((directory / f"{group}.json").read_bytes(), parse_float=Decimal)
        if not isinstance(datasets, list) or not datasets:
            raise ValueError(f"{group}: no datasets")
        seen = set()
        for order, dataset in enumerate(datasets, 1):
            if set(dataset) != FIELDS:
                raise ValueError(f"{group}: unexpected dataset fields")
            ident = check_text(dataset["id"], "dataset id", 64)
            if ident in seen:
                raise ValueError(f"{group}: duplicate dataset {ident}")
            seen.add(ident)
            check_text(dataset["title"], "title", 4000)
            if dataset["unit"]:
                check_text(dataset["unit"], "unit", 200)
            check_text(dataset["source"], "source", 500)
            check_text(dataset["sheet"], "sheet", 64)
            if not isinstance(dataset["rows"], list) or not dataset["rows"]:
                raise ValueError(f"{ident}: no rows")
            for row in dataset["rows"]:
                check_text(row["item"], "item", 255)
                check_text(row["period"], "period", 32)
                value = row["value"]
                if isinstance(value, bool) or not isinstance(value, (Decimal, int)) or not Decimal(value).is_finite() or abs(Decimal(value)) >= LIMIT:
                    raise ValueError(f"{ident}: invalid value")
            out.append((group, order, dataset))
    return out


def quoted(value):
    return "CONVERT(0x" + value.encode().hex() + " USING utf8mb4)"


def money(value):
    return "'" + format(Decimal(value).quantize(STEP, rounding=ROUND_HALF_UP), "f") + "'"


def sql_script(datasets, replace=False):
    statements = ["START TRANSACTION;"]
    if replace:
        statements += ["DELETE FROM fact_psa_observation;", "DELETE FROM dim_psa_dataset;"]
    head = ",".join(
        f"({key},{quoted(group)},{quoted(d['id'])},{order},{quoted(d['title'])},{quoted(d['unit'] or '')},{quoted(d['source'])},{quoted(d['sheet'])})"
        for key, (group, order, d) in enumerate(datasets, 1)
    )
    statements.append("INSERT INTO dim_psa_dataset (dataset_key,data_group,dataset_id,display_order,title,unit_name,source_name,sheet_name) VALUES " + head + ";")
    count = 0
    for key, (_, _, d) in enumerate(datasets, 1):
        rows = d["rows"]
        for start in range(0, len(rows), BATCH):
            values = ",".join(
                f"({key},{number},{quoted(row['item'])},{quoted(row['period'])},{money(row['value'])})"
                for number, row in enumerate(rows[start:start + BATCH], start + 1)
            )
            statements.append("INSERT INTO fact_psa_observation (dataset_key,observation_no,item_name,period_label,value) VALUES " + values + ";")
        count += len(rows)
    statements.append("COMMIT;")
    return "\n".join(statements), count


def expected_rows(datasets):
    return [
        (group, d["id"], number, row["item"], row["period"], Decimal(row["value"]).quantize(STEP, rounding=ROUND_HALF_UP))
        for group, _, d in datasets for number, row in enumerate(d["rows"], 1)
    ]


def import_data(datasets, run, replace=False):
    """Insert, then read everything back and compare. `run(sql)` returns the output lines."""
    if not replace:
        before = [run(f"SELECT COUNT(*) FROM {table};")[0] for table in TABLES]
        if before != ["0"] * len(TABLES):
            raise RuntimeError("Existing PSA data requires review; use --replace to reload it")
    script, count = sql_script(datasets, replace)
    run(script)
    lines = run("SELECT d.data_group,d.dataset_id,o.observation_no,o.item_name,o.period_label,o.value "
                "FROM dim_psa_dataset d JOIN fact_psa_observation o USING (dataset_key) "
                "ORDER BY d.dataset_key,o.observation_no;")
    actual = []
    for line in lines:
        group, ident, number, item, period, value = line.split("\t")
        actual.append((group, ident, int(number), item, period, Decimal(value)))
    if len(actual) != count or actual != expected_rows(datasets):
        raise RuntimeError("Imported data differs from the processed snapshot")
    meta = run("SELECT data_group,dataset_id,display_order,title,unit_name,source_name,sheet_name FROM dim_psa_dataset ORDER BY dataset_key;")
    wanted = [f"{g}\t{d['id']}\t{o}\t{d['title']}\t{d['unit'] or ''}\t{d['source']}\t{d['sheet']}" for g, o, d in datasets]
    if meta != wanted:
        raise RuntimeError("Imported dataset descriptions differ from the processed snapshot")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data-dir", type=Path, default=Path(__file__).resolve().parents[2] / "public" / "data")
    parser.add_argument("--mysql")
    parser.add_argument("--defaults-file", type=Path)
    parser.add_argument("--replace", action="store_true", help="delete the existing PSA rows and reload them")
    parser.add_argument("--dry-run", action="store_true", help="validate the JSON and print counts without touching MySQL")
    args = parser.parse_args()
    datasets = load(args.data_dir)
    total = sum(len(d["rows"]) for _, _, d in datasets)
    if args.dry_run:
        print(f"Validated {len(datasets)} datasets and {total} observations in {len(GROUPS)} groups")
        return
    if not args.mysql or not args.defaults_file:
        parser.error("--mysql and --defaults-file are required unless --dry-run is used")
    command = [args.mysql, f"--defaults-file={args.defaults_file.resolve(strict=True)}", "--no-login-paths",
               "--ssl-mode=VERIFY_IDENTITY", "--batch", "--raw", "--skip-column-names", "--binary-mode",
               "--local-infile=0", "--skip-reconnect", "--default-character-set=utf8mb4", "--database", SCHEMA]

    def run(sql):
        process = subprocess.run(command, input=sql.encode(), capture_output=True, timeout=600)
        if process.returncode:
            raise RuntimeError("GDPeso import rejected by MySQL")
        return process.stdout.decode().splitlines()

    count = import_data(datasets, run, args.replace)
    print(f"Verified {count} observations across {len(datasets)} datasets")


if __name__ == "__main__":
    main()
