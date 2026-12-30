# KPA Electrochemistry

Local app for electrochemistry in eight techniques next to impedance, all in one project file:

| Technique | What it calculates |
|---|---|
| **EIS** | Nyquist/Bode, membrane resistance and conductivity, circuit fits, temperature series (Arrhenius, VTF) |
| **CV** | Cycles and peaks, Dunn, Trasatti, kinetics, capacitance |
| **Charge–discharge** | Capacity, capacitance, ESR, efficiencies, cycling, self-discharge |
| **Electrocatalysis** | LSV with RHE and ohmic correction, Tafel, C_dl/ECSA, stability, Faradaic efficiency |
| **Electrolyzer** | Losses, efficiency, kWh/kg, durability |
| **Flow battery** | Cycling, polarization (ASR, peak power), OCV/Nernst, pseudo-OCV, crossover |
| **Film conductivity** | 4-band method: resistance, sheet resistance and electronic conductivity σ of a film such as PEDOT:PSS |
| **Piezoionic** | Rise and decay times, sensitivity, lock-in, load-log alignment, Butler–Volmer, D and k⁰; time scales and transport from a circuit fit that you confirm |
| **Piezoionic simulation** | Voltage of a gel under load (1D, 2D, 3D); E, permeability and up to five parameters from measurements; field maps, parts of the voltage, comparison with a recording, mesh and time-step study |

Status: **version 2.0.2**, which corrects wrong results of 2.0.1: calculate film conductivities and the peaks of short presses again. All calculations are tested with calculated data; comparison with real measurements is still open. The Library tools are those of `library.lock.json`; what is qualified, known limits and the owner test: **[docs/BETA-1.2.md](docs/BETA-1.2.md)**. Function by function: **[FEATURES.md](FEATURES.md)**. Milestones and tasks: **[PLAN.md](PLAN.md)**.

## Start

