// The findings of the independent review of #34 (1–5), as tests. All workbooks are written by hand; nothing is calculated or run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, exportFile } from '../src/io/export_data.mjs';
import { openWorkbook } from '../src/io/xlsx.mjs';
import { openSource, settingsFor } from '../src/io/sources.mjs';
import { decodeBytes, suggest, review } from '../src/importer.mjs';
import { suggestLayout, suggestMapping, readColumns, groupsIn } from '../src/suite/columns.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { addDatasets, dataOf } from '../src/suite/datasets.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { signature } from '../src/suite/datasets.mjs';
import { rawBook, rowsXml, enc } from './io_util.mjs';

const f = (ref, v, t = '') => `<c r="${ref}"${t ? ` t="${t}"` : ''}><f>Old!A1</f>${v === null ? '' : `<v>${v}</v>`}</c>`;
const map = async (bytes, sheet, kind, name = 'b.xlsx') => { await openSource(name, bytes); const text = decodeBytes(name, bytes, sheet); return { text, m: suggestMapping(text, kind, suggestLayout(text, sheet)) }; };
const ticked = (text, m) => ({ ...m, ack: readColumns(text, m).confirms.map(c => c.id) });
/* the cells of one CSV file inside the exported zip (stored, not packed) */
const csvOf = (zipped, name) => { const v = new DataView(zipped.buffer, zipped.byteOffset); for (let o = 0; v.getUint32(o, true) === 0x04034b50;) { const size = v.getUint32(o + 18, true), n = v.getUint16(o + 26, true), at = o + 30 + n + v.getUint16(o + 28, true); if (new TextDecoder().decode(zipped.subarray(o + 30, o + 30 + n)).endsWith(name)) return new TextDecoder().decode(zipped.subarray(at, at + size)); o = at + size; } return null; };
const cellsOf = (text, sep) => { const rows = [[]]; let c = '', q = false; for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) { const x = text[i]; if (q) { if (x !== '"') c += x; else if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else if (x === '"' && c === '') q = true; else if (x === sep) { rows.at(-1).push(c); c = ''; } else if (x === '\n') { rows.at(-1).push(c.replace(/\r$/, '')); c = ''; rows.push([]); } else c += x; } return rows; };
const LIVE = /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/, NUM = /^-?\d+([.,]\d+)?(e[+-]?\d+)?$/i;

