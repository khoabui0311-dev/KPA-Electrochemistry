# KPA Electrochemistry

Local app for electrochemical impedance (EIS): open EC-Lab files, plot Nyquist/Bode, get membrane resistance and conductivity, fit circuits, export figures.

Status: in development — see **[PLAN.md](PLAN.md)** for milestones and tasks.

## Start

Needs Python 3.8+ and a current browser (Edge, Chrome or Firefox). Nothing to install, no internet.

- Windows: double-click `run.cmd`
- Linux/macOS: `python3 run.py`

Your browser opens the app. Stop it with **Quit** in the app, or close its console window.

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
