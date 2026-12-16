# EIS-00A — Import workflow and canonical intake contract v0.1
**Status: planning candidate for review.** Owner direction recorded 2026-12-15: combine SciPlotStudio (Phong) general import/UX with Thuan's instrument-specific reference via the existing KPA Library contract; **BioLogic EC-Lab (.mpt/.mpr) is the priority instrument family**. Generic CSV/TXT/TSV/clipboard remains the universal fallback. Reference availability is not production-use permission. No runtime tests, source-code transfer or implementation performed in this packet. See [task #2](https://github.com/khoabui0311-dev/KPA-Electrochemistry/issues/2).

## 1. User journey and product decisions
Quick Analysis does not force project creation. First vertical slice: choose or paste data -> inspect preview -> confirm mapping/units/sign/spectrum grouping -> see validated workbook and linked Nyquist/Bode views -> choose explicit analysis range -> run permitted analysis -> inspect and export a frozen result. Import must remain useful without a fitted model. The same dataset may later be attached to a Research Project without duplicating raw files or values.
Priority order:
1. Generic delim/locale/encoding + clipboard, manual column mapping; optional Excel if the shared importer is approved.
2. BioLogic .mpt ASCII adapter with header and metadata extraction.
3. BioLogic .mpr binary adapter **only after independently qualified paired .mpr/.mpt parity** for supported EC-Lab layouts. Unsupported layouts give an actionable error and explicit instruction to export .mpt, not automatic partial data or a guessed decode. A standalone .mpr code path cannot be marked READY on a synthetic test alone.
4. Gamry .DTA, CH Instruments, Autolab/NOVA and other formats are later extensions, not promised support.
Two-click happy path when metadata is unambiguous: open file -> review quick preview and Import. Advanced mapping stays collapsed but mandatory risk alerts never hidden. Multi-file selection allowed once the same row lineage and per-file failed/imported statuses can be preserved; no silent merge or averaging. For multi-spectra files, grouping by documented explicit cycle/loop metadata is preferred; frequency reset is suggestion only, preview boundaries and allow manual override.

## 2. Source/component reuse map (read-only exact identities)
Current research baseline Library commit 35ff213f7d7b2909668317ab40aca596c0c3831c, tree 301f9bd042e767bcd48f6a574c7cf86939998c03. App lock remains 410f68e791bea28d96216ee78a6b49b190507093 (different, older). The current baseline is not an approved upgrade.
| Layer | IDs and exact source | Intended reuse/adaptation after gates | Known limitations / action |
|---|---|---|---|
| Generic parsing and import UX | SP01–03; sources/phong-sciplot/original/sciplot/docs/app.js blob 0ad96d9d5a5f4f9bca1f38aad4d2f505868471f6, upstream cde89d0d2f2ee3c50e449568f6ef6c90f54ad1ba (MIT); source ranges 121–250, 796–838 | detectDec, numFrom, textToAoa, splitLine, decodeText, horizontal orientation, importDialog/pasteDialog proposals | Preserve blank/invalid records; no locale fallback for 1,234; proper quoted multiline CSV parser; explicit encoding override; suggestions only |
| Worksheet roles and pairs | SP04–08; same app.js, 251–275, 344–358 and workbook navigation ranges in MANIFEST | explicit column/row IDs rather than nearest-position autoXY; Long Name/Units/Comments UX | no implicit positional scientific mapping; user confirms each spectrum role; no silent column drops |
| Instrument text/metadata | TH-REF-V3 IMP-03, IMP-06; sources/thuan-electrochemistry/modules/Instr.mjs blob b04106fd5d0d3d67ece0d65427c53ae3e53bf920 | study parse/text table, header and unit handling, format detection, timestamp; compare .mpt adapter expectations | splitLine/tableFrom can skip rows, generic builder primarily t/E/I/cycle not EIS; no default unit, no silent short-table filtering; timestamps require explicit date/timezone |
| BioLogic binary | TH-REF-V3 IMP-04; sources/thuan-electrochemistry/modules/Mpr.mjs blob 00976a5e4dcddf2fc26b1aed0946d9820ba0b180 | study module boundaries, numeric column types, flags, known IDs incl freq/Hz, ReZ, -ImZ | current parser tries layouts/unknown width and accepts first successful data module; no unchecked guessing, wrong record count or lost module; unsupported errors plus .mpt alternative; qualify against paired files |
| Excel reference | TH-REF-V3 IMP-05; sources/thuan-electrochemistry/modules/XLSXIO.mjs blob 86035be0f2bd7bd28042e56f2883f280f71d13ed | understanding multisheet UX | do not build second XLSX stack; prioritize existing WB-IMPORT-01, bound archive and reject formula/cache ambiguity |
| EIS role detection/grouping | TH-REF-V3 EIS-01 (Memb.mjs blob dabf77b25eeeaf56beebe9dbd136b45fddba908d; roleOf, fromTable, lines 708–808 approx) | role suggestions: freq, ReZ, ImZ, temperature, time, cycle, spectrum grouping | no median-imaginary sign flip, no dropped rows, no assumed frequency units, no lost short spectra; explicit sign, canonical Hz and original acquisition order |
| Canonical intake | WB-IMPORT-01 components/workbook/table_import.py blob d2d7f252cb30a3e2eb418625d9bb266e50497141; WB-SNAPSHOT-01 and WB-GRAPH-01; KPA-NUMERIC-01 core.py parse_number/read_table | use validated shared intake, stable row/column IDs, source hash and explicit mapping | current WB importer explicit settings; 16 MiB, 1M cell, XLSX 64 MiB uncompressed limits observed in code, not qualified performance. Needs accepted transfer, EIS metadata/role/mask adapter (coordinate upstream gaps with Library PM) |
Thuan modules extracted from reference source commit cf4f78d5db93fa5c128222713a4033f3408e0b4f. Owner-authorized public reference archive, **no blanket production-use license**; no copying restricted collaborator code or external method implementation. Phong MIT preserve attribution and license, review actual dependency licenses and boundaries. All adapted WB candidates are TESTED not READY; no transfer until applicable LIB-Q01/T01 and LIB-S02 scope decisions or explicit scoped PM handover. This plan does not authorize implementation of those LIB tasks. Use exact resolver verification in approved environment; compare content, provenance plus dependency closure, execute tests separately. No app-local fork of Library importer. A backend adapter is only for instrument-specific metadata/roles, not separate numeric parser for each UI. No source cloning or third-party binary parsing dependency is approved here.

