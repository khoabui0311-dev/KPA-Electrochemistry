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
- CV `dunn` with a `selection` confirms a split whose R² is below `r2thr`; the quasi-reversible model does not report `rs.lowerBound`, and names resistance as the "most likely cause" of a falling k⁰ although its ψ(ΔE_p) is up to 30 % too low near 212 mV (Nicholson: ψ = 0.10 at 212 mV).
- GCD `cycleMetrics` and `pseudoOCV` lose the charge of the interval in which the current switches and report one number although the switch time is not in the file (tests D3; the app gives limits); `selfDischargeSet` uses n = 1 when none is given.
- GCD `stepStart` misses rests by the voltage alone (2.4 s sampling, 8 s rest: 0.31 mAh for 0.267), also where every switch is recorded on both sides, and may cut a step at a pause; it does not say so. The app checks every step and withholds the cycle.
- GCD `cycleMetrics` reads an IR drop smaller than half the voltage step between two samples as zero, without a word (ESR 0, C a few percent low).
- ECHEM-BASIC `ErevT` has no temperature limits (it answers at 800 °C and −20 °C), E_tn is not corrected and not said to be the 25 °C value, no phase is stated, and it returns the 25 °C value without a word when E_tn is unknown; `cell` drops the sign of the current.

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
| H2 | Turn on `.mpr` import after owner's real `.mpr` matches `.mpt` | S | B1 | Same points as `.mpt` | **on with a warning** (owner, 25 December 2026); real `.mpr`+`.mpt` pairs are still needed to take the warning away |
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
| S5 | Piezoionic experiments (PIEZO-01) | L | S0 | Known τ, sensitivity, j₀ recovered | taken out in 2.1.0 (V10) |
| S6 | Piezoionic simulation (PZSIM-01) | L | S0 | Limits agree; can be stopped | taken out in 2.1.0 (V10) |
| S8 | Time scales and transport from a circuit fit in Piezoionic (PIEZO-EIS-01) | M | F3, S5 | Hand-calculated values recovered; nothing used without confirmation or from a fit that misses its points | taken out in 2.1.0 (V10) |
| S7 | Mixed projects, feature matrix, Windows package | M | S1–S6 | CI green on Linux and Windows | **built**; real recordings and an independent review still open |

### Q — Simulation studies (candidate for 1.2; needs Library PZSIM-02)
Taken out in 2.1.0 (V10); nothing here is open any more.

| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| Q1 | Field maps in 1D, 2D, 3D from the solver's cells | L | S6 | Every drawn cell equals the raw array | **built** |
| Q2 | Parts of the voltage; measurement against model | L | S6 | Parts add up; residuals recomputed; no hidden choice | **built** |
| Q3 | Mesh and time-step study, balances | M | S6 | No verdict from one refinement | **built** |
| Q4 | Resolved double layers in 3D | L | Q3 | Physics and boundary conditions established | **blocked**, reasons in FEATURES.md |
| Q5 | Absolute 2D/3D voltages | L | Q3 | Independent convergence and real recordings | open |
| Q6 | Findings F1 to F4 of the independent review of #35 | M | Q1–Q3 | Unresolved voltages marked everywhere; one-way coupling said; gaps chosen by the user | **built** |
| Q8 | The same mark for a potential that follows the pressure (`s_p`) at an open electrode | S | Q6 | Confirmed against the reference; closed electrodes stay unmarked | **built** |
| Q7 | Correct the solver at an open electrode that follows the pressure (`k_C`, `s_p`); decide on the electric push on the liquid | L | Q6 | Owner of the model decides | open |

Q1 to Q3, Q6 and Q8 were accepted on #35 (265ac68). The mesh warning in the voltage fit (1eefedd) was checked during the integration (U2).

