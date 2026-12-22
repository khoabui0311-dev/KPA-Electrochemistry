# KPA Electrochemistry

Local app for electrochemistry. Techniques next to impedance are being added (development version): **CV**. For electrochemical impedance (EIS): open EC-Lab `.mpt` and CSV/TXT files, plot Nyquist/Bode, get membrane resistance and conductivity, fit equivalent circuits, analyse temperature series (Arrhenius, VTF), export figures, save the project.

Status: v1.0 **candidate**, not a release: tested with calculated data only — see **[PLAN.md](PLAN.md)** for milestones and tasks.

## Start

Needs Python 3.8+ and a current browser (Edge, Chrome or Firefox). Nothing to install, no internet.

- Windows: double-click `run.cmd`
- Linux/macOS: `python3 run.py`

Your browser opens the app. Stop it with **Quit** in the app, or close its console window.

## Use

1. **Import files…** (or drop them, or **Paste data…**). Check the columns, units, sign and decimal separator in the preview. The app asks when a file is unclear; rows it cannot use stay in the table with the reason. **Load demo** opens calculated example spectra (R = 25, 20 and 105 Ω).
2. Tick samples to overlay them. Drag = zoom, Shift+drag = move, wheel = zoom, double-click = reset. Click a point to see its row in the table.
3. On the right choose the resistance method and the geometry, then **Calculate**. Results you see are estimates from the named method; changed inputs mark them *out of date* until you calculate again.
4. **Circuit fit**: choose or type a circuit (`R1-p(R2,CPE1)`; `-` in series, `p(…)` in parallel), press **Fit**, then tick which resistor is the membrane. The app never chooses it for you. It gives three verdicts: did the search converge, does the curve match, are the parameters determined. A good match does not prove that the circuit is right.
5. **Temperature**: give spectra of one sample the same series name, enter each temperature, choose which conductivity to use, **Calculate series**. You get Ea (kJ/mol and eV) and VTF parameters, or the reason why the points do not support them.
6. **Export figure…**: SVG or PNG with your size, resolution, font and axis limits. Notes about cut-off points or old results are also stored in the file.
7. **Results** → **Export CSV**. **Save** writes one `.kpa.json` file (original data, settings and results) to your browser's download folder; **Open…** brings it back unchanged.

8. **Other techniques** (second row of the window): import the files there, say what each column is and its unit, tick datasets, open a calculation, fill in the settings (`*` = needed; nothing is guessed) and press **Calculate**. The result shows values, plots, tables, warnings and the method. **Keep** stores it next to the next one; **CSV** and **Record** save it with everything it was made from. What is available: [FEATURES.md](FEATURES.md).

Limits:
- All results of the techniques next to EIS are exploratory: tested with calculated data only.
- Not yet compared with real instrument files or with EC-Lab Z Fit.
- No Excel files. Binary `.mpr` import is switched off until real `.mpr`/`.mpt` pairs agree; compare yours at `/mpr_check.html` in the running app.
- The stated uncertainty of σ covers the geometry only. The standard error of a fitted R is listed separately and not included; the choice of method or circuit is covered by neither.
- Every temperature has the same weight in the Arrhenius and VTF fits.

## Windows test version

`python tools/build_windows.py` makes `dist/KPA-Electrochemistry-…-windows-x64.zip`: extract, double-click `KPA Electrochemistry.cmd`; no Python needed. For the owner's test only, not for passing on. It is not signed, so Windows may warn.

## Tests

`node --test "app/tests/*.test.mjs"` and, with Playwright available, `node app/e2e/acceptance.mjs`, `node app/e2e/v1.mjs` and `node app/e2e/suite.mjs` (drive the real app). `node app/e2e/package.mjs <folder>` checks the extracted Windows version.

| Path | What |
|---|---|
| `PLAN.md` | Execution plan and task list |
| `FEATURES.md` | Library functions and where they are in the app |
| `AGENTS.md` | Rules for coding agents |
| `run.cmd`, `run.py` | Launcher (local server on this computer only) |
| `app/` | The app (`app/lib/` = unchanged copies of Library tools) |
| `fixtures/synthetic/` | Made-up test data with expected answers |
| `library.lock.json` | Which Library commit the tools came from |
| `tools/build_windows.py` | Build the portable Windows test version |
| `tools/update_lib.sh` | Refresh the Library copies |

Science tools come from the [KPA Library](https://github.com/khoabui0311-dev/Library). EIS, membrane and file-reading tools are ported from Thuan PHAM's code and used with his permission. No real lab data is stored in this repository.
