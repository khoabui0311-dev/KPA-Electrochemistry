# Synthetic test data

Made-up data for automated tests. No real lab measurements go in this repository.

- `eis_known_answers.json` — 16 cases with exact expected values: impedance of R, C and Rs+(R||C), fits (T01–T04), conductivity (D01–D05).
- `import/` — 10 small input files (A–J) for the importer: decimal comma, rad/s, `.mpt`, BOM, UTF-16, bad header, missing frequency, invalid rows. `manifest.json` lists the expected rows and values for each file.
- `project/` — projects saved by earlier versions (`saved_by_m1`, `saved_by_rc1` from commit 4c91590). The second one holds the wrong values found in the EIS review on purpose: 500 Ω for a 10 Ω membrane arc, 5 Ω for a cut-off 105 Ω arc.

Files in `import/` are stored byte-for-byte (see `.gitattributes`); do not re-save them in an editor.
