# Execution plan

**Goal:** a local app where a researcher opens EC-Lab impedance files, sees Nyquist/Bode plots, gets membrane resistance and conductivity, fits circuits, and exports figures — without Excel or Origin.

**Approach:** the science already exists in the Library (EIS-01, MEMBRANE-01, INSTRUMENT-IO-01), copied unchanged into `app/lib/`. We build the screens and connect them. Plain JavaScript in the browser, started by a small local launcher.

## Milestones

| # | Result | Tasks | Owner checks |
|---|---|---|---|
| M1 | Open data → plots → conductivity → save | A–E | Real `.mpt` files give the same σ as the old Excel |
| M2 | Circuit fit and temperature series | F–G | Fits agree with EC-Lab Z Fit |
| M3 | Figure export, `.mpr`, Windows → **v1.0** | H | 2–3 lab members use it for two weeks |

The owner checks only at the end of each milestone. In between, agents just build tasks in order.

## Tasks

One task = one branch = one pull request. Take the first `todo` whose "Needs" are `done`.
Size: S ≈ 1–2 days, M ≈ 3–5 days.

### A — Setup
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| A1 | Copy Library tools into `app/lib/`, record commit in `library.lock.json`, add `tools/update_lib.sh` | S | — | Files load in Node | **done** |
| A2 | App skeleton `app/index.html`, `app/main.mjs`; launcher `run.py` + `run.cmd` (local server, opens browser) | S | A1 | Double-click opens the app | **done** |
| A3 | Tests with `node --test "app/tests/*.test.mjs"`; one GitHub Actions job | S | A2 | CI is green | **done** |

### B — Import
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| B1 | Read `.mpt`, CSV/TXT, pasted text into spectra `{id, name, rows:[{rowId, f, re, im}], meta}` using INSTRUMENT-IO-01 and MEMBRANE-01 readers | M | A1 | Fixtures A, B, C in `fixtures/synthetic/import/` load correctly | **done** |
| B2 | Import dialog: columns, roles (f, Re, Im or −Im), units, rows with problems | M | B1 | User can fix a wrong column and import | **done** |
| B3 | Split cycles into separate spectra; dataset list in sidebar | S | B1 | File with 2 cycles gives 2 spectra | **done** |

### C — Plots
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| C1 | Nyquist plot (SVG), equal-axes option | M | B1 | Shows −Im vs Re | **done** |
| C2 | Bode plot: \|Z\| and phase vs log f | S | C1 | Two panels | **done** |
| C3 | Overlay several spectra, legend, colors | S | C1 | Spectra chosen in sidebar are overlaid | **done** |
| C4 | Zoom/pan/reset; click a point to highlight its row (GI-PICK-01) | M | C1 | Click highlights row in table | **done** |
| C5 | Data table tab | S | B1 | Table matches the plot | **done** |

### D — Resistance and conductivity
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| D1 | Resistance panel: method (auto / HF / arc / manual), frequency window, marker on Nyquist (`membraneResistance`) | M | C1 | R and method shown | **done** |
| D2 | Geometry form (through-plane / in-plane, sizes, uncertainties) + σ (`conductivity`) | S | D1 | σ in S/cm and S/m with uncertainty; D01–D02 known answers pass | **done** |
| D3 | Results table for all samples, CSV export | S | D2 | CSV opens in Excel | **done** |

### E — Project file
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| E1 | Save/open project (JSON with raw files, settings, results) | M | B2, D3 | Reopen gives same screen and numbers | **done** |
| E2 | Mark results "stale" when data or settings change | S | E1 | Changing thickness marks old σ stale | **done** |

**M1 status:** built; waiting for the owner's check. Tested with synthetic data only. Still open before M1 counts as accepted:
- real `.mpt` files compared with the old Excel values (owner),
- `run.cmd` started by double-click on a Windows PC,
- an independent review of the numbers.

**M1 review (2026-12-22, comment on #19), fixed:** Automatic and high-frequency methods no longer report R_s for an arc (refused or flagged), few points, curved inductive lines, a second arc, unusual area units, `1.234` in `;` files, edited σ in a project file. Graphical results saved by the first M1 build open unchanged but are marked out of date. The review was made by the same session that wrote M1, so the independent review above is still open.

**Found in the Library tools** (app guards against each; fix upstream, `app/lib/` is unchanged):
- MEMBRANE-01 `membraneResistance(…, {method: 'arc'})` on a full arc without a low-frequency line returns R_s with `flagged: false` (test "an answer to another question", 5 Ω instead of 105 Ω).
- MEMBRANE-01 `Memb.fromTable` reads the columns `Zreal_kohm` (as in import fixture B) and `Re(Z)/Ohm.cm2` as plain ohm.

### F — Circuit fit
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| F1 | Circuit picker: presets R-p(R,CPE), R-p(R,CPE)-W, two arcs; typed circuit text | S | C1 | Bad text shows an error | **done** |
| F2 | Run fit (`fitEIS`): parameters ± errors, warnings, fitted curve, residual plot | M | F1 | T01 known answer recovered | **done** |
| F3 | Use fitted resistance for σ | S | F2, D2 | σ labelled "from fit" | **done** |

### G — Temperature series
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| G1 | Temperature series: many spectra + T, plateaus (`temperatureSeries`) | M | D2 | σ vs T table | **done** |
| G2 | Arrhenius and VTF plot + table | S | G1 | Ea in kJ/mol and eV | **done** |

### H — Export and Windows
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| H1 | Figure export SVG/PNG at chosen size and DPI | M | C3 | SVG opens in Inkscape | **done** |
| H2 | Turn on `.mpr` import after owner's real `.mpr` matches `.mpt` | S | B1 | Same points as `.mpt` | **blocked**: reader, comparison page and switch are ready; needs real `.mpr`+`.mpt` pairs from the owner |
| H3 | Windows portable zip with launcher | S | A2 | Runs on a clean Windows PC | **built**, tested in CI; double-click on a real PC still open |

### S — Suite: the other techniques (built on the EIS candidate #24, which stays as it is)
What each Library function became: [FEATURES.md](FEATURES.md).
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| S0 | Shared base: technique datasets, workflow host in a worker, project file v3, CSV/record/figure export | L | E1, H1 | Mixed project reopens unchanged | **done** |
| S1 | CV Studio (CV-01) | L | S0 | Known k₁/k₂, charges, peaks recovered | **done** |
| S2 | Charge–discharge and cycling (GCD-01) | L | S0 | Known capacity, C, ESR recovered | **done** |
| S3 | Electrocatalysis and electrolyzer (ECHEM-BASIC-01) | L | S0 | Known Tafel, FE, kWh/kg recovered | **done** |
| S4 | Redox flow battery (GCD-01) | M | S2 | Known ASR, Nernst slope recovered | **done** |
| S5 | Piezoionic experiments (PIEZO-01) | L | S0 | Known τ, sensitivity, j₀ recovered | **done** |
| S6 | Piezoionic simulation (PZSIM-01) | L | S0 | Limits agree; can be stopped | **done** |
| S7 | Mixed projects, feature matrix, Windows package | M | S1–S6 | CI green on Linux and Windows | **built**; real recordings and an independent review still open |

### Later
Kramers–Kronig check, DRT, batch processing.

## Owner to-do (outside the code)

- Collect 5–10 real `.mpt` files (plus `.mpr` of the same runs) and the conductivity values you got in Excel. Keep them private, not in this repo.
- Keep Thuan PHAM's written permission with your records.
