# PSA data in the GDPeso MySQL warehouse

The dashboard reads the PSA and World Bank workbook tables (national accounts, GRDP, regional CPI, household
spending, regional expenditure, World Bank history) from `public/data/*.json`. This adds a MySQL path for the
same data. The site tries the database API first and falls back to the JSON files, so nothing breaks before
or without the rollout.

```
data/*.xlsx --scripts/build_data.py--> public/data/*.json --import_psa.py--> MySQL --api.py--> /api/psa/<group> --> dashboard
                                              |                                                                        |
                                              +---------------------- static fallback -------------------------------+
```

## What is new

| File | Purpose |
| --- | --- |
| `database/mysql/psa_extension.sql` | Two new tables, `dim_psa_dataset` and `fact_psa_observation`. The original 26 tables are untouched. |
| `deployment/data/import_psa.py` | Operator-only importer. Same hardened style as `import_wdi.py`. Refuses to overwrite unless `--replace`, then reads everything back and compares it with the JSON. |
| `deployment/data/api.py` | Adds `GET /api/psa/<group>`. `/api/economy` is unchanged. Groups are whitelisted. |
| `deployment/host/gdpeso-static.conf` | Now also routes `/api/psa/` to the data API (`location ^~ /api/psa/`, which takes priority over the account catch-all `^~ /api/`). |
| `deployment/data/test_psa.py` | Offline test using SQLite as a stand-in for MySQL. |
| `src/psaData.js` | Frontend loader: API first, JSON fallback. |

The new tables hold the datasets exactly as the dashboard consumes them (one row per item and period). They sit
beside the original star schema and do not populate its quarterly fact tables.

## Operator rollout

Run these in order. Steps 1 to 4 need database and server access that CI/CD does not have.

1. **Create the tables.** Connect to `2026_3dsa_4_GDPeso` and run `database/mysql/psa_extension.sql`.
2. **Import.** With the write-capable private option file used for `import_wdi.py`:
   ```bash
   python3 deployment/data/import_psa.py --dry-run          # validates the JSON, no database access
   python3 deployment/data/import_psa.py --mysql /usr/bin/mysql --defaults-file /path/to/private.cnf
   ```
   Expected: `Verified 44466 observations across 100 datasets`.
3. **Grant read access** to the API account (the two `GRANT` lines at the bottom of `psa_extension.sql`).
4. **Install the API and route.** Install `deployment/data/api.py` as `/usr/local/lib/gdpeso-data/api.py`,
   add the `location ^~ /api/psa/` block from `deployment/host/gdpeso-static.conf` next to the `/api/economy` block (keep it as a separate, longer prefix than the account `^~ /api/` route), then restart `gdpeso-data`
   and reload nginx. Compare the new `api.py` with the installed one first.
5. **Verify.**
   ```bash
   curl -s https://www.gdpeso.xyz/api/psa/cpi | head -c 300
   curl -s -o /dev/null -w "%{http_code}\n" https://www.gdpeso.xyz/api/psa/unknown     # expect 404
   ```
   Then open the dashboard and check the browser's network tab: the PSA sections should load from `/api/psa/...`.

## Refreshing the data

1. Replace the workbook in `data/`, run `python scripts/build_data.py`, and review the JSON diff.
2. Run `import_psa.py ... --replace` (the API cache refreshes within 5 minutes).
3. Commit the updated JSON so the fallback stays in step with the database.

## Rollback

Skip or undo any step and the site keeps working from the JSON files. To remove the database path entirely,
delete the nginx block and restore the previous `api.py`. The two new tables can stay or be dropped
(`fact_psa_observation` first).

## Not tested

The importer, API reader and loader were tested offline: 44,466 observations round-trip through the importer's
read-back check, the API output matches the JSON for all six groups, and the loader falls back correctly when the
API is missing, returns HTML or returns the wrong shape. SQLite stood in for MySQL, so the real database, the
nginx block, the systemd unit and the 96 MB service memory limit have not been exercised. Check them in step 5.

## Notes for DEPLOYMENT.md

Two sentences there are now out of date: "PSA regional GRDP is pending a validated source" and "CI/CD does not run
SQL or import data" still holds, but the data import list should mention `import_psa.py`.
