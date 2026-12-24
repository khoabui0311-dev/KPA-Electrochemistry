# Files in and out (1.2)

## Formats

| Format | In | Out | Notes |
|---|---|---|---|
| EC-Lab text `.mpt` | yes | – | needs the columns of the technique |
| CSV, TXT, TSV, DAT, pasted cells | yes | CSV | comma, semicolon, tab or spaces; point or comma decimals; UTF-8, UTF-16, Windows-1252 |
| Gamry `.DTA`, CH Instruments text, Arbin CSV | yes | – | tested with made-up files in their layout, not with real ones |
| Autolab Nova text | yes | – | two potential columns: you choose |
| Neware CSV | partly | – | a clock time (`00:00:10`) is not read as seconds: export the time as a number |
| Excel `.xlsx`, `.xlsm` | yes | `.xlsx` | macros and formulas are never run |
| EC-Lab binary `.mpr` | **off** | – | see below; export as text instead |
| `.xls`, `.xlsb`, `.ods`, workbook with a password | no | – | refused by name; save as `.xlsx` |
| Project `.kpa.json` | yes | yes | version 3 as before; version 4 when it holds a workbook, which rc.8 refuses as "newer" |

Excel works for every technique: EIS, CV, charge–discharge, polarization/LSV, OCV, current or potential against time, piezo, load/displacement.

## How a workbook is read

- You choose the sheets. Each sheet then gets the same column, unit, sign and cycle questions as a text file. Several sheets or files go one after the other; one broken file does not stop the rest, and **Details…** lists what happened to each.
- The line number is the Excel row number. An unusable row stays in the table with its reason and never becomes 0.
- **Formulas** are not calculated. If a used column holds formulas, also ones that return text, you must confirm that the values saved by Excel may be used. The question names the column and the rows. It is asked again for every sheet and every file, also when you reuse a mapping for a batch. A formula without a saved value, or with an error, is not usable.
- **Several curves in one sheet** are separated by value: `10`, a formula that gave `10` and `10` stored as text are one curve. Any text can be a label, `-` too. Rows with an empty cell or without a usable value there belong to no dataset and are named.
- **Percent and "thousands" formats** show another number than the cell holds. The stored number is used, after you confirm it.
- Dates, clock times, TRUE/FALSE and errors such as `#N/A` are not numbers. Numbers stored as text are read, with a remark. Merged cells: only the first has a value. Hidden sheets and rows are named.
- The project keeps the original workbook once, with its SHA-256, and the sheet name of every dataset.
- Limits: 50 MB per file, 200 MB per unpacked part, 400 MB unpacked, 4 million filled cells. Damaged or contradicting files are refused.

## Export data…

One workbook, CSV files, or CSV for French Excel; the shown technique or the whole project; data, results or both. Data are the values as used, not rounded, with the row of the original file and the state of each row. Cells of rows that are not used are kept as text. *Provenance* lists source file, SHA-256, sheet, columns with their letter or number, units, signs, confirmed choices with their rows, and for each result the tool and its Library commit. In CSV files an apostrophe stands in front of text that a spreadsheet could run as a formula (`=`, `+`, `-`, `@` at the start, or after a comma, semicolon, tab or line break inside the text); numbers stay numbers. Workbooks need no apostrophe: there text is stored as text. An export can be imported again; to keep settings and results, use **Save**.

## `.mpr`: what the owner has to do

Import stays off: `QUALIFIED` in `app/src/mpr.mjs` is empty, and no real pair has been compared.

1. In EC-Lab export each `.mpr` with "Export as text" and at least 6 digits. For each file version and kind (impedance or other): three different measurements, and for impedance one with several cycles.
2. Start the app, open `/mpr_check.html`, choose all files, tick "real measurements", press **Compare**. The table says what is missing. A difference is named by column; send the report, it holds no values and no file names.
3. **Save records** and keep them private: they hold checksums of your files.
4. A second person repeats steps 2–3 on another computer.
5. A developer runs `node tools/mpr_qualify.mjs --owner NAME --checked-by NAME records.json`. It prints an entry only when nothing is missing. Put that entry into `QUALIFIED` in a reviewed pull request. Only columns that agreed are imported. A new version of the Library reader makes the entry invalid.

