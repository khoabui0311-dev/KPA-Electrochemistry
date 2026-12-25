// Export, then import what was exported: the numbers, units and signs must be the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, exportFile, sheetName, columnName } from '../src/io/export_data.mjs';
import { openWorkbook } from '../src/io/xlsx.mjs';
import { openSource } from '../src/io/sources.mjs';
import { decodeBytes, suggest, review } from '../src/importer.mjs';
import { suggestLayout, suggestMapping, readColumns, KINDS, UNITS } from '../src/suite/columns.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { dataOf } from '../src/suite/datasets.mjs';
import { calculate } from '../src/analysis.mjs';
import { TECHS } from '../src/suite/registry.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { storeResult } from '../src/suite/workflow.mjs';
import { add, csv, run } from './suite_util.mjs';

const enc = s => new TextEncoder().encode(s);
async function full() {
  const p = newProject(); p.name = 'Round trip';
  const mpt = 'EC-Lab ASCII FILE\nNb header lines : 3\nfreq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number\n' + [1, 2].flatMap(c => [1e5, 1e4, 1e3, 100, 10, 1].map(f => `${f}\t${10 * c + 1 / 3}\t${100 / f}\t${c}`)).join('\n') + '\n7\tx\t1\t2\n';
  await addImport(p, { name: 'm.mpt', bytes: enc(mpt), source: 'file', settings: suggest(mpt) });
  for (const T of TECHS) for (const [i, f] of T.demo().slice(0, 4).entries()) { const [d] = await add(p, T.id, f.kind, i ? f.name : `=1+1 ${f.name}`, f.text, f.meta || {}); if (!d.name) throw new Error('name'); }
  return p;
}
/* one sheet (or CSV text) of the export back through the importer */
async function again(bytes, sheet, kind) { await openSource('e', bytes); const text = decodeBytes('e.x', bytes, sheet); if (kind === 'eis') return review(text, suggest(text, sheet)); return readColumns(text, suggestMapping(text, kind, suggestLayout(text, sheet))); }

