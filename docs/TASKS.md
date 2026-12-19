# Tasks

Development tasks for the electrochemistry app. Work top to bottom. One task = one branch = one pull request.
Status: `todo` / `doing` / `done`. Size: S ≈ 1–2 days, M ≈ 3–5 days.

Science comes from Library toolbox files copied unchanged into `app/lib/` (see `docs/ROADMAP_V2.md`).

## Group A — Setup

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| A1 | Copy Library tools into `app/lib/` (instrument_io, eis, membrane, plot_geometry, curve_picking); record commit in `library.lock.json`; script `tools/update_lib.sh` | S | — | Files load in Node and browser | todo |
| A2 | App skeleton: `app/index.html`, `app/main.mjs`, local launcher `run.py` + `run.cmd` (reuse idea from spike PR #6) | S | A1 | Double-click opens app in browser | todo |
| A3 | Test setup: `node --test app/tests/`; one CI job (Linux) | S | A2 | `node --test` runs | todo |

## Group B — Import

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| B1 | Read `.mpt`, CSV/TXT and pasted text into a spectrum `{id, name, rows:[{rowId, f, re, im}], meta}` using INSTRUMENT-IO-01 / MEMBRANE-01 table readers | M | A1 | Synthetic `.mpt` and CSV load with correct f, Re, Im | todo |
| B2 | Import dialog: show columns, choose roles (f, Re, Im or −Im), units, list rows with problems | M | B1 | User can fix a wrong column and import | todo |
| B3 | Split cycles/loops into separate spectra; dataset list in sidebar | S | B1 | One file with 3 cycles gives 3 spectra | todo |

## Group C — Plots

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| C1 | Nyquist plot (SVG), equal-axes option | M | B1 | Plot shows −Im vs Re | todo |
| C2 | Bode plot: \|Z\| and phase vs log f | S | C1 | Two linked panels | todo |
| C3 | Overlay several spectra, legend, colors | S | C1 | Select spectra in sidebar → overlaid | todo |
| C4 | Zoom/pan/reset; click point shows its row (GI-PICK-01) | M | C1 | Click highlights row in table | todo |
| C5 | Data table tab for the selected spectrum | S | B1 | Table matches plot | todo |

## Group D — Resistance and conductivity

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| D1 | Resistance panel: method (auto / HF / arc / manual), frequency window, show result on Nyquist (MEMBRANE-01 `membraneResistance`) | M | C1 | R value and method shown | todo |
| D2 | Geometry form (through-plane / in-plane, thickness, area, gap, width, uncertainties) + conductivity (MEMBRANE-01 `conductivity`) | S | D1 | σ in S/cm and S/m with uncertainty | todo |
| D3 | Results table for all samples; CSV export | S | D2 | CSV opens in Excel | todo |

## Group E — Project file

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| E1 | Save/open project (`.kpaeis` JSON: raw files, mappings, settings, results) | M | B2, D3 | Close and reopen gives same screen and numbers | todo |
| E2 | Mark results "stale" when data or settings change | S | E1 | Changing geometry marks old σ stale | todo |

**Milestone 1 (A–E): owner tries it with real `.mpt` files and compares with Excel.**

## Group F — Circuit fit

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| F1 | Circuit picker: presets (R-p(R,CPE), R-p(R,CPE)-W, two arcs) + typed circuit text (EIS-01 `circuit`) | S | C1 | Invalid circuit text shows error | todo |
| F2 | Run fit (EIS-01 `fitEIS`): parameter table with errors, warnings, fitted curve on Nyquist/Bode, residual plot | M | F1 | Fit of synthetic RC spectrum recovers parameters | todo |
| F3 | Use a fitted resistance for conductivity | S | F2, D2 | σ shows "from fit" | todo |

## Group G — Temperature series

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| G1 | Import a temperature series (many spectra + T); find plateaus (MEMBRANE-01 `temperatureSeries`) | M | D2 | σ vs T table | todo |
| G2 | Arrhenius and VTF plot + parameter table | S | G1 | Ea shown in kJ/mol and eV | todo |

**Milestone 2 (F–G): owner compares fits with EC-Lab Z Fit.**

## Group H — Export and Windows

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| H1 | Figure export SVG/PNG at chosen size and DPI | M | C3 | Exported SVG opens in Inkscape/Illustrator | todo |
| H2 | Enable `.mpr` import (only after owner's real `.mpr` = `.mpt` check) | S | B1 | Same points as `.mpt` | todo |
| H3 | Windows package (portable zip with launcher) | S | A2 | Runs on a clean Windows PC | todo |

**Milestone 3: lab pilot → v1.0.**

## Later

Kramers–Kronig check, CV (CV-01), charge–discharge (GCD-01), Tafel (ECHEM-BASIC-01), DRT, batch processing.
