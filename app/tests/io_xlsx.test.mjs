import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openWorkbook } from '../src/io/xlsx.mjs';
import { expandItems, openSource } from '../src/io/sources.mjs';
import { decodeBytes, suggest, review } from '../src/importer.mjs';
import { suggestLayout, suggestMapping, readColumns, statedMeta } from '../src/suite/columns.mjs';
import { newProject, addImport, planRemap } from '../src/project.mjs';
import { addDatasets, dataOf } from '../src/suite/datasets.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { rawBook, rowsXml, zip, enc } from './io_util.mjs';

const file = n => new Uint8Array(readFileSync(new URL(`../../fixtures/synthetic/xlsx/${n}.xlsx`, import.meta.url)));
const map = async (bytes, sheet, kind) => { await openSource('b.xlsx', bytes); const text = decodeBytes('b.xlsx', bytes, sheet); return { text, m: suggestMapping(text, kind, suggestLayout(text, sheet)) }; };
const near = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} vs ${b}`);

test('a workbook of openpyxl: every kind of data with its columns, units, basis and row numbers', async () => {
  const b = file('techniques_openpyxl'), all = { sheet: {}, kind: {} };
  for (const [sheet, kind] of [['CV 50 mVs-1', 'cv'], ['GCD', 'gcd'], ['Polarization', 'iv'], ['OCV', 'ocv'], ['Piezo', 'piezo'], ['Creep', 'disp']]) { const { text, m } = await map(b, sheet, kind), r = readColumns(text, m); assert.deepEqual(r.problems, [], sheet); assert.ok(r.ready, sheet); assert.equal(r.n.bad, 0); all.sheet[sheet] = r; all.kind[sheet] = m; }
  const { sheet: s } = all;
  assert.equal(s['CV 50 mVs-1'].basis.I, 'A/cm²'); near(s['CV 50 mVs-1'].cols.I[1], 2.01e-3); assert.equal(s['CV 50 mVs-1'].line[0], 3, 'row 1 names, row 2 units');
  assert.equal(statedMeta('book.xlsx', decodeBytes('b', b, 'CV 50 mVs-1'), all.kind['CV 50 mVs-1']).from.rate, 'from the sheet name');
  near(s.GCD.cols.t[60], 60); near(s.GCD.cols.V[100], 1); near(s.GCD.cols.I[150], -5e-3); assert.equal(s.GCD.cols.cycle[0], 1);
  near(s.OCV.cols.soc[0], 0.1); near(s.Creep.cols.u[20], 1e-4 * (1 - Math.exp(-1))); assert.equal(s.Creep.basis.M, 'F'); assert.equal(s.Piezo.basis.M, 'P');
});
test('impedance from a sheet: title, remark column, two cycles, sign, and the unusable row with its Excel row number', async () => {
  const b = file('techniques_openpyxl'); await openSource('b.xlsx', b);
  const text = decodeBytes('b.xlsx', b, 'EIS 25C'), s = suggest(text, 'EIS 25C'), r = review(text, s);
  assert.equal(s.headerLine, 3); assert.equal(s.im.sign, 'neg'); assert.ok(r.ready); assert.equal(r.spectra.length, 2); assert.equal(r.nOk, 22);
  assert.deepEqual(r.rows.filter(x => x.status === 'quarantined').map(x => [x.line, x.reason]), [[26, 'invalid_numeric_token']]);
  assert.equal(r.rows[0].im, -0.01591549430918953, 'every stored digit'); assert.match(r.table.meta.format, /EIS 25C/);
});
test('two tables side by side: nothing is guessed; the shorter one ends without errors', async () => {
  const { text, m } = await map(file('techniques_openpyxl'), 'Stability', 'timeI');
  assert.equal(m.cols.t.col, null); assert.match(readColumns(text, m).problems[0].text, /Choose the time column/);
  m.cols.t = { col: 3, unit: 'h' }; const r = readColumns(text, m); assert.ok(r.ready); assert.deepEqual(r.n, { ok: 12, bad: 0, blank: 12 }); near(r.cols.t[1], 3600); near(r.cols.y[0], -0.01);
});
test('formulas are never calculated: the saved numbers need a tick, missing ones are refused by row', async () => {
  const { text, m } = await map(file('formulas_libreoffice'), 'calculated', 'iv'); m.cols.I = { col: 2, unit: 'A/cm²' };
  let r = readColumns(text, m); assert.equal(r.ready, false); assert.match(r.confirms[0].text, /8 cells .* are formulas.*does not calculate/);
  m.ack = r.confirms.map(c => c.id); r = readColumns(text, m); assert.ok(r.ready); assert.equal(r.cols.I[0], 0.01); assert.deepEqual(r.line.filter((_, i) => r.reason[i]), [5, 7]); assert.equal(r.reason[3], 'excel_error');
  const q = await map(file('formulas_not_calculated_openpyxl'), 'calculated', 'iv'); q.m.cols.I = { col: 2, unit: 'A/cm²' };
  r = readColumns(q.text, q.m); assert.equal(r.ready, false); assert.match(r.problems.at(-1).text, /No row/); assert.ok(r.reason.every(x => x === 'formula_without_number'));
});
test('TRUE, errors, dates and numbers typed as text are named; percent needs a tick', async () => {
  const { text, m } = await map(file('formulas_libreoffice'), 'calculated', 'iv'); assert.equal(m.cols.I.col, null, 'current and current density: the user chooses'); m.cols.I = { col: 1, unit: 'A' };
  assert.equal(readColumns(text, m).reason[5], 'invalid_numeric_token', '0,07 with a decimal point'); m.decimal = ',';
  const r = readColumns(text, m); assert.ok(r.ready); assert.deepEqual([3, 4].map(i => r.reason[i]), ['excel_error', 'true_false']); assert.equal(r.cols.I[5], 0.07); assert.equal(r.cols.I[0], 0.02); assert.match(r.warnings.join(), /1 number .* stored as text/);
  const o = await map(file('formulas_libreoffice'), 'calculated', 'ocv'); o.m.cols.V = { col: 0, unit: 'V' }; let q = readColumns(o.text, o.m); assert.match(q.confirms[0].text, /50 % is stored as 0\.5/);
  o.m.cols.soc.unit = 'fraction (0–1)'; q = readColumns(o.text, o.m); assert.equal(q.confirms.length, 2, 'the unit differs from the header'); o.m.ack = q.confirms.map(c => c.id); assert.equal(readColumns(o.text, o.m).cols.soc[0], 0.1);
  o.m.cols.soc = { col: 4, unit: '%' }; assert.ok(readColumns(o.text, o.m).reason.every(x => x === 'date_or_time'));
});
test('text numbers with both separators, 1,234 and quotes, tabs and line breaks in cells', async () => {
  const b = await rawBook({ A: rowsXml([['E (V)', 'I (A)', 'note'], ['0,5', '1.5', 'a &quot;b&quot;'], ['0,6', '1.6', 'x\ty\nz'], [0.7, 1.7, '&quot;']]) }), { text, m } = await map(b, 'A', 'iv');
  assert.equal(text.split('\n').length, 5, 'one line for each row'); assert.equal(m.decimal, null); assert.match(readColumns(text, m).problems[0].text, /decimal/);
  const c = await rawBook({ A: rowsXml([['E (V)', 'I (A)'], ['1,234', 1.5], ['0,6', 2]]) }), q = await map(c, 'A', 'iv'); assert.equal(q.m.decimal, ','); assert.equal(readColumns(q.text, q.m).cols.E[0], 1.234);
  const d = await rawBook({ A: rowsXml([['E (V)', 'I (A)'], ['1,234', 1.5]]) }); assert.equal((await map(d, 'A', 'iv')).m.decimal, null, '1,234 alone is not clear');
});
test('dates of both date systems, array formulas and prefixes of other writers', async () => {
  const styles = '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="[h]:mm:ss"/><numFmt numFmtId="171" formatCode="0.0,"/><numFmt numFmtId="172" formatCode="[Red]0.00&quot; days&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="172"/></cellXfs></styleSheet>';
  const xml = '<x:sheetData xmlns:x="u"><x:row r="2"><x:c r="A2" s="1"><x:v>61</x:v></x:c><x:c r="B2" s="2"><x:v>1.5</x:v></x:c><x:c r="C2" s="3"><x:v>1500</x:v></x:c><x:c r="D2" s="4"><x:v>1.5E-3</x:v></x:c><x:c r="E2"><x:f t="array" ref="E2:E3">A1:A2*2</x:f><x:v>4</x:v></x:c></x:row><x:row r="3"><x:c r="E3"><x:v>6</x:v></x:c></x:row></x:sheetData>';
  assert.equal((await openWorkbook(await rawBook({ A: xml }, { styles }))).sheets[0].text, '\n1900-03-01 00:00:00\t36:00:00\t~1500\t1.5E-3\t=4\n\t\t\t\t=6\n');
  assert.match((await openWorkbook(await rawBook({ A: xml }, { styles, pr: '<workbookPr date1904="1"/>' }))).sheets[0].text, /1904-03-02/);
});
test('damaged, hostile and oversize workbooks are refused with a reason', async () => {
  const ok = await rawBook({ A: rowsXml([['a', 'b'], [1, 2]]) }), bad = (b, re, lim) => assert.rejects(openWorkbook(b, lim), re);
  assert.equal((await openWorkbook(ok)).sheets[0].text, 'a\tb\n1\t2\n');
  await bad(ok.slice(0, ok.length - 30), /damaged/); await bad(ok.slice(200), /not an Excel workbook/); { const gap = ok.slice(); gap.fill(0, 60, 90); await bad(gap, /checksum|damaged/); }
  const flip = ok.slice(), at = new TextDecoder('latin1').decode(ok).indexOf('<v>1</v>'); flip[at + 3] = 57; await bad(flip, /checksum/);
  await bad(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), /\.xls file or a workbook with a password/); await bad(await zip({ 'content.xml': '<a/>' }), /\.ods/); await bad(await zip({ x: 'y' }), /not an Excel workbook/);
  await bad(await rawBook({ A: '<!DOCTYPE a [<!ENTITY b "c">]><sheetData/>' }), /document type/); await bad(await rawBook({ A: '<sheetData><row r="1"><c r="A1"><v>1' }), /damaged/); await bad(await rawBook({ A: rowsXml([['&b;']]) }), /entity/);
  await bad(await rawBook({ A: '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="A1"><v>2</v></c></row></sheetData>' }), /twice/); await bad(await rawBook({ A: '<sheetData><row r="1"><c r="A2"><v>1</v></c></row></sheetData>' }), /cell A2 in row 1/);
  await bad(await rawBook({ A: '<sheetData><row r="1048577"><c><v>1</v></c></row></sheetData>' }), /more than 1048576 rows/); await bad(await rawBook({ A: '<sheetData><row r="1"><c r="XFE1"><v>1</v></c></row></sheetData>' }), /more than 16384 columns/);
  await bad(ok, /larger than/, { part: 50 }); await bad(ok, /filled cells/, { cells: 3 }); await bad(ok, /at most 2/, { entries: 2 }); await bad(await rawBook({ A: '<sheetData><row r="1"><c r="XFD1"><v>1</v></c></row></sheetData>' }), /too far apart/, { places: 100 });
  // a small file that unpacks to 40 MB, and says that it is small
  const big = new Uint8Array(40e6).fill(32), packed = new Uint8Array(await new Response(new Blob([big]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()), bomb = await zip({ 'xl/workbook.xml': packed }), v = new DataView(bomb.buffer), c = new TextDecoder('latin1').decode(bomb).lastIndexOf('PK\x01\x02'); v.setUint16(c + 10, 8, true);
  await bad(bomb, /larger than 1 MB/, { part: 1e6 }); assert.throws(() => decodeBytes('big.xlsx', { length: 51e6, 0: 0x50 }), /larger than 50 MB/);
});
test('a batch: each sheet is one item, a broken file does not stop the others', async () => {
  const one = await rawBook({ A: rowsXml([['a', 'b'], [1, 2]]) }), two = await rawBook({ A: rowsXml([[1, 2]]), B: rowsXml([[3, 4]]), C: '<sheetData/>' }), asked = [];
  const { items, report } = await expandItems([{ name: 'one.xlsx', bytes: one }, { name: 'bad.xlsx', bytes: one.slice(0, 100) }, { name: 'two.xlsx', bytes: two }, { name: 't.csv', bytes: enc('a') }, { name: 'no.xlsx', bytes: two.slice() }], (n, s) => { asked.push([n, s.length]); return n === 'no.xlsx' ? null : ['B']; });
  assert.deepEqual(items.map(i => [i.name, i.sheet]), [['one.xlsx', 'A'], ['two.xlsx', 'B'], ['t.csv', undefined]]); assert.deepEqual(asked, [['two.xlsx', 3], ['no.xlsx', 3]]);
  assert.deepEqual(report.map(r => [r.label, r.state]), [['bad.xlsx', 'refused'], ['two.xlsx › A', 'not chosen'], ['two.xlsx › C', 'not chosen'], ['no.xlsx', 'cancelled']]);
});
test('project with a workbook: stored once, reopened unchanged; text-only projects keep file version 3; damage is refused', async () => {
  const p = newProject(), b = file('techniques_openpyxl'); await openSource('b.xlsx', b);
  const xs = await addImport(p, { name: 'b.xlsx', bytes: b, source: 'file', settings: suggest(decodeBytes('b.xlsx', b, 'EIS 25C'), 'EIS 25C') }); assert.equal(xs[1].name, 'b › EIS 25C (cycle 2)');
  assert.equal(planRemap(p, xs[0].importId, p.imports[0].settings).removed.length, 0);
  for (const [sheet, kind, tech] of [['GCD', 'gcd', 'gcd'], ['CV 50 mVs-1', 'cv', 'cv']]) { const { m } = await map(b, sheet, kind); await addDatasets(p, { name: 'b.xlsx', bytes: b, source: 'file', mapping: m, tech }); }
  assert.equal(p.files.length, 1); assert.equal(p.datasets[1].meta.rate, '50');
  const t = saveProject(p, {}, new Date(0)), { project: q, notes } = await openProject(t); assert.deepEqual(notes, []); assert.equal(JSON.parse(t).version, 4); assert.equal(saveProject(q, {}, new Date(0)), t); assert.deepEqual(dataOf(q, q.datasets[0]).cols, dataOf(p, p.datasets[0]).cols);
  const d = JSON.parse(t); d.imports[0].settings.sheet = 'GCD'; await assert.rejects(openProject(JSON.stringify(d)), /damaged: .*b/); await assert.rejects(openProject(t.slice(0, -500)), /damaged/);
  const o = newProject(), csv = 'f/Hz,Re/Ohm,Im/Ohm\n1,2,-3\n'; await addImport(o, { name: 'a.csv', bytes: enc(csv), source: 'file', settings: suggest(csv) }); assert.equal(JSON.parse(saveProject(o)).version, 3); assert.equal('sheet' in o.imports[0].settings, false);
});