### U — 1.2 restricted beta
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| U1 | Excel, batch and data export (#34) | L | S7 | Findings 1 to 5 of the review closed | **done**, accepted at 6d6485d |
| U2 | One candidate from #32, #34 and #35 | M | U1, Q8 | Inputs accepted; CI green on Linux and Windows | **built** as 1.2.0-beta.1; the combination needs an independent review, see docs/BETA-1.2.md |
| U3 | Owner test with real data | L | U2 | Checklist in docs/BETA-1.2.md | open |
| U4 | Safer daily use: named targets for batch actions, plot apart from calculation, import context, demo guard, side columns, Import → Analyze → Compare → Save. Screens only | L | U2 | Same numbers, units and records as U2; `app/e2e/ux.mjs` passes | **built**; both required findings of the review at d36d21d are fixed, a delta review is open |
| U5 | Circuit fit in a large view, batch that says beforehand what it will give, batch from circuit fits, result marked for reporting, CV peak markers drawn. Screens only; the mark is an optional field of the project file | L | U4 | Same numbers and exports as U4 where nothing is marked; `app/e2e/fitting.mjs` passes | **built**; both required findings of the review at af8dc40 are fixed, accepted on #39 (0a6c3f5) |
| U6 | Closure of the known defects: one chosen definition for CV peaks, whole cycles in figures, current steps, series against ★, j₀ and D that the points do not determine, Library #68 for four files, labels 1.1 and 1.10, save state | L | U5, Library #68 | Each defect has a test or is refused; docs/BETA-1.2.md lists what stays restricted | **built** as 1.2.0-beta.2; an independent delta review is open |

### V — Version 2.0: easier to use
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| V1 | New screens: home, techniques on the left, one line of steps, short names of calculations, main numbers on top of a result, dark screen | L | U6 | Same numbers and exports; all e2e suites pass; everything in reach at 911 × 512 | **built** as 2.0.0-beta.1 |
| V2 | Simple and Advanced settings; folded settings name what was changed | M | V1 | No setting is lost; `version2.test.mjs` | **built** |
| V3 | Temperatures from an oven program or a log, stable points found automatically | L | G2 | Ea of synthetic spectra; series without it unchanged | **built** |
| V4 | C-rate and theoretical capacity, results per volume, values of insertion materials | M | S2, S3 | Agree with n·F/(3.6·M) and known synthetic cells | **built** |
| V6 | Piezoionic gel: every press with what to test next, raw OCV fit that predicts unseen presses, "Press a gel" with a picture of the gel | L | V1 | Closed forms and raw engine runs recovered; e2e in the simple view | taken out in 2.1.0 (V10) |
| V8 | Play: a gel to press by hand, mystery gel | M | V6 | e2e with mouse and space bar | taken out in 2.1.0 (V10) |
| V9 | Film conductivity by 4 bands (PEDOT:PSS) | M | V1 | Known resistors and films recovered, `suite_film.test.mjs` | **built**; one real recording gives R, the sizes of that film are still needed to compare σ |
| V7 | Plainer words on the older simulation screens | M | V6 | Owner agrees with V6 | dropped (V10) |
| V10 | Take out everything piezoionic: experiments (S5, S8), simulation (S6, Q1 to Q8), play (V6, V8) | M | — | Other techniques unchanged; piezoionic data in saved projects are kept in the file; `saved_projects.test.mjs`, `app/e2e/saved.mjs` | **built** as 2.1.0 |
| V5 | Owner test with real data | L | V1–V4 | Checklist in docs/BETA-1.2.md | open |

### R — Findings of the independent EIS review (comments on #24)
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| R1 | Cut-off arc is not read as R_s (CP1-A) | M | D1 | Automatic asks, other methods warn | **built** |
| R2 | Interchangeable arcs named by frequency, stated by the user, compared over a series (CP2-A); misfit at few points and renumbering said (CP2-B, C) | L | F3, G1 | No conductivity without a statement | **built** |
| R3 | Saved results checked on opening (CP1-B, CP3, CP4-A) | M | E1 | Edited results keep values, marked not verified | **built** |
| R4 | AICc of both models, weak T₀, mixed units, missing σ said (CP3-A, CP4-B) | S | G2 | Text in result and CSV | **built** |
| R5 | Review of #30: the membrane arc is compared over temperature also beside fixed values, one-arc fits and sums; no series until it is resolved or confirmed | M | R2 | Mixed fixed/free series is refused | **built** |
| R6 | Review of #30: no curve, residual or fit column from results that are not verified; warnings of usable results stand in the picture | M | R3 | Edited fit gives no new figure | **built** |
| R7 | Second review of #30: every ticked resistor counts in a series (Randles, nested, sums, series resistance); the limit of one-arc fits is said | M | R5 | Unresolved identity needs a decision | **built** |
| R8 | Second review of #30: missing, infinite and overflowing values of a saved fit are not verified | S | R3, R6 | Nothing is calculated from them | **built** |

R1 to R8 were accepted in the independent review of #30 (d194b72).

### T — Findings of the technique review (comment on #29)
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| T1 | D1–D10: Dunn limit, electrode basis, charge at a switch, sharp peaks, temperature range, CSV numbers, CE, quasi-reversible bias, n for the flux, mixed signs | L | S1–S6 | Reported inputs give the expected value, a warning or a refusal | **done**, accepted on #31 (6225941) |
| T3 | Second review of T1: limits for unknown switch times, one definition per peak, phase and range of E_rev and E_tn, every CE above 100 %, no ranked cause of a falling k⁰ | L | T1 | Each reported input gives limits that hold the true value, a stated definition or a refusal | **done**, accepted on #31 (6225941) |
| T2 | Convergence study of the 2D and 3D voltage at the edge of the press | M | S6 | Absolute voltages stop changing with the mesh | **open**; until then the app calls them exploratory |

### V — Findings of the review of 2.0.1
| ID | Task | Size | Needs | Done when | Status |
|---|---|---|---|---|---|
| V1 | Wrong results and data loss: canceled save, close film currents, times and log units, peak of a short press | L | – | Each reported input gives the right value or none | **built**, not reviewed |
| V2 | Kind of impedance in `.mpr`, measured capacity without mass or volume, pending and failed recovery copies, long names in warnings, qualification link | M | – | Each reported input is covered by a test | **built**, not reviewed |
| V4 | Findings of the review of 2.1.0: discharge current of a file, fade after formation cycles, 1C of an unknown capacity, commas in an oven program, dates of a temperature log | M | V10 | `suite_gcd.test.mjs`, `version2.test.mjs`, `app/e2e/version2.mjs` | **built** as 2.1.1 |
| V3 | Raw OCV training does not depend on later presses | M | – | An edit of a later press changes no training fit | separate pull request |

**For the owner to decide** (the app only says what it does now):
- a second arc at lower frequency: warned; refuse instead?
- ± of σ covers the geometry only: add the error of R?
- Ea on curved data is given with a remark: withhold it from some curvature on?
- two values at one temperature are averaged with a warning above your scatter limit: refuse instead?
- a small arc on a large series resistance (5 Ω on 100 Ω) is read as a total within some percent without a remark: which limit?
- fits weigh residuals by |Z| (modulus): offer other weights?
- a fit passes up to three times the scatter; with few points per decade this is loose and only said: which limit?
- CV peaks: the user now chooses the top of the measured curve or the highest point above the baseline, for both peaks of a cycle. Either is good to about half the point spacing. Fit a parabola through the measured points in the Library instead?
- j₀ beside a fitted limiting current is never given as a result: near the plateau the Library's fit finds a j₀ about 99.8 % too low without a warning. Which transport model with a known reference should replace it?

### Later
Kramers–Kronig check, DRT, batch processing.

## Owner to-do (outside the code)

- Collect 5–10 real `.mpt` files (plus `.mpr` of the same runs) and the conductivity values you got in Excel. Keep them private, not in this repo.
- Keep Thuan PHAM's written permission with your records.