**Windows, nothing to install:** download the zip from [Releases](https://github.com/khoabui0311-dev/KPA-Electrochemistry/releases/latest), extract all of it and double-click `KPA Electrochemistry.cmd`.

From the source it needs Python 3.8+ and a current browser (Edge, Chrome or Firefox). Nothing to install, no internet.

- Windows: double-click `run.cmd`
- Linux/macOS: `python3 run.py`

Your browser opens the app. Stop it with **Quit** in the app, or close its console window.

## Use

**Home** asks what you want to find out. Drop your files there: each one opens in the technique it belongs to, and where a file does not say it, the app asks. **Try an example** shows a technique with calculated data. The bar on the left changes the technique; the line at the top follows the work: **1 Data → 2 Analyze → 3 Compare → 4 Export**. At the bottom you see what is open, plotted and used, and the state of the results.

**Simple** shows the settings a calculation needs; the others are folded under **More settings**, which names every one you changed. **Advanced** shows all. Both calculate the same. The sun button changes between a light and a dark screen; exported figures are always on white.

1. **Import files…** (or drop files, or **Paste…**). Check the columns, units, sign and decimal separator in the preview. The app asks when a file is unclear; rows it cannot use stay in the table with the reason. **Details…** shows later how every file was read, and which ones were refused. **Demo** opens calculated example spectra (R = 25, 20 and 105 Ω); beside your own data it asks first.
2. ◉ shows or hides a sample in the plots, nothing else. A click opens it. Drag = zoom, Shift+drag = move, wheel = zoom, double-click = reset. Click a point to see its row in the table.
3. On the right choose the resistance method and the geometry, then **Calculate**. **Calculate several…** and **Copy geometry to…** ask for the samples and name them first; nothing is selected beforehand. The list says for each sample whether R, σ and its uncertainty will be there, and if not, why. The resistance comes from this panel or from the circuit fits, as you choose there; every sample keeps its own circuit, ticked resistor and geometry. Results you see are estimates from the named method; changed inputs mark them *out of date* until you calculate again.
4. **Circuit fit**: choose or type a circuit (`R1-p(R2,CPE1)`; `-` in series, `p(…)` in parallel), press **Fit**, then tick which resistor is the membrane. The app never chooses it for you. Where two arcs can change places in the circuit, it lists each arc with its frequency and asks you to state which one is the membrane. It gives three verdicts: did the search converge, does the curve match, are the parameters determined. A good match does not prove that the circuit is right. **Large view** puts circuit, Nyquist, Bode and residuals side by side over the whole window; the border between them can be moved.
5. **Temperature**: for spectra measured one after another while an oven went through its steps, press **Oven program or log…**: type the program (from, to, step, hold, rate; also back down, or cooling by itself) or choose a temperature log. The times come from the files, or you type them; a time that a file does not give stays empty, and a log column without a time unit is used only after you state the unit. The app shows every spectrum on the curve before anything is written, then finds the stable points: the last spectra of each step whose conductivity no longer changes. Otherwise give spectra of one sample the same series name, enter each temperature, choose which conductivity to use, **Calculate series**. You get Ea (kJ/mol and eV) and VTF parameters, or the reason why the points do not support them, and how well each model is supported (AICc). The app does not choose the model. Where the chosen arc of one temperature continues as another arc at the next, no series is calculated until you change the choice or confirm it. The same holds where the chosen resistors cannot be compared, for example a plain arc at one temperature and a Randles block at the next. With one arc in the fit there is nothing to compare: the series is calculated, and says that membrane or electrode is your assignment.
6. **Export: Figure…**: SVG or PNG with your size, resolution, font and axis limits. Warnings about the fits stand in the picture; all notes are also stored in the file. No curve is drawn from a saved result that is *not verified*.
7. **Compare: Results** lists all results with their state, also refused ones. A sample can have two valid results, one from the resistance panel and one from the circuit fit: both name their source, the app prefers neither, and you can mark (★) the one you report. The mark lapses when its result is out of date or calculated again; **Export CSV** there. **Export: Data…** writes a workbook or CSV. Neither is a project: **Save project** writes one `.kpa.json` file (original data, settings and results) to your browser's download folder. The browser does not tell the app whether the file was written: press **File is there** when you see it. Until then the work counts as not saved and its recovery copy stays. **Open…** brings the project back unchanged. Saved EIS results whose numbers do not fit together keep their values and are marked *not verified*.

8. **Other techniques** (on the left; a small screen shows their calculations as one list, **Show**): import the files there, say what each column is and its unit, tick the datasets to use (◉ only plots them), open a calculation, fill in the settings (`*` = needed; nothing is guessed) and press **Calculate**. The result opens with its main numbers, then warnings, plots, tables and the method. For a battery, state the theoretical capacity (or n and M; LiFePO₄ and others are ready) for the utilization and the C-rate. Capacity and capacitance can be given per mass, area or volume. **Keep** stores it next to the next one; **CSV** and **Record** save it with everything it was made from. What is available: [FEATURES.md](FEATURES.md).
9. **More room**: `‹` `›` close the side columns, their edges can be dragged (or arrow keys), **Focus plots** closes both, ⤢ gives one plot the full width. Zoom, axes and data stay as they are.

Limits:
- All results of the techniques next to EIS are exploratory: tested with calculated data only.
- A simulation is a prediction of a model. That it converged does not say that it describes your gel; tick the finer mesh to see whether the numbers depend on it. The change it shows is not a bound of the error, and absolute voltages of 2D and 3D cells are exploratory. **Mesh and time steps** repeats the run on several levels; even a steady trend there is no proof. The mark **voltage not resolved** means: look at the curves, do not use the number. The model couples one way: pressure moves liquid and ions, the electric field does not push the liquid back.
- Charge–discharge: a switch of the current is known only when the file has a line on both sides of it at the same time. Otherwise charge, energy, efficiencies, power and ESR are given as lowest and highest value, not as one number. The limits cover the switch time, not the noise, and hold only under the conditions listed with the result. Every switch and rest of a cycle is checked; if one cannot be established, the cycle gets no charge, efficiency, capacitance or ESR at all. Without a current column a rest cannot be told from slow charge or discharge: import the current, or untick the rests if there are none.
- Electrolyzer voltages hold from 0 to 100 °C (liquid water, gases at 1 bar); E_tn is the 25 °C value. For steam or below 0 °C, choose the custom product and type the reversible voltage.
- Not yet compared with real instrument files or with EC-Lab Z Fit.
- Excel: `.xlsx` and `.xlsm` only; formulas are not calculated. All formats and limits: [docs/IO-1.2.md](docs/IO-1.2.md). Binary `.mpr` files are read with a warning until real `.mpr`/`.mpt` pairs agree; compare yours at `/mpr_check.html` in the running app.
- The stated uncertainty of σ covers the geometry only. The standard error of a fitted R is listed separately and not included; the choice of method or circuit is covered by neither.
- Automatic resistance needs the low-frequency end of the arc. When it is cut off, also by a leaking blocking cell, the app asks for your choice instead of a value.
- The checksums in a project file show changes; they do not protect against someone who recomputes them. Results saved before 1.1.0-rc.2 have none and say so.
- Every temperature has the same weight in the Arrhenius and VTF fits.

## Windows version

`python tools/build_windows.py` makes `dist/KPA-Electrochemistry-…-windows-x64.zip`: extract, double-click `KPA Electrochemistry.cmd`; no Python needed. It is not signed, so Windows may warn.

### Owner test with real files

Still open. Until it is done, check the values you publish against EC-Lab or your usual evaluation. Keep the files private and out of this repository.

1. **`.mpt` against EC-Lab Z Fit:** take 5 to 10 EIS files, also a leaking or cut-off one. Import each `.mpt`; compare the number of points, first and last frequency, and the sign of −Im(Z) with EC-Lab. Fit the same circuit over the same frequency range with the same weighting in both; the app weighs by |Z|. Compare each R, Q, n and its error, then σ with your old Excel value. Note every difference; no limit for "equal" is set in the app, you decide it.
2. **`.mpr`:** import warns. In the running app open `/mpr_check.html` and choose an `.mpr` and the `.mpt` exported from it. The report holds no measured values and no file names; send it. The warning is taken away for a file version only after real pairs of that version agree.
3. **Other techniques:** open one real file of each kind you use and compare with your usual evaluation. For charge–discharge, record the current and a line on both sides of each switch if the instrument can.

## Tests

`node --test "app/tests/*.test.mjs"` and, with Playwright available, `node app/e2e/acceptance.mjs`, `node app/e2e/v1.mjs`, `node app/e2e/suite.mjs`, `node app/e2e/io.mjs`, `node app/e2e/ux.mjs`, `node app/e2e/fitting.mjs`, `node app/e2e/simulation.mjs`, `node app/e2e/start.mjs`, `node app/e2e/version2.mjs` and `node app/e2e/integration.mjs` (drive the real app). `node app/e2e/package.mjs <folder>` checks the extracted Windows version.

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