test('round trip of all techniques through one workbook: every number, basis and sign', async () => {
  const p = await full(), c = collect(p), f = await exportFile(c.sheets, 'book', p.name), wb = await openWorkbook(f.data);
  assert.equal(f.name, 'Round trip.xlsx'); assert.equal(c.data, p.spectra.length + p.datasets.length); assert.equal(wb.sheets.length, c.data + 1); assert.ok(wb.sheets.every(s => s.formulas === 0 && !s.error)); assert.deepEqual(wb.sheets.map(s => s.name), c.sheets.map(s => s.name));
  for (const [i, x] of p.spectra.entries()) { const r = await again(f.data, c.sheets[i].name, 'eis'); assert.ok(r.ready, JSON.stringify(r.problems)); const v = l => l.filter(q => q.status === 'ok').map(q => [q.f, q.re, q.im, q.cycle]); assert.deepEqual(v(r.rows), v(x.rows)); }
  for (const [i, d] of p.datasets.entries()) { const r = await again(f.data, c.sheets[p.spectra.length + i].name, d.kind), o = dataOf(p, d); assert.ok(r.ready, `${d.kind}: ${JSON.stringify(r.problems)}`); assert.deepEqual(r.cols, o.cols, d.name); assert.deepEqual(r.basis, o.basis); }
  const src = wb.sheets.at(-1).text; for (const file of p.files) assert.ok(src.includes(file.sha256)); assert.match(src, /holds −Im\(Z\); sign changed/);
});
test('every unit an import accepts comes back with the same role, number and basis', async () => {
  for (const [kind, K] of Object.entries(KINDS)) for (const [role, def] of Object.entries(K.roles)) for (const unit of Object.keys(UNITS[def.q])) {
    const p = newProject(), roles = Object.keys(K.roles).filter(r => K.roles[r].need || r === role), text = csv(roles.map(r => `c_${r}`), ...roles.map((_, i) => [1.1 + i, 2.2 + i, 3.3 + i]));
    const [d] = await add(p, 'cv', kind, 'a.csv', text, {}, m => { m.headerLine = 1; m.delimiter = ','; m.decimal = '.'; roles.forEach((r, i) => { m.cols[r] = { col: i, unit: r === role ? unit : Object.keys(UNITS[K.roles[r].q])[0] }; }); m.ack = readColumns(text, m).confirms.map(c => c.id); });
    const f = await exportFile(collect(p, { results: false }).sheets, 'book', 'x'), r = await again(f.data, d.name, kind); assert.ok(r.ready, `${kind} ${role} ${unit}: ${r.problems.map(q => q.text)}`); assert.deepEqual(r.cols, dataOf(p, d).cols, `${kind} ${role} ${unit}`); assert.deepEqual(r.basis, dataOf(p, d).basis);
  }
});
test('rows that are not used cannot come back as measured values', async () => {
  const p = newProject(), [d] = await add(p, 'cv', 'iv', 'a.csv', 'E (V),I (A)\n0,1\n0.1,abc\n0.2,3\n0.3,4\n'); d.exclude = [4];
  const c = collect(p), s = c.sheets[0].rows; assert.deepEqual(s.map(r => r.slice(0, 2)), [['Potential (V)', 'Current (A)'], [0, 1], [null, null], [null, null], [0.3, 4]]); assert.deepEqual(s[3].slice(2), [4, 'left out by the user', '0.2 | 3']); assert.match(s[2][3], /not a number/);
  const r = await again((await exportFile(c.sheets, 'book', 'x')).data, c.sheets[0].name, 'iv'); assert.deepEqual(Array.from(r.cols.E), [0, 0.3]); assert.deepEqual(c.sheets.at(-1).rows[7].slice(10, 13), [2, 1, 1]);
});
test('CSV in both number styles and one workbook for each dataset, as zip files that open again', async () => {
  const p = newProject(); await add(p, 'cv', 'iv', 'a.csv', 'E (V),I (A)\n0.5,-1.25\n0.6,1e-7\n'); await add(p, 'cv', 'iv', 'a.csv', 'E (V),I (A)\n0.7,2\n0.8,3\n');
  const { sheets } = collect(p, { tech: 'cv' }); assert.deepEqual(sheets.map(s => s.name), ['a', 'a~2', 'Provenance']);
  for (const [fmt, re] of [['csv', /a~2\.csv/], ['csvfr', /a~2\.csv/], ['files', /a~2\.xlsx/]]) {
    const f = await exportFile(sheets, fmt, 'My: project/..'), t = new TextDecoder('latin1').decode(f.data); assert.match(f.name, /^[^:/]+\.zip$/); assert.match(t, re); assert.ok(!/\.\.\//.test(t));
    if (fmt === 'files') continue;
    const at = t.indexOf('Potential') - 3, text = decodeBytes('a.csv', f.data.slice(at, t.indexOf('PK\x03\x04', at))), r = readColumns(text, suggestMapping(text, 'iv')); assert.ok(r.ready, fmt); assert.deepEqual([...r.cols.E, ...r.cols.I], [0.5, 0.6, -1.25, 1e-7]);
  }
});
test('results as sheets: text that starts like a formula stays text; state and ticked-only are kept', async () => {
  const p = newProject(), t = 'f/Hz,Re/Ohm,Im/Ohm\n' + Array.from({ length: 40 }, (_, k) => 10 ** (5 - k / 8)).map(f => `${f},25,${-1 / (2 * Math.PI * f * 1e-5)}`).join('\n');
  const [x] = await addImport(p, { name: '=cmd.csv', bytes: enc(t), source: 'file', settings: suggest(t) }); x.result = calculate(p, x).result; assert.ok(x.result);
  await add(p, 'cv', 'cv', 'b.csv', csv(['E (V)', 'I (A)'], [...Array(41).keys()].map(k => (k <= 20 ? k : 40 - k) / 20), [...Array(41).keys()].map(k => (k <= 20 ? 1 : -1))), { rate: '10' });
  assert.equal(collect(p, { tech: 'eis' }).results, 1); assert.equal(collect(p, { tech: 'cv' }).results, 0); assert.equal(collect(p, { tech: 'cat' }).sheets.length, 0); x.visible = false; assert.equal(collect(p, { tech: 'eis', only: true }).data, 0);
  const c = collect(p), s = (await openWorkbook((await exportFile(c.sheets, 'book', 'x')).data)).sheets.find(q => q.name === 'EIS results'); assert.match(s.text, /\n'=cmd\t/); assert.equal(c.sheets.find(q => q.name === 'EIS results').rows[1][0], '=cmd'); assert.equal(s.formulas, 0);
});
test('names of sheets and columns', () => {
  const t = new Set(['provenance']); assert.deepEqual(["a/b:c*?", 'Provenance', "'x'", '', 'History', '../../x', 'L'.repeat(40), 'L'.repeat(40)].map(n => sheetName(n, t)), ['a_b_c_', 'Provenance~2', 'x', 'Sheet', 'History_', '_.._x', 'L'.repeat(31), `${'L'.repeat(29)}~2`]);
  assert.equal(columnName('iv', 'I', 'A/cm²'), 'Current (A/cm²)');
});
test('the stated contents name every dataset and sample in the sheets, also results that the choice of data leaves out', async () => {
  const p = await full(), z = 'f/Hz,Re/Ohm,Im/Ohm\n' + Array.from({ length: 40 }, (_, k) => 10 ** (5 - k / 8)).map(f => `${f},25,${-1 / (2 * Math.PI * f * 1e-5)}`).join('\n');
  for (const n of ['shown', 'hidden']) { const [x] = await addImport(p, { name: `${n}.csv`, bytes: enc(z), source: 'file', settings: suggest(z) }); x.result = calculate(p, x).result; x.visible = n === 'shown'; }
  const c = collect(p, { tech: 'eis', only: true }), e = c.contents.results.find(q => q.what === 'EIS results'), rows = c.sheets.find(q => q.name === 'EIS results').rows.slice(1);
  assert.deepEqual(e.of, [...new Set(rows.map(r => r[0]))]); assert.equal(e.n, rows.length); assert.ok(e.apart.includes('hidden') && !e.apart.includes('shown')); assert.ok(c.contents.data.includes('shown') && !c.contents.data.includes('hidden'));
  assert.deepEqual(collect(p, { tech: 'eis' }).contents.results.flatMap(q => q.apart), []); assert.deepEqual(collect(p, { results: false }).contents.results, []);
  const all = collect(p); assert.deepEqual(all.contents.data, all.sheets.at(-1).rows.slice(7, 7 + all.data).map(r => r[1]));
  const wf = workflow('gcd-rate'), { prepared, ...x } = await run(p, 'gcd-rate', TECHS.find(q => q.id === 'gcd').demoForms['gcd-rate']); assert.equal(x.errors, undefined); const r = await storeResult(p, wf, prepared, x), used = r.inputs.datasets.map(d => r.names[d.id]);
  p.datasets.filter(d => d.techs.gcd).slice(1).forEach(d => { d.techs.gcd = false; }); const g = collect(p, { tech: 'gcd', only: true }); assert.equal(g.contents.data.length, 1); assert.ok(used.length > 1);
  assert.deepEqual(g.contents.results, [{ what: r.title, n: 1, of: used, apart: used.filter(n => n !== g.contents.data[0]), gone: [] }]); const sheet = g.sheets.find(q => q.name.startsWith(r.title.slice(0, 20).replace(/[\[\]:*?/\\]/g, '_'))); for (const n of used) assert.ok(sheet.rows.some(l => l[0] === n), n);
});
