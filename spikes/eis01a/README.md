# EIS Studio — EIS-01A local architecture spike

**Disposable prototype / synthetic data only. NOT a scientific or production release.** Issue [#5](https://github.com/khoabui0311-dev/KPA-Electrochemistry/issues/5); parent [draft Phase 0 PR #1](https://github.com/khoabui0311-dev/KPA-Electrochemistry/pull/1) head `1258e87e0ba22ff497a37e07bbc5dc94a0674739`. Independent Phase 0/01A review still required. No package or source transfer: app lock `410f68e791bea28d96216ee78a6b49b190507093` unchanged; no Library ID adopted (SP01–08, SP09–21, shared graph/workbook and KPA-NUMERIC-01 are future gated candidates; no collaborator files copied).

## Launch
From an exact checkout of this branch, with Python 3.12 and any modern browser:

```sh
python spikes/eis01a/server.py
```

Windows (Python launcher + 3.12 installed): double-click `spikes/eis01a/launch.cmd`, or `py -3.12 spikes/eis01a/server.py`. The command prints a random loopback URL and opens the default browser. Use `--no-open` to open the URL manually; Ctrl+C stops the process. No pip install or Node build required to run the spike. The full repo checkout is needed because the original pinned oracle is read, not copied. This is a feasibility launch, not an installer or desktop WebView build. Windows launch not yet tested on Windows.

## Walkthrough
1. Load sample. F05 (ideal RC, 9 rows) and F01 (resistor, 4 source rows including repeated 10 Hz) are read-only mock datasets, not files imported from an instrument.
2. Select a dataset and inspect the canonical source-row table. Select a row by ID, switch tab, return; the view selection remains (dataset switch clears it). No masks/editing or numerical calculations.
3. Plot preview / Graph shows a pre-rendered F05 Nyquist and Bode illustration. The F01 graph clearly has no static preview. No interactive graph implementation; the approved Library graph component will replace this placeholder.
4. Analysis and Results state that methods/results are not connected. Import, Analyze and Export are disabled; no fake output. No storage, upload, external fonts or network services.

## Architecture decision candidate
- Python stdlib HTTP transport bound to 127.0.0.1, ephemeral port, explicit resource allowlist and mock API response, same-origin native browser ES modules. `server.py` reads the exact Phase 0 JSON (Git blob verified each read). It exposes two unchanged canonical row arrays and synthetic source identity. Not a production server or finalized API: no auth/multiuser, write endpoint, file access or persistence; local-only mock.
- `web/state.mjs` stores view-only state (dataset ID, row ID, tab); `web/app.mjs` renders a simple read-only shell. `web/preview.svg` is a static developer-generated fixture illustration; no runtime numerical/graph engine. Optional `make_static_preview.py` uses Matplotlib only to recreate the asset, not a runtime dependency. No adoption of vendor/Library source.
- Recommend continue local web + desktop launch path after real browser and native Windows review, then choose shared Library renderer/transport and persistence in accepted 01A architecture decision. Do not treat this throwaway UI state or API as the canonical workbook, graph renderer or data store. No React/SciPy/SQLite/desktop packaging decision locked in. Consider native Windows WebView/packaging only after real tests and owner/dependency approvals. Phone layout is responsive CSS only, not a tested mobile app.
- EIS-01B generic CSV/TXT and BioLogic `.mpt` first, `.mpr` later with paired private fixtures remains separately gated, along with all production implementations. Preserve `library.lock.json`, existing main, and upstream rights/qualification gates.

## Verification
See [VALIDATION.md](VALIDATION.md). Transport and pure state pass locally. Actual native browser and Windows are still OPEN; not accepted as a completed 01A implementation.
