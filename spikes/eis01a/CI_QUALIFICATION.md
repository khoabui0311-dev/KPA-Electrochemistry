# EIS-01A — CI-only qualification candidate

2026-12-16. Owner authorized continuation to test-only GitHub Actions scope (issue [#5](https://github.com/khoabui0311-dev/KPA-Electrochemistry/issues/5)). Parent is the frozen synthetic spike `49f8ba0c6c5c9429edc305f8e95b92dc9fd7db81` / tree `3315e05e1a6ee241b3d164d7d6a5e565863fc850` (draft PR #6). Phase 0 review and transfer gates remain open. No application source changes, no tests removed/weakened, no runtime dependency, no private input, no deployment or release.

## CI design

`.github/workflows/eis-01a-ci.yml` triggers only on pushes to `qual/eis-01a-ci`; no scheduled jobs, write token, secrets or production workflow. Uses official checkout v4.2.2, setup-python v5.6.0 and setup-node v4.4.0, pinned to resolved commit SHAs. Matrix Ubuntu 24.04 and Windows Server 2022 hosted runners, Python 3.12 and Node 24 (record resolved patches), Playwright 1.62.0 test-only plus Chromium installation. Exact checkout SHA and tree logged, pinned mock fixture hashed, and frozen implementation and existing tests compared to original spike. Core runner autocrlf disabled before checkout to preserve source bytes. No dependency is added to app runtime.

Each runner must execute the 8 existing real HTTP tests, 5 existing Node view-state tests, native process launch, and the unchanged actual browser smoke using local HTTP. The new `tests/ci_launch_smoke.py` starts the existing server as a process; on Windows invokes the existing `launch.cmd` and verifies `py -3.12`, local startup URL/health, pinned source identity, 9/4 rows and acquisition-order duplicates. It cleans up only its owned process tree; forced Windows process-tree cleanup checks that the loopback server stopped, not graceful shutdown on Windows. The browser test separately verifies native browser navigation/DOM and 390px mobile-layout check; no desktop default-browser-window visibility or interactive Windows 10 installer/packaging verification inferred from hosted headless runners.

## Local preflight and acceptance

Commands from repo root:

```sh
python -m unittest discover -s spikes/eis01a/tests -p test_transport.py -v
node --test spikes/eis01a/tests/state.test.mjs
python spikes/eis01a/tests/ci_launch_smoke.py
```

Local Linux Python 3.12.16/Node 24.24.0: 8/8 HTTP, 5/5 JS and new native launcher smoke pass. YAML parse and branch/permissions/matrix/pin structural checks pass; this is not GitHub runner execution. Previous Chromium executable absent; no claim of local browser or Windows completion. GitHub run must be checked by exact run head SHA, job conclusions and logs. A missing run, failure, cancellation or partial completion is not acceptance. Preserve candidate evidence; if CI setup or browser smoke fails, distinguish capability failure from product defect and use a separately authorized correction packet. Independent reviewer must assess candidate and actual results before gate acceptance. No 01B, merge or release authorization from this workflow.
