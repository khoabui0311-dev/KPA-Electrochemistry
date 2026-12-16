# EIS-01A spike validation checkpoint — 2026-12-16

Scope: app-only, `spikes/eis01a/**`, no imported code, no lock/main changes, no private experimental data. Owner continuation authorizes this mock-only spike; parent planning and transfer/implementation gates remain open. No independent review claimed.

Environment: Linux x86_64, Python 3.12.16, Node v24.24.0, installed Matplotlib for static asset generation and optional Playwright (not runtime dependencies). No network downloads or dependency installation.

| Check | Command from repo root | Actual |
|---|---|---|
| Python syntax | `python -m py_compile spikes/eis01a/server.py spikes/eis01a/make_static_preview.py` | PASS |
| JS syntax | `node --check spikes/eis01a/web/app.mjs` and `node --check spikes/eis01a/web/state.mjs` | PASS |
| Real local HTTP | `python -m unittest discover -s spikes/eis01a/tests -p 'test_*.py' -v` | 8/8 PASS; loopback, exact static routes, exact immutable F05/F01, intentional fixture hash mismatch 503, forged Host 403, traversal 404, POST 405, no remote script/style links |
| Pure JS state | `node --test spikes/eis01a/tests/state.test.mjs` | 5/5 PASS; preserved original rows/duplicates; separate IDs; view-only selection and navigation; invalid IDs/contracts rejected |
| CLI launch | subprocess `python spikes/eis01a/server.py --no-open --port 0`; GET health/mock via urllib; SIGINT | PASS; HTTP 200; F05=9, F01=4 original rows; fixture blob a0d27bffe36c4b853546aac18fbbf908e16d0c98; exit 0 |
| Browser smoke | `python spikes/eis01a/tests/browser_smoke.py` | BLOCKED_ENV before page load: Playwright Chromium headless-shell executable absent; system `chromium --version` also fails because /usr/lib/chromium/chromium absent. No DOM, interaction, browser offline/CSP or visual validation claimed. Smoke written for desktop 1366x768 and 390px mobile, must execute where Chromium installed. |
| Windows launcher | `spikes/eis01a/launch.cmd` | NOT RUN (Linux environment); no Windows install/desktop packaging claim. |

Reference: `fixtures/spec/eis_v01_known_answers.json` in planning candidate, exact blob a0d27bffe36c4b853546aac18fbbf908e16d0c98. The synthetic rows are served verbatim; test checks data against pinned reference rather than a parser, fitter or new data model. Test-only static F05 illustration uses actual reference coordinates and -Im sign; no runtime plotting or scientific validation. No real file parsing or fitting, uncertainty, persistence, export, graph linking, browser usability, or real-device compatibility evidence. No screenshot fabricated.

### Independent-review next steps
Review exact tree/file inventory and verify parent not accepted; run above tests; rerun browser smoke and inspect the real page (keyboard focus, table scroll, text contrast, graph asset load, no external requests); test Windows 3.12 launch on clean machine; confirm proposed transport architecture or changes. Then ask owner to approve bounded 01B scope only after Library rights, required components and scientific method acceptance. No self-merge or release.
