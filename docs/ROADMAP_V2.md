# KPA Electrochemistry — Roadmap v2 (proposal)

Status: **proposal for owner review**, revised 2026-12-19. It replaces `docs/ROADMAP.md` and the EIS-first proposal in draft PR #1 once the owner accepts it. Each release starts only when the owner says "go".

This repository is for **electrochemistry only**. Other analyses (e.g. DMA) belong in other repositories.

## 1. What changed since the first draft

On 2026-12-18 the Library became a toolbox of copy-ready files. The EIS work that PR #1 planned to build from scratch already exists there:

| Library tool | File | What we use it for |
|---|---|---|
| INSTRUMENT-IO-01 | `toolbox/kpa_instrument_io.mjs` | Read BioLogic `.mpt`/`.mpr`, other instrument text exports, `.xlsx` |
| EIS-01 | `toolbox/kpa_eis.mjs` | Circuits (R, C, L, CPE, Warburg), circuit fit with standard errors, HF intercept, arc, Bode data |
| MEMBRANE-01 | `toolbox/kpa_membrane.mjs` | Membrane resistance, conductivity with uncertainty, temperature plateaus, Arrhenius and VTF |
| GI-GEOMETRY-01, GI-PICK-01 | `toolbox/kpa_plot_geometry.mjs`, `toolbox/kpa_curve_picking.mjs` | Interactive plot maths: pixel ↔ data, nearest point with its source row (experimental) |
| CV-01, GCD-01, ECHEM-BASIC-01 | `toolbox/kpa_cv.mjs`, `kpa_gcd.mjs`, `kpa_echem_basic.mjs` | Later modules: CV/Dunn, charge–discharge, Tafel and basic electrochemistry |

All of these are plain JavaScript with no dependencies. So the app can be a browser page that runs the science directly, without NumPy/SciPy. That removes the main Windows packaging risk.

**Permission:** EIS-01, MEMBRANE-01 and INSTRUMENT-IO-01 are ported from Thuan PHAM's code. On 2026-12-19 the owner reported that Thuan PHAM allows this code to be used in this public repository. Keep the license header in every copied file. Recommended: keep the written confirmation (email/message) with the owner's records.

**Not yet proven:** "usable" in the Library means the tool runs alone and passes its tests. It does **not** mean independently validated. The `.mpr` reader has only been tested on synthetic files. Our releases therefore include checks against real files and EC-Lab.

## 2. Who it is for and what it does

Researchers who measure impedance on membranes and electrolytes, and today go from EC-Lab to Excel/Origin to get a conductivity value or a fitted circuit.

Jobs, in priority order:
1. Open EC-Lab files and look at Nyquist/Bode plots, several spectra together.
2. Get membrane resistance and conductivity, with uncertainty.
3. Fit an equivalent circuit.
4. Follow conductivity over temperature (Arrhenius/VTF).
5. Export publication figures and a reproducible result table.

Not in v1: instrument control, cloud, AI interpretation, DRT, CV/GCD (planned later).

## 3. Rules kept from the Phase 0 specs

- Raw files are never changed. Every row keeps a stable ID. Invalid rows are shown with a reason, never dropped silently.
- Im(Z) keeps its sign; Nyquist shows −Im(Z) as a display choice only. Units and sign are never guessed from the curve shape.
- No hidden averaging, smoothing or fitting. Zoom and style never change data or results.
- A result stores what produced it: file hash, selected points, method, settings, tool version. Changing the data marks old results "stale".
- The resistance method is always named on the result (HF intercept, arc, fit parameter, manual).
- Private lab files never go into this public repository.

## 4. How we use Library tools

- Copy each tool file **unchanged** into `app/lib/` and record the Library commit in `library.lock.json`.
- If a tool has a bug or misses something, fix it in the Library (with a test), then copy the new file. Never edit the copy.
- Our own code is the screens, the project file, and the glue between tools.
- The synthetic known answers from PR #1 (`fixtures/spec/eis_v01_known_answers.json`, already checked correct) become automated tests run against the copied tools.

