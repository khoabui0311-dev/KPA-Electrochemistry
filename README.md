# KPA Electrochemistry

Local app for electrochemical impedance (EIS): open EC-Lab `.mpt` and CSV/TXT files, plot Nyquist/Bode, get membrane resistance and conductivity, compare samples, save the project. Circuit fits, temperature series and figure export come later.

Status: in development — see **[PLAN.md](PLAN.md)** for milestones and tasks.

## Start

Needs Python 3.8+ and a current browser (Edge, Chrome or Firefox). Nothing to install, no internet.

- Windows: double-click `run.cmd`
- Linux/macOS: `python3 run.py`

Your browser opens the app. Stop it with **Quit** in the app, or close its console window.

## Use

1. **Import files…** (or drop them, or **Paste data…**). Check the columns, units, sign and decimal separator in the preview. The app asks when a file is unclear; rows it cannot use stay in the table with the reason. **Load demo** opens calculated example spectra (R = 25, 20 and 105 Ω).
2. Tick samples to overlay them. Drag = zoom, Shift+drag = move, wheel = zoom, double-click = reset. Click a point to see its row in the table.
3. On the right choose the resistance method and the geometry, then **Calculate**. Results you see are estimates from the named method; changed inputs mark them *out of date* until you calculate again.
4. **Results** → **Export CSV**. **Save** writes one `.kpa.json` file (original data, settings and results) to your browser's download folder; **Open…** brings it back unchanged.

Limits: no `.mpr` or Excel files yet; the stated uncertainty covers the geometry only, not R; not yet compared with real instrument files.

## Tests

`node --test "app/tests/*.test.mjs"` and, with Playwright available, `node app/e2e/acceptance.mjs` (drives the real app).

| Path | What |
|---|---|
| `PLAN.md` | Execution plan and task list |
| `AGENTS.md` | Rules for coding agents |
| `run.cmd`, `run.py` | Launcher (local server on this computer only) |
| `app/` | The app (`app/lib/` = unchanged copies of Library tools) |
| `fixtures/synthetic/` | Made-up test data with expected answers |
| `library.lock.json` | Which Library commit the tools came from |
| `tools/update_lib.sh` | Refresh the Library copies |

Science tools come from the [KPA Library](https://github.com/khoabui0311-dev/Library). EIS, membrane and file-reading tools are ported from Thuan PHAM's code and used with his permission. No real lab data is stored in this repository.
