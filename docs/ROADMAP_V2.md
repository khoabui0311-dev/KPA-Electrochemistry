# EIS Studio — Roadmap v2 (proposal)

Status: **proposal for owner review** (2026-12-19). It does not replace `docs/ROADMAP.md` until the owner accepts it. It authorizes no code by itself; each release starts only when the owner says "go" for it.

This roadmap replaces the EIS-first proposal in draft PR #1 (`docs/EIS_FIRST_ROADMAP.md`). It keeps the scientific content of the three Phase 0 specs in that PR (import contract, scientific spec, Library adoption notes) and the synthetic known-answer fixtures, which were checked and are correct. What changes is the order of the work, the size of each step, and how gates work.

## 1. What we are building and for whom

A local, offline app for researchers who measure impedance (EIS) on membranes, electrolytes and electrodes, and who today use EC-Lab plus Excel/Origin to get from a spectrum to a conductivity value or a fitted circuit.

The jobs it must do well, in priority order:

1. **Look at spectra.** Open BioLogic `.mpt` or a CSV, see Nyquist and Bode plots, compare several spectra.
2. **Get conductivity.** Choose a resistance in a named, traceable way and compute σ from the sample geometry, with uncertainty.
3. **Fit a circuit.** Fit a small set of standard circuits, including CPE, with honest diagnostics.
4. **Report.** Export publication figures and a result table that can be reproduced later.

Things the first version will not do: instrument control, cloud accounts, AI interpretation, DRT, CV/GCD/Tafel, or a promise to read every instrument format.

## 2. Principles kept from the Phase 0 specs

These are good and stay unchanged:

- Raw files are never modified. Every source row has a stable ID. Acquisition order, duplicates and invalid rows are kept and shown, never silently dropped.
- Im(Z) is stored with its sign. Nyquist plots −Im(Z) as a display transform only. Sign and units are never guessed from the shape of the curve; Hz vs rad/s and Ω vs kΩ are explicit.
- No hidden averaging, smoothing, sorting, extrapolation or fitting. Zoom and style never change data, masks or results.
- Results store their inputs: data revision, selected rows, model, weighting, settings, software version, residuals and diagnostics. Changing the data marks old results stale instead of overwriting them.
- "Bulk resistance" is never assumed. The user picks a named resistance method (see Release 2).
- Thuan's code is reference only. Phong's MIT code keeps its notices. Private lab data never goes into this public repository.

## 3. Decisions the owner needs to make first (Release 0)

Release 0 is a short, decision-only step. Each item gets a one-line answer from the owner, recorded in this file.

| # | Decision | Recommendation | Why |
|---|---|---|---|
| D1 | Who owns the EIS science code (models, fitting, conductivity)? | **This app owns it** in a self-contained Python package (`eis_core/`) with its own tests. Offer it to the Library later. | The plan in PR #1 waits on Library tasks LIB-S02/Q01/T01, which are BLOCKED, so fitting had no path to delivery. |
| D2 | What is in the first usable version? | Import → plots → resistance → conductivity. **Fitting comes in Release 3**, with CPE. | Fitting only ideal R‖C cannot fit real membrane/electrode data (depressed arcs). Conductivity is the most common need and has less scientific risk. |
| D3 | Default fit weighting | Modulus weighting as default, unweighted as an explicit option. Both are always shown on the result. | Unweighted fitting lets low-frequency, large-\|Z\| points dominate. Modulus weighting is the common EIS practice. |
| D4 | Third-party libraries | Evaluate before building: **impedance.py** (circuit fitting; believed MIT — verify) as an engine or at least a benchmark; **galvani** (`.mpr` reading; believed GPL — check fit with your licensing). | Could save weeks of building and validating parsers and solvers. |
| D5 | Platform | Keep the spike's architecture: local Python server + browser UI, packaged for Windows. Test Windows packaging in Release 1, not at the end. | Packaging is the main engineering risk. |
| D6 | Who does scientific review | A named person (owner or an electrochemist colleague), not another agent run from the same account. | AGENTS.md requires an independent reviewer. Self-review by the same agent setup is not independent. |
| D7 | Real test files | Owner collects 5–10 private `.mpt` files (and paired `.mpr` if possible) from the EC-Lab versions actually used, plus expected values (e.g. a known conductivity). Kept outside this repo. | Import cannot be qualified on synthetic data alone. |
| D8 | Library relationship | The app may reuse Library components that work today (graph, workbook) at a pinned commit, with license notices. Missing features are built in the app and offered upstream, not waited for. | Keeps the Library as a source, not a blocker. |

Exit of Release 0: answers to D1–D8 written below in section 8; PR #1 updated or closed; `docs/ROADMAP.md` replaced by this file; draft PRs #6, #7, #8 either rebased on the accepted plan or closed.

## 4. Releases

Each release is a working app a user can try, not a document. Sizes are rough effort for one developer (S ≈ 1 week, M ≈ 2–3 weeks, L ≈ 4–6 weeks), not deadlines.

### Release 1 — "See my data" (M)

Scope:
- Import CSV/TSV/TXT and clipboard with a preview: delimiter, decimal comma/dot, encoding, column roles (f, Re Z, Im Z or −Im Z), units, and a list of every row with its status.
- Import BioLogic `.mpt` (header, column labels, cycles/loops as separate spectra).
- Linked Nyquist (equal-aspect option) and Bode (|Z| and phase) plots; overlay several spectra; click a point to see its source row.
- Save and reopen a project file; the raw file is stored with its SHA-256.
- Windows build that starts with a double-click on a clean machine.

