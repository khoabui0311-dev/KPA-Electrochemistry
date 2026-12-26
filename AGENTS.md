# Agent instructions

This repository is the KPA electrochemistry app (EIS and membrane conductivity first). Your job is to **write working code**.

## How to work

1. Open `PLAN.md`. Take the first `todo` task whose "Needs" are `done`, or the task the owner names.
2. Make a branch, write the code, and add a few unit tests for the code you wrote.
3. Run only those tests (`node --test "app/tests/*.test.mjs"`). Fix failures. After changing the screens also run `node app/e2e/acceptance.mjs` (needs Playwright).
4. Set the task to `done` in `PLAN.md`, open a pull request, then take the next task.

Keep pull request descriptions to a few lines: what was built and how to try it.

## Do not

- Do not write review reports, audit documents, evidence tables or long status comments.
- Do not re-run or re-verify other people's work, and do not run the whole Library test suite.
- Do not stop to ask for "gates" or approvals between tasks. Stop only if a task is unclear or blocked, and say why in one or two sentences.
- Do not edit files in `app/lib/`. They are copies of Library tools. If one needs a fix, tell the owner.
- Do not commit private lab data. Use synthetic test files only.
- Do not modify VitriFit or PolyLab from this repository. DMA and other non-electrochemistry work belong elsewhere.

## Science tools

Use the Library toolbox (https://github.com/khoabui0311-dev/Library, `toolbox/`): INSTRUMENT-IO-01, EIS-01, MEMBRANE-01, GI-GEOMETRY-01, GI-PICK-01. Each file's header documents its API and limits. Thuan PHAM's code is used here with his permission; keep file headers unchanged.

## Scientific rules (keep them simple)

- Never change raw data; keep the sign of Im(Z); show −Im(Z) only on Nyquist plots.
- Show warnings from the tools to the user; do not hide them or guess silently.
- Always show which method produced a resistance or fit.
