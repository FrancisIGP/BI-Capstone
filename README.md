# GDPeso — PH Growth Insights

**Unpacking Philippine GDP: A BI Approach to Measuring Real Economic Growth and Purchasing Power in the Philippines**

A University of Santo Tomas Business Intelligence capstone that makes Philippine economic statistics accessible through interactive visualizations, comparisons and plain-language explanations.

Website: https://www.gdpeso.xyz/ · Repository: https://github.com/FrancisIGP/BI-Capstone

## Features

- **Economic dashboards:** national GDP, inflation, sectoral output, regional GRDP and household purchasing power.
- **KPI status colours:** green / yellow / red indicators that apply the thresholds from the project's metrics table (see [KPI status rules](#kpi-status-rules)).
- **Sectoral drivers:** GVA growth, contribution to real GDP growth, structural shares and a sub-industry "real vs. inflation alpha" table from PSNA Table 2.2.
- **Regional disparities:** real GRDP growth against NCR, per-capita GRDP, a per-capita acceleration index and the non-NCR share of real GDP, from the PSA GRDP tables.
- **Real vs. nominal growth gap:** peso-based Implicit Price Index (IPIN), inflation drag and real-to-nominal ratio computed from the PSA national accounts.
- **Dataset Explorer:** searchable filters, interactive charts, underlying data tables, historical event annotations and automatic descriptive insights.
- **Economic comparison:** regional rankings and side-by-side comparisons by indicator and year.
- **Peso Time Machine:** estimates equivalent purchasing costs using compounded annual national inflation rates.
- **Accessibility and usability:** economic explanations, chart expansion, light and charcoal dark themes, responsive layouts, animations and onboarding tutorials.
- **Member accounts:** username/password authentication, profile pictures, bookmarks, saved chart configurations, personalized dashboard and CSV/PNG exports from the explorer.
- **Admin Command Center:** user administration, prepared JSON dataset management, feedback inbox and engagement analytics with date filters and periodic refresh.
- **Feedback:** users can submit issues and suggestions for administrator review.

## Data sources

