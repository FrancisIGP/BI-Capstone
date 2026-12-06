"""Offline check of the PSA warehouse path, using SQLite as a stand-in for MySQL.

    python deployment/data/test_psa.py

It builds the two new tables from database/mysql/psa_extension.sql, runs the real importer code
(including its read-back verification), then runs the real API reader and compares what comes out
with public/data/*.json. It cannot prove MySQL-specific behaviour, so still run the importer with
--dry-run and check /api/psa/<group> on the server after the operator rollout.
"""

import json
from pathlib import Path
import re
import sqlite3
import sys
import unittest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import api  # noqa: E402
import import_psa  # noqa: E402


def make_runner():
    ddl = (ROOT / "database" / "mysql" / "psa_extension.sql").read_text()
    ddl = re.sub(r"--.*", "", ddl)
    ddl = ddl.replace("LONGTEXT", "TEXT").replace("DECIMAL(24,6)", "TEXT")
    ddl = ddl.replace("UNIQUE KEY uq_psa_dataset (data_group, dataset_id)", "UNIQUE (data_group, dataset_id)")
    db = sqlite3.connect(":memory:", check_same_thread=False)
    db.execute("PRAGMA foreign_keys = ON")
    db.executescript(ddl)

    def run(*args):
        sql = args[-1]
        sql = re.sub(r"CONVERT\(0x([0-9a-f]*) USING utf8mb4\)", r"CAST(X'\1' AS TEXT)", sql)
        if sql.lstrip().startswith("START TRANSACTION"):
            db.executescript(sql.replace("START TRANSACTION;", "BEGIN;", 1))
            return []
        sql = re.sub(r"\bUSING \(dataset_key\)", "ON d.dataset_key = o.dataset_key", sql)
        return ["\t".join("" if v is None else str(v) for v in row) for row in db.execute(sql.rstrip().rstrip(";"))]

    return run


class PsaPath(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.datasets = import_psa.load(ROOT / "public" / "data")
        cls.runner = staticmethod(make_runner())

    def test_1_import_and_verify(self):
        count = import_psa.import_data(self.datasets, self.runner)
        self.assertEqual(count, 44466)

    def test_2_second_import_is_refused(self):
        with self.assertRaises(RuntimeError):
            import_psa.import_data(self.datasets, self.runner)

    def test_3_replace_reloads(self):
        self.assertEqual(import_psa.import_data(self.datasets, self.runner, replace=True), 44466)

    def test_4_api_matches_static_json(self):
        for group in api.PSA_GROUPS:
            served = json.loads(api.read_psa(None, group, run=lambda _c, sql: self.runner(sql)))
            static = json.loads((ROOT / "public" / "data" / f"{group}.json").read_text(encoding="utf-8"))
            self.assertEqual(len(served), len(static), group)
            for a, b in zip(served, static):
                self.assertEqual({k: a[k] for k in ("id", "title", "unit", "source", "sheet")},
                                 {k: b[k] for k in ("id", "title", "unit", "source", "sheet")}, group)
                self.assertEqual(len(a["rows"]), len(b["rows"]), a["id"])
                for x, y in zip(a["rows"], b["rows"]):
                    self.assertEqual((x["item"], x["period"]), (y["item"], y["period"]), a["id"])
                    self.assertAlmostEqual(x["value"], y["value"], delta=1e-6 * max(1, abs(y["value"])), msg=a["id"])

    def test_5_api_rejects_unknown_group(self):
        with self.assertRaises(ValueError):
            api.read_psa(None, "evil'; DROP TABLE x;--", run=lambda _c, sql: [])

    def test_6_bad_text_is_rejected_by_importer(self):
        with self.assertRaises(ValueError):
            import_psa.check_text("a\tb", "title", 100)

    def test_7_http_routes(self):
        import threading
        import urllib.error
        import urllib.request
        from http.server import HTTPServer

        original = api.read_psa
        api.read_psa = lambda credentials, group: original(credentials, group, run=lambda _c, sql: self.runner(sql))
        server = HTTPServer(("127.0.0.1", 0), api.Handler)
        server.credentials, server.cache = None, {}
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            with urllib.request.urlopen(base + "/api/psa/cpi") as r:
                self.assertEqual(r.status, 200)
                self.assertIn("application/json", r.headers["Content-Type"])
                self.assertEqual(r.headers["Cache-Control"], "no-store")
                self.assertEqual(json.loads(r.read())[0]["id"], "cpi")
            for path in ("/api/psa/unknown", "/api/psa/cpi/extra", "/api/psa/", "/api/other"):
                with self.assertRaises(urllib.error.HTTPError) as caught:
                    urllib.request.urlopen(base + path)
                self.assertEqual(caught.exception.code, 404, path)
            self.assertIn("cpi", server.cache)
        finally:
            api.read_psa = original
            server.shutdown()


if __name__ == "__main__":
    unittest.main(verbosity=2)