test('1: no text in an exported CSV file can start a formula, whichever separator the program assumes; numbers stay numbers', async () => {
  const p = newProject(); p.name = '=NOW()';
  const text = 'E (V),I (A)\n0.1,-1.5\n-0.2,2e-7\n=HYPERLINK("http://example.invalid";"x"),3\n@SUM(1+1),4\n"\t=1+1",5\n＝1+1,6\n"a;=2+2",7\n+A1,8\n-A1,9\n';
  for (const name of ['=1+1.csv', '-2+3;@x.csv', '+c.csv']) await addDatasets(p, { name, bytes: enc(text + name), source: 'file', mapping: suggestMapping(text, 'iv'), tech: 'cat', meta: { area: '1' } });
  p.results.push({ id: 'R1', workflow: 'x', tech: 'cat', title: '=T()', tool: '@tool', app: 'a', computedAt: '2026-01-01T00:00:00Z', inputs: { library: 'l', params: { a: '-0.5', b: '=1+1', w: '-0.5 0.5' }, datasets: [] }, names: {}, warnings: ['=w'], methods: ['+m'], values: [{ name: '-n', value: -2.5, se: null, unit: 'V', note: '@n' }], tables: [{ title: '=t', columns: ['=c'], rows: [['=r'], [-3]] }], figures: [] });
  const c = collect(p), before = JSON.stringify(c.sheets);
  for (const [fmt, sep] of [['csv', ','], ['csvfr', ';']]) {
    const z = (await exportFile(c.sheets, fmt, p.name)).data; let n = 0;
    for (const s of c.sheets) { const t = csvOf(z, `${s.name}.csv`); assert.ok(t, s.name); for (const as of [',', ';', '\t']) for (const cell of cellsOf(t, as).flat()) { n++; assert.ok(!LIVE.test(cell) || NUM.test(cell.split(sep)[0]) || cell === '-0.5 0.5', `${fmt} read with ${JSON.stringify(as)}, ${s.name}: ${cell}`); } }
    assert.ok(n > 100);
    const d = cellsOf(csvOf(z, `${c.sheets[0].name}.csv`), sep); assert.deepEqual(d[1].slice(0, 2), fmt === 'csv' ? ['0.1', '-1.5'] : ['0,1', '-1,5']); assert.deepEqual(d[2].slice(0, 2), fmt === 'csv' ? ['-0.2', '2e-7'] : ['-0,2', '2e-7']); assert.match(d[3][4], /^'=HYPERLINK/);
    assert.ok(cellsOf(csvOf(z, 'Provenance.csv'), sep).some(r => r[3] === "'=1+1.csv"), 'the file name is readable, with an apostrophe in front');
  }
  assert.equal(JSON.stringify(c.sheets), before); const w = await openWorkbook((await exportFile(c.sheets, 'book', 'x')).data); assert.ok(w.sheets.every(s => s.formulas === 0)); assert.match(w.sheets.at(-1).text, /\t'=1\+1\.csv\t/); assert.equal(c.sheets.at(-1).rows[7][3], '=1+1.csv'); assert.deepEqual(c.sheets.at(-1).rows.at(-1).slice(0, 4), ['=T()', '=T()', '@tool', 'l']); assert.equal(p.files[0].name, '=1+1.csv');
});

test('2: a formula that returns text needs the tick too; without a saved value it is refused', async () => {
  const b = await rawBook({ A: rowsXml([['E (V)', 'I (A)'], [0.1, f('B2', '0.125', 'str')], [0.2, f('B3', '0,250', 'str')], [0.3, f('B4', null, 'str')], [0.4, f('B5', 'n/a', 'str')], [0.5, f('B6', '#REF!', 'e')], [0.6, f('B7', null)]]) });
  const { text, m } = await map(b, 'A', 'iv'); m.decimal = '.'; let r = readColumns(text, m);
  assert.equal(r.ready, false); assert.equal(r.confirms.length, 1); assert.match(r.confirms[0].text, /formula/);
  r = readColumns(text, ticked(text, m)); assert.ok(r.ready); assert.deepEqual([...r.cols.I].filter(Number.isFinite), [0.125]); assert.deepEqual(r.reason, [null, 'invalid_numeric_token', 'formula_without_number', 'invalid_numeric_token', 'excel_error', 'formula_without_number']);
  const array = await rawBook({ A: rowsXml([['E (V)', 'I (A)'], [0.1, '<c r="B2" t="str"><f t="array" ref="B2:B3">x</f><v>1.5</v></c>'], [0.2, '<c r="B3" t="str"><v>2.5</v></c>']]) }), a = await map(array, 'A', 'iv'); assert.match(readColumns(a.text, a.m).confirms[0].text, /2 cells/);
});

test('3: a tick for the formulas of one sheet or file is not used for another, also for impedance', async () => {
  const rows = (n, v) => [['E (V)', 'I (A)'], ...Array.from({ length: 3 }, (_, i) => [i / 10, i < n ? f(`B${i + 2}`, v) : 5])], b = await rawBook({ One: rowsXml(rows(1, 1)), Two: rowsXml(rows(3, 999)) });
  const one = await map(b, 'One', 'iv'), two = await map(b, 'Two', 'iv'), ok = ticked(one.text, one.m); assert.ok(readColumns(one.text, ok).ready);
  const like = settingsFor(ok, { sheet: 'Two' }); assert.equal(readColumns(two.text, like).ready, false); assert.equal(readColumns(two.text, { ...ok, sheet: 'Two' }).ready, false, 'not even when the tick is copied');
  const p = newProject(); await assert.rejects(addDatasets(p, { name: 'b.xlsx', bytes: b, source: 'file', mapping: like, tech: 'cat' }), /formula/); assert.equal(p.files.length, 0);
  assert.equal(readColumns(one.text, settingsFor(ok, { sheet: 'One' })).ready, false, 'the same sheet in another file is asked again');
  const z = v => rowsXml([['freq/Hz', 'Re(Z)/Ohm', 'Im(Z)/Ohm'], [100, f('B2', v), -1], [10, f('B3', v), -2]]), e = await rawBook({ One: z(1), Two: z(999) }); await openSource('e.xlsx', e);
  const t = s => decodeBytes('e.xlsx', e, s), s1 = suggest(t('One'), 'One'); s1.acknowledged = review(t('One'), s1).confirms.map(c => c.id); assert.ok(review(t('One'), s1).ready); assert.equal(review(t('Two'), settingsFor(s1, { sheet: 'Two' })).ready, false);
  await assert.rejects(addImport(p, { name: 'e.xlsx', bytes: e, source: 'file', settings: settingsFor(s1, { sheet: 'Two' }) }), /formula/);
});

test('4: numbers and formulas with the same value are one curve, with its scan rate; only after the tick', async () => {
  const at = [], C = (r, v) => (r === 2 || r === 8 ? v : r === 9 ? f(`C${r}`, `${v}`, 'str') : r === 10 ? f(`C${r}`, `${v}.000000000000004`) : f(`C${r}`, v)); for (let r = 2; r <= 13; r++) at.push([r / 100, r < 8 ? 1 : -1, C(r, r < 8 ? 10 : 20)]);
  const b = await rawBook({ 'CV set': rowsXml([['E (V)', 'I (A)', 'Scan rate (mV/s)'], ...at, [0.2, 1, f('C14', null)], [0.21, 1, f('C15', '#N/A', 'e')]]) }), { text, m } = await map(b, 'CV set', 'cv'); m.group = { col: 2 };
  assert.equal(readColumns(text, m).ready, false, 'the column that separates the curves holds formulas'); const ok = ticked(text, m); assert.ok(readColumns(text, ok).ready); assert.deepEqual(groupsIn(text, ok), ['10', '20']);
  const p = newProject(), d = await addDatasets(p, { name: 'b.xlsx', bytes: b, source: 'file', mapping: ok, tech: 'cv' });
  assert.deepEqual(d.map(x => [x.name, x.meta.rate, dataOf(p, x).n.ok]), [['b › CV set (Scan rate (mV/s) 10)', '10', 6], ['b › CV set (Scan rate (mV/s) 20)', '20', 6]]); assert.match(dataOf(p, d[0]).warnings.join(' '), /row 14, 15|line 14, 15/);
  const q = (await openProject(saveProject(p))).project; assert.deepEqual(dataOf(q, q.datasets[1]).cols, dataOf(p, d[1]).cols); assert.equal(JSON.stringify(signature(q, q.datasets[1])), JSON.stringify(signature(p, d[1])));
  // as the first draft of #34 saved it: other ticks, the value as written in the cell. It opens with a note; its results are out of date
  const old = JSON.parse(saveProject(p)); old.datasets.forEach(x => { x.mapping.ack = []; }); old.datasets[1].mapping.group.value = '=20'; const o = await openProject(JSON.stringify(old));
  assert.equal(o.notes.filter(n => /check the mapping.*formula/.test(n)).length, 2); assert.equal(o.project.datasets[1].mapping.group.value, '20'); assert.equal(dataOf(o.project, o.project.datasets[1]).n.ok, 6); for (const i of [0, 1]) assert.notEqual(JSON.stringify(signature(o.project, o.project.datasets[i])), JSON.stringify(signature(p, d[i]))); assert.match(collect(o.project).sheets.at(-1).rows[7][9], /NOT CONFIRMED/);
});

test('5: Provenance names the column, the consent and its source', async () => {
  const b = await rawBook({ A: rowsXml([['E (V)', 'I (mA)', null, 'E (V)', 'I (mA)'], [0.1, 1, null, 0.1, f('E2', -1)], [0.2, 2, null, 0.2, f('E3', -2)]]) }), { text, m } = await map(b, 'A', 'iv'), p = newProject();
  for (const [E, I] of [[0, 1], [3, 4]]) { const x = { ...m, decimal: '.', headerLine: 1, cols: { E: { col: E, unit: 'V' }, I: { col: I, unit: 'mA' } } }; await addDatasets(p, { name: 'b.xlsx', bytes: b, source: 'file', mapping: ticked(text, x), tech: 'cat' }); }
  const [r1, r2] = collect(p).sheets.at(-1).rows.slice(7); assert.match(r1[8], /E \(V\) \[column A\].*I \(mA\) \[column B\]/); assert.match(r2[8], /E \(V\) \[column D\].*I \(mA\) \[column E\]/); assert.equal(r1[9], null); assert.match(r2[9], /formula.*column E.*rows 2-3/); assert.equal(r2[6], 'A');
  const c = 'f/Hz,R/Ohm,Re(Z)/Ohm,Re(Z)/Ohm,Im(Z)/Ohm\n1,2,3,4,-5\n', s = suggest(c); s.re = { col: 3, unit: 'ohm' }; await addImport(p, { name: 'c.csv', bytes: enc(c), source: 'file', settings: s }); assert.match(collect(p, { tech: 'eis' }).sheets.at(-1).rows[7][8], /Re\(Z\)\/Ohm \[column 4\]/);
});
