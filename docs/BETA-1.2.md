# KPA Electrochemistry: what is qualified, known limits, owner test

**Current version: 2.1.1, for the owner's restricted test. Not ready for general release.** The Library commit of every tool is in [`library.lock.json`](../library.lock.json); the file reader `kpa_instrument_io` is at `5c2202c97585c692e278f28805c5a2a6e95d964f` (Library #71). The sections [Qualification](#qualification) and [Owner test with real data](#owner-test-with-real-data) hold for this version.

## New in 2.1.1

Corrections after a review of the whole app. Saved charge–discharge and flow battery cycling results open *out of date*; calculate them again:
- **Current of a charge–discharge file**: it was the middle one of all recorded currents, so a cell charged slowly and discharged fast was listed at its charging current. This also moved its C-rate, its place in the plots against current, and the current density and flow factor of a flow cell. It is now the discharge current of the cycles in use. Capacities, energies, efficiencies and ESR were right.
- **Fade after formation cycles**: only the cycles of the fade line have to be at one current.
- **1C** is no longer given as 0 mA when the capacity it rests on is not known.
- **Oven program**: `7,5` was read as 7 and then 5. A comma between two digits is now refused, and so are text and a wrong number of hold times.
- **Temperature log**: the day or the month may come first (the app asks when a date can be read both ways), AM and PM are read, and the date and the time may stand in two columns.

## New in 2.1.0

The piezoionic part is taken out: experiments, impedance of a gel cell, simulation and play. Version 2.0.1 is the last release that has it.
- Projects that hold piezoionic recordings or results still open. The app says how many it does not show, and writes them back unchanged when you save, so 2.0.1 can still show them.
- A CV, a polarization curve or a voltage recording that was imported there stays usable: open the technique of the data and choose it under *Also use*.
- No other calculation was changed.

## New in 2.0.2

Corrections after the independent review of 2.0.1. Film conductivities saved before open *out of date*:
- **Film conductivity**: currents that are close to each other were taken for one, so an offset of the voltage counted as resistance. Steps are now told apart by the scatter of the current; where that is not possible, no number is given.

Also: a time the file does not give stays empty; a temperature log needs a time unit; a project counts as saved only when you confirm the file; the recovery copy says when it is pending or failed; `.mpr` impedance files keep the kind their settings name; a missing mass, volume or electron number no longer holds back the measured capacity.

## History: 1.2.0-beta.3

This part describes the beta of December 2026. Its state, commits and pins are not those of the current version.

**State then: draft candidate 1.2.0-beta.3 for the owner's test. Not a release, not merged into `main`.** It is 1.2.0-beta.2 (`594edfb`) with the changes under "New in beta.3"; these were tested by the session that made them, not reviewed by another. beta.2 starts from the accepted #39 (`0a6c3f51f8d9f4ef39289dbc6b90c14ace24f7d2`), which stays the fallback. The changes of beta.2 were accepted by an independent delta review for the restricted owner test (#40). `.mpr` import is on, with a warning. The commit and the SHA-256 of the Windows zip stand in the pull request.

### Inputs

| Input | Exact head | Independent verdict |
|---|---|---|
| #32 restricted beta 1.1.0-rc.8 (EIS, CV, charge–discharge, catalysis, electrolyzer, flow battery, piezoionic, simulation) | `0e8b1131a3efe25c433bfa345e37dd6cfc4b50fd` | accepted |
| #33 Piezo-EIS, already merged into #32 | `a84cde93ef53280fb9363ed98385f8d76d9fe071` | accepted |
| #32 with #33 | `604caf1299acf6c6dafe871313c8ed3131320944` | equals the merge of the two accepted heads, no manual change |
| #34 Excel, batch, export | `6d6485d7f81595855ecbf655e1965f437c988405` | accepted (2026-12-24) |
| #35 simulation studies | `1eefedd649e61cc26f69f1a498981b99c779e728` | accepted at `265ac68`; the one commit after it, a mesh warning in the voltage fit, was checked for this candidate by a session that did not write it: same numbers, correct warnings |
| Library #62 | `6b7188a4bdc7107299156e25a2b9d6ea0acf854d` | accepted; still a draft, not merged into the Library's `main`. Keep this commit |
| #39 circuit fit, batch check, marked result | `0a6c3f51f8d9f4ef39289dbc6b90c14ace24f7d2` | accepted |
| Library #68 (membrane, CV, GCD, piezo) | `287bad366790eac2f6f2d2be802410d0ddb086f3` | accepted within its scope; j₀ beside a limiting current is outside it. Keep this commit |
| #36 check runner `tools/verify.mjs` | `9625fd864fa5f0ec7913d8e48025a42227ee44e3` | accepted; its settings here list every gate of the CI |

### Library files of 1.2.0-beta.3

