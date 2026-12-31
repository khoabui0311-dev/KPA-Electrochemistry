# Synthetic test data

Made-up data for automated tests. No real lab measurements go in this repository.

- `eis_known_answers.json` — 16 cases with exact expected values: impedance of R, C and Rs+(R||C), fits (T01–T04), conductivity (D01–D05).
- `import/` — 10 small input files (A–J) for the importer: decimal comma, rad/s, `.mpt`, BOM, UTF-16, bad header, missing frequency, invalid rows. `manifest.json` lists the expected rows and values for each file.
- `xlsx/` — workbooks written by openpyxl and LibreOffice (`tools/make_xlsx_fixtures.py`): one sheet per technique, and formulas with, without and with wrong saved numbers.
- `project/` — projects saved by earlier versions (`saved_by_m1`, `saved_by_rc1` from commit 4c91590). The second one holds the wrong values found in the EIS review on purpose: 500 Ω for a 10 Ω membrane arc, 5 Ω for a cut-off 105 Ω arc.
  `saved_by_rc2` (written by the code of commit 0e068cb) holds a series with 500 Ω for the 41 Ω membrane arc at 50 °C, saved without a warning (review of #30).
  `saved_by_rc3` (written by the code of commit 3fda695) holds the same mistake with the electrode as a Randles block: 500 Ω instead of 41 Ω at 50 °C, no warning.
  `runaway_cpe_rc3` (same commit) holds one correct fit whose electrode CPE ran away: its Q is stored as `null`.

  `saved_by_rc4` (commit 2685111) holds results of the technique review on purpose: ESR 1.4 Ω and one capacity for a 2 Ω cell with unknown switch times, and electrolyzer voltages at −20 °C.
  `saved_by_2.0.1` holds one spectrum, one CV and piezoionic recordings and results, for the versions without that part.
  `draft_40d8e45` and `draft_91a09b7` (drafts of #34, named by their commit) hold a workbook with curves labelled `-`, 10 and `10` (text). The second one holds wrong results on purpose: 1.808 V instead of 1.710 V, because the rows labelled `-` were added to sample A.

Files in `import/` are stored byte-for-byte (see `.gitattributes`); do not re-save them in an editor.