## 3. Import screen specification
Desktop/local web initial workflow; responsive preview, keyboard navigation, accessible labels. Four sections in a compact dialog:
- Source: filename(s), format detected or chosen, worksheet or data module, encoding and delimiter; show exact confidence/ambiguity, no success for partial read.
- Header/preview: physical/logical record identity, selected data region, original column labels and units/comments, first rows plus ability to inspect all rows and issues. Default raw preview distinguishes original token and canonical quantity; blank/invalid rows retained in inspection.
- Role mapping: Freq, Re(Z), Im(Z) or explicitly -Im(Z), optional time, temperature, cycle/loop/spectrum, phase/magnitude as optional cross-check. Pick each source column by stable ID, not positional nearest X. Show explicit units and conversion factors (Hz, kHz, rad/s; ohm/mohm/kohm; temperature K/degC; phase deg/rad). Phase/magnitude-only import and normalized impedance are future contracts; don't pretend ohm*cm2 is ohm. Geometry not mandatory for import; block geometry-dependent analysis if not specified.
- Spectrum grouping and disposition: raw records, non-data header/comment records, valid/invalid/missing rows, repeated frequency, cycle IDs, candidate split points, optional sample/condition label. Report counts and issues by file/module/spectrum. User confirms grouping and mapping before canonical revision commits. Invalid rows are not erased; they are excluded from analysis with reason or import blocked when no unambiguous interpretation. No hidden defaults on unit/sign/geometry or duplicate grouping. Preview/cancel no durable changes; confirm is one transaction; source data immutable. Re-import creates new immutable revision and marks dependent analyses stale, not overwriting source.