- [Philippine Statistics Authority (OpenSTAT)](https://openstat.psa.gov.ph/): national accounts, regional accounts, commodity CPI, household spending and regional expenditure growth.
- [World Bank World Development Indicators](https://data.worldbank.org/country/philippines): national economic indicators and historical GDP series.

Processed snapshots are stored in `public/data/`. Coverage varies by indicator: national accounts include quarterly observations from 2000 to 2026, regional accounts include 2018–2025, and historical World Bank series may extend to 1960. Refer to the selected series and its metadata for exact units, price basis and coverage. The calculator is a national average estimate, not a measure of an individual household's inflation.

## Data pipeline

The source workbooks live in `data/` (three World Bank WDI files and the PSA PSNA, GRDP, regional CPI, household expenditure and regional expenditure files). `public/data/*.json` is generated from them, so the dashboard never reads the Excel files directly.

```bash
pip install openpyxl
python scripts/build_data.py            # rebuild public/data/*.json and manifest.json
python scripts/build_data.py --check    # rebuild in memory and compare with the committed JSON
python scripts/build_data.py --all-tables   # also keep PSA implicit price index, share and per-capita tables
```

To serve the same data from the MySQL warehouse, see [deployment/PSA_WAREHOUSE.md](deployment/PSA_WAREHOUSE.md). The site tries the database API first and falls back to these JSON files.

When a source file is updated, replace it in `data/`, run the script, then run `--check` and review the diff before committing. `manifest.json` records the SHA-256 of every source file used.

## KPI status rules

Status colours use the thresholds in the project's Metrics section.

| KPI | Green | Yellow | Red |
|---|---|---|---|
| Real GDP growth | ≥ 6.0% | 4.0–5.9% | < 4.0% |
| Inflation drag (nominal − real growth) | < 2.5 pts | 2.5–4.0 pts | > 4.0 pts |
| Real-to-nominal ratio | > 0.70 | 0.50–0.70 | < 0.50 |
| Real household consumption growth | ≥ 5.5% | 3.5–5.4% | < 3.5% |
| Implied household deflator growth | < 3.0% | 3.0–5.0% | > 5.0% |
| Sector GVA growth (agriculture, industry, services) | ≥ 6.5% | 4.0–6.4% | < 4.0% |
| Sub-industry alpha (real growth − GDP deflator growth) | > +1.5 pts | 0.0 to +1.5 pts | < 0.0 pts |
| Real GRDP growth vs. NCR | Faster than NCR (> +0.25 pts) | Matching NCR (within ±0.25 pts) | Slower than NCR |
| Real per capita GRDP growth | ≥ 5.0% YoY | — | — (shown as below target) |
| Regional per capita acceleration index (change in per-capita growth vs. national change) | > +1.0 pts (emerging hub) | 0.0 to +1.0 pts (on track) | < 0.0 pts (diverging) |
| Non-NCR share of real GDP | Increasing over time | — | — (shown as not increasing) |
| Gross capital formation growth | ≥ 8.0% | 4.0–7.9% | < 4.0% |
| Investment-to-GDP ratio | ≥ 25% | 20–24.9% | < 20% |
| CPI price burden by commodity group | — | — | > 6.0% annual change |

Peso-based KPIs use annual totals of the four PSA quarters at current and constant 2018 prices. The logic is in `src/Kpi.jsx`.

## Technology stack

React, Vite, Tailwind CSS, Recharts, Python, Flask, Argon2 password hashing and SQLite for local account development. The existing production economic API uses the shared MySQL warehouse.

## Local development

Requirements: Git, Node.js 20.19+ or 22.12+, npm and Python 3 with virtual environment support.

```bash
git clone https://github.com/FrancisIGP/BI-Capstone.git
cd BI-Capstone
npm ci
python -m venv .venv
.venv/bin/python -m pip install flask argon2-cffi
```

On Linux/macOS, start the frontend and account backend together:

```bash
npm run dev:all
```

If the combined script is unavailable, use two terminals in the project directory:

```bash
# Terminal 1
.venv/bin/python deployment/data/accounts.py
# Terminal 2
npm run dev
```

Open http://localhost:5173. The local account API listens on port 18184 and Vite proxies account requests. The local SQLite database is created automatically and must not be committed.

### Local administrator

Before starting the server, initialize the administrator with:

```bash
.venv/bin/python deployment/data/accounts.py --init-admin
```

Choose a strong password at the prompt, then sign in as `admin`. Do not use demonstration credentials on a public server. Administrator permissions are assigned by the backend.

## Build and verification

```bash
npm run build
```

The frontend build is generated in `dist/`. A static preview alone does not provide the account API. Test authentication, saved charts, profile uploads, exports, feedback, administrator authorization and engagement refresh with the backend running. Use a regular account or guest browser for engagement testing because signed-in administrator activity is excluded. Distinct browser counts are estimates, not unique people.

## Deployment status

This development upgrade uses local SQLite for accounts, profiles, saved charts, feedback and engagement. Each local installation has its own database. The existing production economic API and MySQL warehouse are separate from this local account service.

Before public rollout, configure a shared production account database, verify write permissions, deploy the account service using a production WSGI server, configure HTTPS API routing, replace demonstration credentials, review security and privacy controls, and complete multi-device testing. The existing deployment workflow may publish frontend changes when `main` is updated; keep this upgrade on a development branch until backend deployment is ready.

CSV/PNG restrictions are interface-level feature controls; public economic snapshots remain accessible. Dataset updates require validation and backups. See [DEPLOYMENT.md](DEPLOYMENT.md) for the original production infrastructure and economic API instructions.

## Project structure

- `src/` — React dashboards, account interface, admin console and shared styling.
- `data/` — original Excel source files (World Bank and PSA).
- `scripts/build_data.py` — converts the Excel files into `public/data/` JSON and the source manifest.
- `public/data/` — processed economic snapshots.
- `deployment/data/` — economic data preparation and API services, including the local account service.
- `database/` — warehouse schema and migrations.
- `deployment/host/` and `deployment/aws/` — existing production infrastructure configuration.

## Development status

The expanded feature set is a development release. Full regression testing and centralized production account deployment remain pending. The geographic map is not included.

## Production data

The deployed dashboard reads the shared GDPeso MySQL warehouse through its same-origin API. National indicators use Philippine World Bank World Development Indicators from 2015–2025, including GDP, growth, inflation, sector shares, household consumption, and capital formation.

The production Regional GRDP section is pending a validated PSA dataset. See [deployment notes](DEPLOYMENT.md) for the API and data-import process.