| File in `app/lib/` | Library commit | Git hash |
|---|---|---|
| `kpa_instrument_io` | `6e161143cf4483adcf4c8d7e6887266050f5d9dd` (Library #70, not merged) | in `library.lock.json` |
| `kpa_eis`, `kpa_plot_geometry`, `kpa_curve_picking`, `kpa_echem_basic`, `kpa_pzsim` | `499e6c1ce234b2659279b90aa057faf85705392a` | in `library.lock.json` |
| `kpa_membrane`, `kpa_cv`, `kpa_gcd`, `kpa_piezo` | `287bad366790eac2f6f2d2be802410d0ddb086f3` | in `library.lock.json` |
| `kpa_piezo_eis` | `7fd9610b4a87e74d60072bab5bd8ae77c14e94a3` | `7a512e1cc92244698bcd1b4aacf699e3c7d090e4` |
| `kpa_pzsim_analysis` | `6b7188a4bdc7107299156e25a2b9d6ea0acf854d` | `033c25aee13c9ffafc8574414a1815b07f4e943f` |

Every result names the commit of its own tool. Simulation results name `6b7188a`: it holds both files they use, and its `kpa_pzsim` is the same as in `499e6c1`.

### New in beta.3

- **Unsaved work** is copied in the browser of this computer shortly after each change. After a crash or a closed window the first screen offers it, for 30 days. Saving, or a confirmed "without saving", removes the copy. It is no backup: another browser, or another address of the app (a second copy started while the first runs), does not see it.
- **Files of another technique**: a CV or charge–discharge file of EC-Lab, or any impedance file, dropped on the wrong technique is offered to the right one. The app asks; it never moves a file by itself.
- **Scan rate**: when neither the header nor the file name gives it, it is measured from the time column over full sweeps, shown as "measured from the time column", and can be changed. Files with sweeps of different rates get none.
- **First screen** with the possible actions.
- **`.mpr` files open directly** (owner's decision), each with a warning, because no file was compared with its EC-Lab text export. The reader (Library #70) used to take files of current EC-Lab versions for an old version.
- No calculation was changed.

### What changed since #39

- **CV peaks**: you choose one definition for both peaks of a cycle: top of the measured curve, or highest point above the baseline. Where it cannot be found, the value is left out with the reason. Before, one cycle could mix both. Results and files name the definition, the windows and the baseline.
- **CV figures**: whole cycles are drawn, with their numbers, and the figure says which. Tables use every point.
- **Charge–discharge**: a recorded current step inside a discharge is named; no capacitance and no advice "battery" there. Holes in a recording are named with their share of the charge.
- **Temperature series**: it says when it uses another conductivity than the one marked ★.
- **Butler–Volmer**: beside a fitted limiting current, j₀, α and the resistance are never results, on the screen, in files and in results saved earlier. D and k⁰ are withheld where the peak current does not follow √v.
- **Import**: a cycle column with `1.1` and `1.10` was read as one cycle in EIS, and as one curve in a worksheet with text cells. Now the app asks.
- **Simulation**: no mesh verdict where nothing moves.
- **Old results** of conductivity, CV, charge–discharge, flow battery and piezoionic recordings open unchanged and *out of date*, because their Library files are newer. Calculate again before you use them. Circuit fits stay current.

## Qualification

"Calculated data" means synthetic data with known answers. **No row has been compared with a real instrument file.**

| Part | Checked with calculated data | May be used as a number | Held back or marked |
|---|---|---|---|
| EIS | yes, reviewed | estimates of the named method | cut-off arcs, exchangeable arcs and unverified saved results ask or refuse |
| CV, catalysis, electrolyzer, flow battery | yes, reviewed; the CV peaks of this candidate are not | exploratory | E_p is good to about half the point spacing; see the warnings of each result |
| Charge–discharge | yes, reviewed | exploratory, limits where a switch is not recorded | paused or unresolved cycles, and discharges with a current step, get no capacitance |
| Excel and CSV in and out | yes, reviewed | values as stored in the file; formulas only after you confirm them | no workbook saved by Microsoft Excel was tested |
| `.mpr` | made-up files; four real files only against a second decoding | check against EC-Lab first; every file warns | needs real `.mpr`/`.mpt` pairs |

Other known limits:
- A fit inside the limit of EIS can still be the wrong circuit.
- Projects that hold a workbook are file version 4; rc.8 refuses them as newer.
- Projects that hold a `.mpr` file need 1.2.0-beta.3 or later; older versions refuse them.
- The Windows package is not signed.

## Owner test with real data

Keep the files private and out of this repository. Write down the app version and the SHA-256 of the zip with every result.

| # | Do | Right when |
|---|---|---|
| 1 | On a lab PC without Python and Node: extract the zip, double-click `KPA Electrochemistry.cmd` | The browser opens the app; **Quit** ends it |
| 2 | Open a project from 1.1.0-rc.8 or 1.2.0-beta.1, press nothing, save it under a new name | All old values are there; circuit fits are current, the results listed above are out of date |
| 3 | Import 5 to 10 `.mpt` impedance files, one of them cut off or leaking; fit the same circuit and range in EC-Lab Z Fit, weighted by \|Z\| | You accept the differences in R, Q, n, their errors, and in σ against your old Excel |
| 4 | Import one file of each other technique you use | You accept the differences to your usual evaluation. For a CV, calculate the peaks with both definitions and keep the one you mean |
| 5 | Save the same measurement as `.xlsx` with your own Excel, with one formula column | The app asks about the formulas; the results equal those of step 3 or 4 |
| 6 | Import several sheets and files in one go, one of them damaged | **Details…** names the damaged one; the others are complete |
| 7 | **For publication: Data…** as workbook and as French CSV, open both in Excel | Numbers are right, no cell calculates anything, *Provenance* names file, sheet, columns, commit |
| 8 | `/mpr_check.html` with real pairs, see [IO-1.2.md](IO-1.2.md) | Send the report; the warning stays until a reviewed change |
| 9 | Save, quit, start again, open | Everything as before, nothing calculated again |