## 4. Data contract (conceptual fields; reuse Library snapshot/receipt instead of creating parallel generic schema)
| Entity | Mandatory / meaning |
|---|---|
| Source | stable source_id, file bytes archived locally, SHA-256, filename, observed format, parser identity/version, source units and original headers, importer config (encoding/delimiter/header/mapping, optional sheet/module) |
| Row provenance | source_id, original logical-record or sheet/module identity and in-module record ordinal; raw cell tokens or binary decoded raw typed values + offset provenance as supported, stable row_id; parsed cells; status and reason codes. Preserve recorded order (not sort by frequency). Every source record accounted for; "data rows" and header/metadata/sheet ranges distinguished. |
| Canonical spectrum | stable dataset/spectrum ID, dataset revision/hash, ordered row IDs and arrays f_Hz, z_real_ohm, z_imag_ohm; mask and reason per invalid or excluded row; optional time_s, temperature_C, acquisition time with source timezone status, cycle and sample/condition metadata. Use Library snapshot plus explicit provenance/metadata bridge; no independent registry. |
| Import receipt | source hash and parser version, column role choices and conversion rules, sign declaration and original unit, selected data region, grouping choices, all record counts, errors/warnings, canonical revision/hash. Grouping and mapping changes create new receipt/revision. |
| View | Nyquist x=Z_real, y=-Z_imag (display only), Bode magnitude hypot(Re,Im), phase atan2(Im,Re) degrees; frequency on log axes only if f>0. Graph and workbook use stable row_ID. No derived value can replace raw. |
| Analysis eligibility | positive finite f, finite complex pair; explicit selection receipt. Frequency missing can allow labeled Nyquist-only inspection with NO frequency-dependent fit/Bode. Duplicate f allowed, not merged; nonmonotone acquisition preserved. For fewer than required points, show why method cannot run; do not silently delete spectrum. |
No auto-rescale impedance from measured/sample metadata unless explicitly selected scientific transform. Preserve instrument-recorded phase/magnitude separately from derived values; discrepancies flagged against declared tolerance, not used to overwrite complex values. Ambiguous source unit or sign blocks canonical confirmation pending selection; invalid per-row value becomes quarantine with reason. Ensure user chooses impedance channel if multiple Z channels present; no silent use of first matching header. Unknown metadata stays unknown. No cloud transmission by default.

## 5. Synthetic fixtures and independent known-answer matrix
These are specs for future independent tests, not executed candidate tests and not real instrument data. For IEEE finite values use explicit scale-aware tolerances predeclared in tests; exact row counts/IDs, role choices, sign, original tokens and masks should agree. No code generated/ported now.

### Fixture A — generic text, French decimal
Synthetic semicolon-delimited UTF-8 data (explicit decimal comma, optional note column):
```text
Frequency (kHz);Re(Z) (ohm);-Im(Z) (ohm);Cycle;Comment
1,0;5,0;2,0;1;first
0,1;55,0;50,0;1;second
0,1;55,5;49,5;1;repeat
0,0;10,0;1,0;1;invalid f
0,01;100,0;;1;missing imaginary
1,0;3,0;-6,283185307;2;inductive
```
Expected: data row count 6, 4 analyzable, invalid f (row 4) and missing imaginary (row 5) quarantined; no dropped record; two explicit cycles/spectra; first three valid canonical triples (1000,5,-2), (100,55,-50), (100,55.5,-49.5); duplicate 100 Hz retained; last row (1000,3,+6.283185307), Nyquist ordinate negative. Spectrum 2 remains one point and excluded from insufficient-point methods, not erased. Headers count separately. Frequency conversion 1 kHz=1000 Hz. Exact original tokens remain inspectable.

### Fixture B — same physics in alternative units
```text
angular_frequency_rad_s,Zreal_kohm,Zimag_ohm
6283.185307179586,0.005,-2
628.3185307179587,0.055,-50
```
Manually map angular frequency rad/s explicitly to Hz, impedance kOhm to Ohm and signed Im. Expected f approximately [1000,100], Z=[5-j2,55-j50] ohm; equivalent first two valid rows from A. Pure-inductive fixture with physical Im=+6.283185307 must have Nyquist y=-6.283185307, without any median sign flip.

### Fixture C — BioLogic .mpt (illustrative synthetic header, tab-separated)
```text
EC-Lab ASCII FILE
Nb header lines : 4
Synthetic PEIS
freq/Hz	Re(Z)/Ohm	-Im(Z)/Ohm	z cycle
1000	5	2	1
100	55	50	1
1000	3	-6	2
```
Expected 4 header lines (column labels on header line 4), three data records, two cycles. Signed canonical Im [-2,-50,+6], f [1000,100,1000], acquisition order unchanged. This fixture approximates a header layout and only tests controlled text parsing; qualification **also requires representative real .mpt files** with different EC-Lab versions/headers and permission to use them privately.