The app cannot tell whether a pair is real. The tick and the second person are the proof, so step 4 must not be skipped.

## Owner test for Excel

Use private files and do not commit them.

1. Import one workbook saved by **your own Excel** per technique. Compare row count, first and last value, unit and sign with Excel.
2. Import the same measurement as `.mpt` and as `.xlsx`; the results must be equal.
3. Export the project, open it in Excel, and check numbers and *Provenance*.
4. Save, close, open again: the results must be unchanged.

## Not tested, not done

- No workbook saved by Microsoft Excel itself has been tested; the test files come from openpyxl, LibreOffice and hand-written XML.
- No real `.mpr`, `.mpt`, Gamry, CHI, Arbin, Neware or Nova file was available.
- Clock times are not converted to seconds.

## For the integrator

New code is in `app/src/io/`. Not integrated yet; checked by a trial merge with #32 at `604caf1` (holds #33) and #35 at `1eefedd`:

| File | Conflict with | Keep |
|---|---|---|
| `app/src/project_file.mjs` | #32 | their `libraryPins: LIBRARY_PINS`, and here `VERSION = 4` with `version: … isWorkbook … ? VERSION : 3` |
| `app/src/suite/output.mjs` | #32, #35 | all their rows (`twoCommits`, `libraryFile`, `asShown`, `mapRows`); the third parameter `cell = text`; the last line `cell(c ?? null)`; `text` with `csvGuard`. Field maps then go through the same guard |
| `app/src/suite/persist.mjs` | #32, #35 | both sets of imports; here `readStored` replaces `readColumns(textOf(…))` |
| `app/src/suite/studio.mjs` | #35 | their map view and buttons; here `importFiles` with `sheet`, `start` and the report, and the button `#result-xlsx` |
| `.github/workflows/app.yml` | #35 | both steps, `simulation.mjs` and `io.mjs`, in both jobs |

Changed here without a conflict: `app/main.mjs`, `app/style.css` (one rule), `README.md` (one line).

Library pins, one per tool:

| Tool | Commit | Where |
|---|---|---|
| all ten tools of rc.8 | `499e6c1` | `LIBRARY_COMMIT`, everywhere |
| `kpa_piezo_eis.mjs` | `7fd9610` | #32: `LIBRARY_PINS` |
| `kpa_pzsim_analysis.mjs` | `6b7188a` | #35: `SIM_LIBRARY_COMMIT` |

#32 and #35 name their pins differently (`wf.library.commit` and `wf.library`): choose one form for `libraryOf` in `workflow.mjs`, and keep both entries under `pins` in `library.lock.json`. *Provenance* takes the commit from each stored result (`inputs.library`), so it is right for all of them without a change. Its first lines name `LIBRARY_COMMIT` only.

Left for you: `app/src/version.mjs` (still 1.1.0-rc.8), `PLAN.md` and `FEATURES.md`. `app/lib/` and the calculations are unchanged.

A project saved by the first draft (`40d8e45`) opens. Where values of formulas were never confirmed for that sheet, a note asks to check the mapping, and *Provenance* says NOT CONFIRMED. Technique results made from them are out of date; EIS results keep their state.

The drafts could also read wrong rows for one of several curves of a sheet: `91a09b7` added the rows labelled `-` to every other curve, and `40d8e45` made two curves of the number 10 and the text `10`. Where a sheet has such cells, a project opens like this:

- Each dataset holds only the rows with its label. A note says so once, and the dataset is stored with `byLabel`.
- Technique results made from these datasets by a draft are shown as saved and marked out of date, because the project does not say which rows they used. Some may be right. Nothing is calculated while opening; a note names them until they are calculated again.
- CSV files, workbooks without such cells, and version 3 projects are read and stored as before.

Known limits:

- Rows labelled `-` that were left out by hand in a project of `91a09b7` stay in the list of left-out lines. A result for another curve then says "rows left out by you" although none of its own rows is; *Provenance* counts them correctly as 0.
- The label `NaN` is a curve in a CSV file, but "no usable value" in a workbook.
