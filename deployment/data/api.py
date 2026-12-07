"""Read published GDPeso data from the warehouse.

/api/economy          Philippine World Development Indicators (original endpoint, unchanged output)
/api/psa/<group>      PSA and World Bank workbook datasets, in the same shape as public/data/<group>.json
"""

from decimal import Decimal
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import math
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.parse import urlsplit

SCHEMA = "2026_3dsa_4_GDPeso"
INDICATORS = (
    "NY.GDP.MKTP.CD", "NY.GDP.MKTP.KD", "NY.GDP.MKTP.KD.ZG", "NY.GDP.PCAP.CD",
    "FP.CPI.TOTL.ZG", "NV.AGR.TOTL.ZS", "NV.IND.TOTL.ZS", "NV.SRV.TOTL.ZS",
    "NE.CON.PRVT.KD", "NE.CON.PRVT.CD", "NE.GDI.TOTL.ZS",
)
SQL = """
SELECT indicator.indicator_code, fact.year_key, fact.value
FROM fact_worldbank_annual AS fact
JOIN dim_country AS country USING (country_key)
JOIN dim_wb_indicator AS indicator USING (wb_indicator_key)
JOIN dim_source_file AS source USING (source_file_key)
WHERE country.country_code = 'PHL' AND source.publisher = 'World Bank'
  AND fact.year_key BETWEEN 1960 AND YEAR(CURRENT_DATE)
  AND fact.value IS NOT NULL
ORDER BY indicator.indicator_code, fact.year_key;
"""
PSA_GROUPS = ("worldbank", "national", "regional", "cpi", "household", "expenditure")
PSA_SQL = """
SELECT d.dataset_id, d.title, d.unit_name, d.source_name, d.sheet_name, o.item_name, o.period_label, o.value
FROM dim_psa_dataset AS d
JOIN fact_psa_observation AS o USING (dataset_key)
WHERE d.data_group = '{group}'
ORDER BY d.display_order, o.observation_no;
"""
PSA_PATH = re.compile(r"/api/psa/(" + "|".join(PSA_GROUPS) + r")")
ECONOMY_TTL = 30
PSA_TTL = 300


def run_mysql(credentials, sql):
    result = subprocess.run([
        "/usr/bin/mysql", f"--defaults-file={credentials}", "--no-login-paths",
        "--ssl-mode=VERIFY_IDENTITY", "--binary-mode", "--skip-reconnect",
        "--local-infile=0", "--connect-timeout=5", "--default-character-set=utf8mb4",
        "--batch", "--raw", "--skip-column-names", "--database", SCHEMA,
    ], input=sql.encode(), capture_output=True, check=True, timeout=12)
    return result.stdout.decode().splitlines()


def read_data(credentials, run=run_mysql):
    series = {code: [] for code in INDICATORS}
    for line in run(credentials, SQL):
        code, raw_year, raw_value = line.split("\t")
        if code not in series:
            continue
        year, value = int(raw_year), float(raw_value)
        points = series[code]
        if not math.isfinite(value) or (points and year <= points[-1]["year"]):
            raise ValueError("Invalid World Bank observation")
        points.append({"year": year, "value": value})
    return json.dumps({"series": series, "source": "World Bank World Development Indicators",
                       "country": "Philippines"}, separators=(",", ":"), allow_nan=False).encode()


def read_psa(credentials, group, run=run_mysql):
    if group not in PSA_GROUPS:
        raise ValueError("Unknown data group")
    datasets, current = [], None
    for line in run(credentials, PSA_SQL.format(group=group)):
        ident, title, unit, source, sheet, item, period, raw = line.split("\t")
        value = Decimal(raw)
        if not value.is_finite():
            raise ValueError("Invalid observation")
        if current is None or current["id"] != ident:
            current = {"id": ident, "title": title, "unit": unit, "source": source, "sheet": sheet, "rows": []}
            datasets.append(current)
        current["rows"].append({"item": item, "period": period, "value": float(value)})
    if not datasets:
        raise ValueError("No data for group")
    return json.dumps(datasets, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(True)

    def do_HEAD(self):
        self.respond(False)

    def respond(self, send_body):
        path = urlsplit(self.path).path
        match = PSA_PATH.fullmatch(path)
        if path == "/api/economy":
            key, ttl, load = "economy", ECONOMY_TTL, lambda: read_data(self.server.credentials)
        elif match:
            group = match.group(1)
            key, ttl, load = group, PSA_TTL, lambda: read_psa(self.server.credentials, group)
        else:
            self.send_error(404)
            return
        try:
            expires, data = self.server.cache.get(key, (0, b""))
            if expires <= time.monotonic():
                data = load()
                self.server.cache[key] = (time.monotonic() + ttl, data)
        except (OSError, ValueError, ArithmeticError, subprocess.SubprocessError):
            self.log_error("GDPeso MySQL read failed")
            self.send_error(503, "Economic data temporarily unavailable")
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if send_body:
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass


if __name__ == "__main__":
    with HTTPServer(("127.0.0.1", 18183), Handler) as server:
        server.credentials = Path(os.environ["CREDENTIALS_DIRECTORY"]) / "mysql.cnf"
        server.cache = {}
        server.serve_forever()