| Test ID | Input / variation | Pass criteria |
|---|---|---|
| I01 | delimiters comma, semicolon, tab, whitespace; UTF-8 BOM, UTF-16, approved legacy encoding; quoted delimiter/newline | strict decoding or user override; correct logical vs physical IDs, no mangled Unicode; locale conflict prompt |
| I02 | ambiguous 1,234, decimal dot/comma, exponent, Unicode minus, blank row, invalid token, extra/missing fields | do not guess numeric token; preserve raw and record disposition; no hidden row/column deletion or coerced zero |
| I03 | duplicate headers, reordered columns, multiple spectra side-by-side; copy/paste | role mapping by explicit IDs, no positional fallback; preview and import results identical |
| I04 | fixtures A/B, signed vs negated Im; contradictory header/unit, missing frequency, normalized impedance | same physically converted values; no sign flip; ambiguity blocks fit, Nyquist-only mode labeled; reject normalized impedance as plain ohm |
| I05 | duplicate frequencies, ascending/descending/mixed order, explicit cycles, inferred resets | exact acquisition-order row IDs, grouping review, short spectra retained, no automatic averaging or sort |
| I06 | .mpt variations (valid and incorrect header lines), missing metadata, unknown text columns, timestamps | correct header/data boundaries, every record accounted for; unknown metadata not fabricated; explicit errors and date/timezone status |
| I07 | paired private .mpr + EC-Lab .mpt exports, one/multiple data modules and selected supported layout versions | matching module/spectrum/order/point counts, known flags/units, declared precision-aware value tolerances (derived from binary storage and text export precision, pre-registered); no unchecked unknown IDs |
| I08 | truncated/corrupted .mpr, unrecognized header, unsupported column type or module count; inconsistent declared record length | fail closed, no silent partial module success or guessed values; explicit .mpt export fallback; file size/record bounds validated before allocation |
| I09 | accepted XLSX workbook incl multiple sheets, formula/error/date/bool, large or malicious archive | explicit sheet/bounds, no formula evaluation/cached ambiguity, archive limits, deterministic row IDs, supported cells only |
| I10 | native browser import preview confirm/cancel, reopen local project, change mapping, import multiple files | one transaction and no duplicate raw files; source hash/IDs unchanged; previous result becomes stale on data revision; preview/cancel never mutates committed dataset |
| I11 | plotting and selection after import | Nyquist sign, Bode f/phase, stable source row mapping with duplicate f, no scientific mutation from style/zoom; exact input revision in result |

## 6. Work-packet split and dispatch
All implementation packets pending owner-approved predecessors, scoped component transfer and applicable rights; no executable code authorization. EIS-01B.* are subpackets of one existing roadmap item, not independent parallel parsers.
| ID | Deliverable / write boundary to specify before claim | Dependencies | Exit evidence |
|---|---|---|---|
| EIS-01B.1 | generic text/clipboard contract adapter and canonical validation on approved WB path | 00A/C, 01A, accepted WB subset | I01–I04, including locale/missing/sign |
| EIS-01B.2 | preview/manual mapping/spectrum grouping UX over same adapter; spreadsheet path conditional | .1 | I03–I05, I09 if supported, exact native browser I10 |
| EIS-01B.3 | .mpt adapter and metadata mapping via same intake receipt | .1/.2; fixture plan & accepted instrument contract/rights | synthetic C, I06 and actual authorized representative fixture results |
| EIS-01B.4 | .mpr adapter qualification; no code imported absent production rights | .3, reviewed format/layout contract, paired owner-authorized fixtures | I07/I08 independent parity, unsupported cases fail visibly |
| EIS-01B.5 | full linked workbook/row lineage and ingestion regression | .1–.4 if .mpr included; accepted graph/workbook contract | I10–I11, exact checkout tests and supported-format manifest |
No new framework dependency or implementation branch until approval. .mpr may be held independently for lack of paired fixtures without blocking generic/.mpt restricted pilot, but must be visibly unsupported until accepted. The owner selected BioLogic as primary, not confirmed one concrete version or allowed disclosure of lab files. Next: collect sample format information privately (EC-Lab version, PEIS/GEIS, relevant channels/multi-spectra), produce full 00B adoption and 00C scientific-method specs and independent review. This is a practical starting spec; actual scientific method, architecture spike, component qualification and release are separate.