Done when:
- The import fixtures A, B, C and checks I01–I06, I10, I11 from `EIS_IMPORT_CONTRACT.md` pass as automated tests.
- The owner's real `.mpt` files import with the correct number of points, frequencies and signs, checked against EC-Lab.
- The owner tries it on Windows and signs off on the import screen and plots.

Not in Release 1: `.mpr`, XLSX, masking, any calculation.

### Release 2 — "Get conductivity" (M)

Scope:
- Select a frequency range (on the Bode plot or by numbers) and exclude points with a reason.
- Three named resistance methods: (1) Re(Z) at a chosen measured point; (2) high-frequency real-axis intercept by an explicit, documented method (e.g. linear interpolation between the two points where −Im Z changes sign), flagged as an estimate; (3) typed manual value with a reason.
- Conductivity: through-plane σ = L/(R·A) and in-plane σ = gap/(R·w·t), in S/cm and S/m, with first-order uncertainty when the user enters uncertainties; "unknown" when they don't.
- Result table across several samples or temperatures; CSV export; frozen result that reopens without recalculating.

Done when:
- Known answers D01–D05 and V11–V14 pass.
- Conductivity from the owner's real files matches their existing Excel/Origin numbers within an agreed tolerance.
- Scientific reviewer (D6) signs off on the resistance methods and warnings.

### Release 3 — "Fit a circuit" (L)

Scope:
- Circuit presets: R, Rs+(R‖C), **Rs+(R‖CPE)**, **Rs+(R‖CPE)+W** (Warburg), Rs+(R1‖CPE1)+(R2‖CPE2). No free-text circuit strings; a safe structured circuit format only.
- Complex nonlinear least squares with modulus (default) or unweighted weighting, bounds, fixed/free parameters, starting values.
- Diagnostics: residual plots for Re and Im vs frequency, parameter standard errors only when the Jacobian has full rank, warnings for parameters at bounds, partial arcs and ill-conditioning (rules from `EIS_SCIENTIFIC_SPEC.md` §3).
- **Lin-KK consistency check** as a data-quality screen.
- Use a fitted parameter as the resistance for conductivity (method 3 of the spec).
- Failed or cancelled fits never overwrite the previous result.

Done when:
- T01–T04 and F01–F07 pass; plus new noisy fixtures for CPE models with tolerances written down before testing.
- On the owner's real spectra, fitted parameters agree with an independent tool (EC-Lab Z Fit or impedance.py) within an agreed tolerance.
- Scientific reviewer signs off on presets, weighting and diagnostics.

### Release 4 — "Publish and pilot" (M)

Scope:
- Publication export (SVG/PDF/PNG at set physical size and DPI) from the same plots, with editable axes, legend and fonts.
- Reproducible bundle: figure, data, settings and result record.
- `.mpr` support **only if** paired `.mpr`/`.mpt` files from the owner match exactly; otherwise `.mpr` shows a clear "export as .mpt" message.
- Optional XLSX import.
- Windows installer or portable zip; backup/restore of projects.
- Pilot with 2–3 real users for two weeks; collect issues.

Done when the pilot users can do their usual analysis without Excel/Origin and the owner approves release as **v1.0**.

### Later (each needs its own short spec first)

Temperature series and Arrhenius plots; batch processing; DRT; more circuit elements and a circuit editor; other instrument formats (Gamry, Autolab, CH); CV/Dunn, GCD and Tafel modules from the original `ROADMAP.md`; phone viewer.

## 5. Order of work inside a release

1. Write or update the short spec for the release (one page; reuse the existing PR #1 specs, don't re-derive them).
2. Write the known-answer tests first, from the spec, before product code.
3. Build the smallest slice that runs end to end, then widen it.
4. Owner tries it; scientific reviewer reviews the science part.
5. Merge to `main`, tag the release.

## 6. How gates work (simpler than PR #1)

- **One gate per release**, not per work package. The gate is: tests pass in CI on Linux and Windows, the owner tried it, and (for Releases 2–3) the named scientific reviewer agreed.
- **PRs are merged to `main`** when reviewed; no long stacks of drafts built on unaccepted bases.
- **Docs are written for people**: short sentences, decisions listed at the top, commit hashes only where they are needed for reproducibility.
- Agents may implement and test; they do not sign their own work off as "independent review".
- Restricted source and private data rules from `AGENTS.md` stay in force.

## 7. Main risks

| Risk | Mitigation |
|---|---|
| Real `.mpt` files differ between EC-Lab versions | Collect real files in Release 0 (D7); test each version |
| Fitting gives misleading numbers | Modulus weighting, Lin-KK, residual plots, rank checks, comparison with an independent tool |
| Windows packaging of Python + SciPy is hard | Build and test the Windows package in Release 1 |
| Library work is blocked | App owns EIS code (D1, D8) |
| Licensing of reused code is unclear | Check each dependency's license before adoption (D4); Thuan code stays reference-only |
| Scope creep into CV/GCD/DRT | Listed under "Later"; each needs its own decision |

## 8. Owner decisions (to fill in)

| # | Answer | Date |
|---|---|---|
| D1 | | |
| D2 | | |
| D3 | | |
| D4 | | |
| D5 | | |
| D6 | | |
| D7 | | |
| D8 | | |
