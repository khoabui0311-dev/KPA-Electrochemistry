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
- **Formulas** are not calculated. If a used column holds formulas, you must confirm that the number saved by Excel may be used. A formula without a saved number is not usable.
- **Percent and "thousands" formats** show another number than the cell holds. The stored number is used, after you confirm it.
- Dates, clock times, TRUE/FALSE and errors such as `#N/A` are not numbers. Numbers stored as text are read, with a remark. Merged cells: only the first has a value. Hidden sheets and rows are named.
- The project keeps the original workbook once, with its SHA-256, and the sheet name of every dataset.
- Limits: 50 MB per file, 200 MB per unpacked part, 400 MB unpacked, 4 million filled cells. Damaged or contradicting files are refused.

## Export data…

One workbook, CSV files, or CSV for French Excel; the shown technique or the whole project; data, results or both. Data are the values as used, not rounded, with the row of the original file and the state of each row. Cells of rows that are not used are kept as text. *Provenance* lists source file, SHA-256, sheet, columns, units, signs and confirmed choices. Text starting with `=`, `+`, `-` or `@` cannot run as a formula in CSV. An export can be imported again; to keep settings and results, use **Save**.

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

New code is in `app/src/io/`. It is connected in one commit ("Connect …"): `app/main.mjs`, `app/src/suite/studio.mjs`, `app/style.css` (one rule), `README.md` (one line). If another branch changed these files, take its version and add: `expandItems` before the import dialogs, `sheet` passed to `decodeBytes`, `dataExportDialog` behind the button, `.xlsx,.xlsm,.dta` in the file chooser.

Left for you: `app/src/version.mjs` (still 1.1.0-rc.8), `PLAN.md` and `FEATURES.md`. `app/lib/` and the calculations are unchanged.