## 5. Decisions (owner)

| # | Decision | Recommendation | Answer |
|---|---|---|---|
| D1 | Use Library toolbox files as the science engine | Yes | |
| D2 | Thuan PHAM code in this public repo | — | **Allowed** (owner, 2026-12-19) |
| D3 | App type | Browser page + small local launcher (as in the spike PR #6); desktop wrapper later only if needed | |
| D4 | Who checks the science | A named person (owner or colleague), not an AI reviewing itself | |
| D5 | Real test files | Owner collects 5–10 private `.mpt` files, plus `.mpr` of the same measurements, plus known results (e.g. conductivity from Excel). Kept outside this repo | |
| D6 | Old draft PRs #1, #6, #7, #8 | Keep the fixtures and spike ideas; close the PRs after this roadmap is accepted | |

## 6. Releases

Sizes are rough effort for one developer (S ≈ 1 week, M ≈ 2–3 weeks), not deadlines.

### Release 1 — "Open my data and get conductivity" (M)

- Open `.mpt`, CSV/TXT or paste; a preview shows columns, units, sign of Im(Z), and rows with problems.
- Nyquist (equal axes option) and Bode plots, several spectra overlaid; click a point to see its row.
- Membrane resistance with a chosen, named method (MEMBRANE-01 `membraneResistance`).
- Conductivity, through-plane or in-plane, with uncertainty (MEMBRANE-01 `conductivity`).
- Save/reopen a project; export a CSV result table.
- Runs on Windows with a double-click.

Done when: the synthetic known answers pass against the tools; the owner's real `.mpt` files give the same points as EC-Lab and the same conductivity as the owner's Excel (within an agreed tolerance); the owner tries it on Windows and is happy with the screens.

### Release 2 — "Fit circuits and temperature series" (M)

- Circuit fit (EIS-01 `fitEIS`) with presets such as R-p(R,CPE), R-p(R,CPE)-W, two arcs; also typed circuits.
- Show residuals, standard errors, and the tool's warnings (not converged, parameter not determined).
- Use a fitted resistance for conductivity.
- Temperature series: plateaus, Arrhenius and VTF (MEMBRANE-01 `temperatureSeries`).

Done when: fits on the owner's real spectra agree with EC-Lab Z Fit within an agreed tolerance; Arrhenius results match the owner's previous analysis; the scientific reviewer (D4) agrees.

### Release 3 — "Publish and pilot" (S–M)

- Publication export (SVG/PDF/PNG at set size and DPI).
- `.mpr` support switched on **only if** the owner's real `.mpr` files give the same data as their `.mpt` exports; otherwise a clear "please export .mpt" message.
- Two or three lab members use it for two weeks; fix what they find.

Done when pilot users can do their normal EIS analysis without Excel/Origin and the owner approves **v1.0**.

### Later (each needs a one-page plan first)

Kramers–Kronig data check (not in EIS-01 yet; add to the Library), CV/Dunn (CV-01), charge–discharge (GCD-01), Tafel/basic electrochemistry (ECHEM-BASIC-01), DRT, more instrument formats, batch processing.

## 7. Way of working

- One release at a time. One gate per release: tests pass on Linux and Windows, the owner tried it, and (Release 2) the science reviewer agreed.
- Work on a branch, open a pull request, merge to `main` after review. No long stacks of draft PRs.
- Documents are short and written for people.
- Library fixes go to the Library repository, not into this one.

## 8. Main risks

| Risk | What we do |
|---|---|
| Real EC-Lab files differ from the synthetic ones | Real files in D5; test each EC-Lab version used |
| `.mpr` reader wrong on real files | `.mpr` stays off until it matches `.mpt` exports |
| Library tools not independently validated | Compare with EC-Lab and Excel on real data before each release |
| Fits look good but mean little | Show residuals, standard errors and warnings; resistance method always named |
| Library changes break the app | Pin the Library commit; update copies on purpose, with tests |
