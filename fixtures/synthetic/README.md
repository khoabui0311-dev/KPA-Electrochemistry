# Synthetic test data

Made-up data for automated tests. No real lab measurements go in this repository.

- `eis_known_answers.json` — 16 cases with exact expected values: impedance of R, C and Rs+(R||C), fits (T01–T04), conductivity (D01–D05).
- `import/` — 10 small input files (A–J) for the importer: decimal comma, rad/s, `.mpt`, BOM, UTF-16, bad header, missing frequency, invalid rows. `manifest.json` lists the expected rows and values for each file.

Files in `import/` are stored byte-for-byte (see `.gitattributes`); do not re-save them in an editor.
