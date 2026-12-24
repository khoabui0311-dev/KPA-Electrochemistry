# KPA Electrochemistry 1.2 restricted beta: what is in it, what is qualified, how to test it

**State: trial integration, not accepted, not a release.** **Do not use this tree for real data.** The review of #34 requires changes, and one commit of #35 has no verdict. Until both exact heads are accepted there is no integration pull request, no CI run and no download of this tree.

## Blocking

1. **#34, wrong numbers without a message.** In a workbook, rows labelled `-` in the column that separates the curves are added to every other curve; the result says "current". Reproduced here: 4 rows become 8; the same table as CSV is right. (`curve` in `app/src/suite/columns.mjs`)
2. **#34, frozen window.** Exporting CSV with a text cell of about eight or more whole numbers followed by a word takes seconds and grows quickly with each number. Reproduced here. (`NUMBERS` in `app/src/io/cells.mjs`)
3. **#35:** the commit `265ac68..1eefedd` needs an independent verdict.

Items 1 and 2 are left for #34 to fix, so that the reviewed code and this tree stay the same.

## Inputs

| Input | Exact head | Independent verdict |
|---|---|---|
| #32 restricted beta 1.1.0-rc.8 (EIS, CV, charge–discharge, catalysis, electrolyzer, flow battery, piezoionic, simulation) | `0e8b1131a3efe25c433bfa345e37dd6cfc4b50fd` | accepted |
| #33 Piezo-EIS, already merged into #32 | `a84cde93ef53280fb9363ed98385f8d76d9fe071` | accepted |
| #32 with #33 | `604caf1299acf6c6dafe871313c8ed3131320944` | equals the merge of the two accepted heads, no manual change |
| #34 Excel, batch, export | `91a09b755a07a0e6aaac76889ac61bd7161be881` | **changes required** (2026-12-24): findings 1 to 5 closed, two new faults, see Blocking |
| #35 simulation studies | `1eefedd649e61cc26f69f1a498981b99c779e728` | **pending**: accepted at `265ac68`; the one commit after it is not reviewed |
| Library #62 | `6b7188a4bdc7107299156e25a2b9d6ea0acf854d` | accepted; not merged into the Library's `main` |

## Library files

| File in `app/lib/` | Library commit | Git hash |
|---|---|---|
| ten files: `kpa_instrument_io`, `kpa_eis`, `kpa_membrane`, `kpa_plot_geometry`, `kpa_curve_picking`, `kpa_cv`, `kpa_gcd`, `kpa_echem_basic`, `kpa_piezo`, `kpa_pzsim` | `499e6c1ce234b2659279b90aa057faf85705392a` | in `library.lock.json` |
| `kpa_piezo_eis` | `7fd9610b4a87e74d60072bab5bd8ae77c14e94a3` | `7a512e1cc92244698bcd1b4aacf699e3c7d090e4` |
| `kpa_pzsim_analysis` | `6b7188a4bdc7107299156e25a2b9d6ea0acf854d` | `033c25aee13c9ffafc8574414a1815b07f4e943f` |

Every result names the commit of its own tool. Simulation results name `6b7188a`: it holds both files they use, and its `kpa_pzsim` is the same as in `499e6c1`.

## Qualification

"Calculated data" means synthetic data with known answers. **No row has been compared with a real instrument file.**

| Part | Checked with calculated data | May be used as a number | Held back or marked |
|---|---|---|---|
| EIS | yes, reviewed | estimates of the named method | cut-off arcs, exchangeable arcs and unverified saved results ask or refuse |
| CV, catalysis, electrolyzer, flow battery | yes, reviewed | exploratory | see the warnings of each result |
| Charge–discharge | yes, reviewed | exploratory, limits where a switch is not recorded | paused or unresolved cycles get no value |
| Piezoionic, Piezo-EIS | yes, reviewed | exploratory; "derived" needs the circuit you confirmed | fits that miss their points are refused; no permittivity from a CPE |
| Simulation 1D, closed electrodes | yes, against an independent solver | model prediction only | drained layers are 32–43 % low on usual meshes; warned |
| Simulation, open electrode with `k_C` or `s_p` | the voltage is wrong | **no** | **voltage not resolved**: marked in every file; no score, no mesh verdict, no fit |
| Simulation, absolute 2D and 3D voltages | not settled | **no** | exploratory; resolved double layers in 3D are closed |
| Excel and CSV in and out | **no**: curves separated by a column can be wrong, see Blocking | **no** | no workbook saved by Microsoft Excel was tested |
| `.mpr` | reader only | **no, import is off** | needs real `.mpr`/`.mpt` pairs |

Other known limits:
- The simulation couples one way: the electric field does not push the liquid. Nothing in it has been compared with a recording, so it cannot validate a gel.
- A fit inside the limit of EIS can still be the wrong circuit.
- A recorded current step inside a discharge can still give a low R² and the advice "battery".
- Simulation results saved by rc.8 open unchanged and out of date.
- Projects that hold a workbook are file version 4; rc.8 refuses them as newer.
- The CSV of one result names its dataset but not the Excel sheet if you renamed the dataset. *Provenance* in **Export data…** always names the sheet.
- The Windows package is not signed.

## Owner test with real data

Keep the files private and out of this repository. Write down the app version and the SHA-256 of the zip with every result.

| # | Do | Right when |
|---|---|---|
| 1 | On a lab PC without Python and Node: extract the zip, double-click `KPA Electrochemistry.cmd` | The browser opens the app; **Quit** ends it |
| 2 | Open a project from 1.1.0-rc.8, press nothing, save it under a new name | All old values are there; only simulation results are out of date |
| 3 | Import 5 to 10 `.mpt` impedance files, one of them cut off or leaking; fit the same circuit and range in EC-Lab Z Fit, weighted by \|Z\| | You accept the differences in R, Q, n, their errors, and in σ against your old Excel |
| 4 | Import one file of each other technique you use | You accept the differences to your usual evaluation |
| 5 | Save the same measurement as `.xlsx` with your own Excel, with one formula column | The app asks about the formulas; the results equal those of step 3 or 4 |
| 6 | Import several sheets and files in one go, one of them damaged | **Details…** names the damaged one; the others are complete |
| 7 | **Export data…** as workbook and as French CSV, open both in Excel | Numbers are right, no cell calculates anything, *Provenance* names file, sheet, columns, commit |
| 8 | Fit the impedance of a real gel cell, confirm it under Piezoionic, compare σ with step 3 | Same σ; every other value reads "exploratory" or "derived" |
| 9 | Compare a real voltage recording with the model, with measured geometry, stiffness and permeability | You read it as a comparison only; "not resolved" cases give no score |
| 10 | `/mpr_check.html` with real pairs, see [IO-1.2.md](IO-1.2.md) | Send the report; import stays off until a reviewed change |
| 11 | Save, quit, start again, open | Everything as before, nothing calculated again |
