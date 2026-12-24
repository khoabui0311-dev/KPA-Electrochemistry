// The delta review of #34 at 91a09b7: a curve labelled "-" in a workbook, projects saved by the drafts, and text that froze the CSV export.
// fixtures/synthetic/project/draft_*.kpa.json were saved by the code of those two commits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { newProject } from '../src/project.mjs';
import { decodeBytes } from '../src/importer.mjs';
import { openSource } from '../src/io/sources.mjs';
import { collect } from '../src/io/export_data.mjs';
import { csvText } from '../src/io/cells.mjs';
import { suggestLayout, suggestMapping, readColumns, groupsIn } from '../src/suite/columns.mjs';
import { addDatasets, dataOf } from '../src/suite/datasets.mjs';
import { prepareRun, execute, storeResult, isStale, formKey, digestOf } from '../src/suite/workflow.mjs';
import { workflow, workflows } from '../src/suite/registry.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { rawBook, rowsXml, enc } from './io_util.mjs';

/* the same table as a workbook and as a CSV file, one dataset per label (group: the column, or null) */
async function both(rows, kind, tech, group) {
  const book = await rawBook({ S: rowsXml(rows) }), csv = enc(rows.map(r => r.map(c => c ?? '').join(',')).join('\n') + '\n'), out = [];
  for (const [name, bytes, sheet] of [['t.xlsx', book, 'S'], ['t.csv', csv, undefined]]) {
    await openSource(name, bytes); const text = decodeBytes(name, bytes, sheet), m = suggestMapping(text, kind, suggestLayout(text, sheet)), p = newProject(); if (group !== null) m.group = { col: group };
    out.push({ p, text, m, all: readColumns(text, m), sets: await addDatasets(p, { name, bytes, source: 'file', mapping: m, tech }) });
  }
  return out;
}
const linesOf = ({ p, sets }) => Object.fromEntries(sets.map(d => [d.mapping.group.value, dataOf(p, d).line]));
async function calc(p, id, form, ticked) {
  const wf = workflow(id); p.forms[formKey(wf)] = form; for (const d of p.datasets) if (wf.tech in d.techs) d.techs[wf.tech] = ticked.includes(d);
  const q = prepareRun(p, wf); assert.ok(!q.errors, q.errors?.join()); return storeResult(p, wf, q, await execute(wf, structuredClone(q.job)));
}
const FORM = { type: 'water', catP: 'H2', anP: 'O2', T: '80', feC: '100', feA: '100', jT: '1' }, current = (p, r) => !isStale(p, workflow(r.workflow), r), voltage = r => r.tables[0].rows[0][2], near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} and ${b}`);

test('every label is a curve of its own, "-" too, in a workbook as in a CSV file', async () => {
  const labels = ['A', '-', '–', '—', 'none', '0', 'constructor', '__proto__', 'B'], rows = [['E (V)', 'I (A)', 'Sample'], ...labels.flatMap((s, k) => [1, 2, 3].map(i => [i / 10, k * 10 + i, s])), [0.4, 98, null], [0.5, 99, null]];
  const [book, csv] = await both(rows, 'iv', 'cat', 2), want = Object.fromEntries(labels.map((s, k) => [s, [3 * k + 2, 3 * k + 3, 3 * k + 4]]));
  for (const x of [book, csv]) { assert.deepEqual(groupsIn(x.text, x.m), labels); assert.deepEqual(JSON.stringify(linesOf(x)), JSON.stringify(want)); x.sets.forEach((d, k) => assert.deepEqual([...dataOf(x.p, d).cols.I], [1, 2, 3].map(i => k * 10 + i), d.name)); }
  assert.match(dataOf(book.p, book.sets[0]).warnings.join(), /2 rows of the sheet have no usable value in "Sample" \(line 29, 30\)/); assert.equal(book.all.reason.filter(r => r === 'no_group').length, 2);
  // the number 0 and the text 0 are one label; an empty one still belongs to no curve
  const [zero] = await both([['E (V)', 'I (A)', 'Sample'], [0.1, 1, 0], [0.2, 2, '0'], [0.3, 3, '-'], [0.4, 4, null]], 'iv', 'cat', 2); assert.equal(JSON.stringify(linesOf(zero)), JSON.stringify({ 0: [2, 3], '-': [4] }));
  // no grouping: every row, whatever the column says
  for (const x of await both(rows, 'iv', 'cat', null)) { assert.equal(x.sets.length, 1); assert.equal(dataOf(x.p, x.sets[0]).n.ok, 29); assert.ok(!('byLabel' in x.sets[0])); }
});

test('scan rates 10, 20 and "-": the CVs keep their own rows; Provenance counts the same rows for workbook and CSV', async () => {
  const E = Array.from({ length: 12 }, (_, i) => (i < 6 ? i : 12 - i) / 10), rows = [['E (V)', 'I (A)', 'Scan rate (mV/s)'], ...[10, 20, '-'].flatMap((s, k) => E.map((e, i) => [e, (i < 6 ? 1 : -1) * (k + 1), s]))];
  const [book, csv] = await both(rows, 'cv', 'cv', 2), source = x => collect(x.p).sheets.at(-1).rows.slice(7, 10).map(r => [r[8].match(/only rows with .*/)[0].replace(/\[column .*?\]/, ''), r[10], r[11], r[13]]);
  assert.deepEqual(book.sets.map(d => [d.meta.rate, dataOf(book.p, d).n.ok]), [['10', 12], ['20', 12], [undefined, 12]]);
  assert.deepEqual(source(book), source(csv)); assert.deepEqual(source(book).map(r => r.slice(0, 2)), [['only rows with Scan rate (mV/s)  = 10', 12], ['only rows with Scan rate (mV/s)  = 20', 12], ['only rows with Scan rate (mV/s)  = -', 12]]);
  for (const x of [book, csv]) assert.deepEqual(collect(x.p).sheets.slice(0, 3).map(s => s.rows.length), [13, 13, 13]);
});

const cell = rows => rows.flatMap(([s, add]) => Array.from({ length: 12 }, (_, i) => +(0.01 + 0.18 * i).toFixed(3)).map(j => [+(1.48 + 0.05 * Math.log10(j / 0.01) + (0.13 + add) * j).toFixed(4), j, s]));
test('an electrolyzer curve beside one labelled "-" gives the same result from workbook and CSV, and stays current after opening', async () => {
  const [book, csv] = await both([['Cell voltage (V)', 'Current density (A/cm2)', 'Sample'], ...cell([['A', 0], ['B', 0.08], ['-', 0.216]])], 'iv', 'ely', 2), a = await calc(book.p, 'ely-cell', FORM, [book.sets[0]]), b = await calc(csv.p, 'ely-cell', FORM, [csv.sets[0]]);
  assert.equal(voltage(a).toFixed(2), '1.71'); assert.deepEqual(a.tables[0].rows[0].slice(1), b.tables[0].rows[0].slice(1)); assert.ok(current(book.p, a));
  const o = await openProject(saveProject(book.p)); assert.deepEqual(o.notes, []); assert.ok(current(o.project, o.project.results[0])); assert.equal(saveProject(o.project, {}, new Date(0)), saveProject(book.p, {}, new Date(0)));
  // workbooks without such a label, and CSV files, are stored as before
  for (const p of [csv.p, (await both([['Cell voltage (V)', 'Current density (A/cm2)', 'Sample'], ...cell([['A', 0], ['B', 0.08]])], 'iv', 'ely', 2))[0].p]) assert.ok(!saveProject(p).includes('byLabel'));
});

test('projects of the two drafts: each curve has its own rows; their results may come from others and are out of date', async () => {
  const open = async v => { const text = readFileSync(new URL(`../../fixtures/synthetic/project/draft_${v}.kpa.json`, import.meta.url), 'utf8'), saved = JSON.parse(text); return { ...await openProject(text), saved }; };
  const state = p => Object.fromEntries(p.results.map(r => [r.label ?? r.workflow, current(p, r)])), rows = p => p.datasets.map(d => `${d.mapping.sheet} ${d.mapping.group.value}: ${dataOf(p, d).n.ok}`);
  const same = ['Cell A: 12', 'Cell B: 12', 'Cell -: 12', 'CV 10: 40', 'CV 20: 40', 'CV -: 40'];
  // 40d8e45 separated "-" correctly, but the number 10 and the text 10 were two curves
  const a = await open('40d8e45'); near(voltage(a.saved.results.at(-1)), 1.70995); assert.deepEqual(rows(a.project), [...same, 'Mixed 10: 24', 'Mixed 10: 24', 'Mixed 20: 12']);
  assert.deepEqual(state(a.project), { dash: true, ten: false, twenty: true, 'cv-cycles': false, 'ely-cell': false });
  const doubt = o => o.notes.filter(n => /may come from other rows of the sheet/.test(n)); assert.equal(doubt(a).length, 1); assert.match(doubt(a)[0], /now: "Full cell[^"]*" \(ten\), "Cycles, peaks and area", "Full cell[^"]*"\. /); assert.match(a.notes.join(' '), /If another dataset has this label, both hold the same rows/);
  // 91a09b7 added the rows labelled "-" to the others
  const b = await open('91a09b7'); near(voltage(b.saved.results.at(-1)), 1.8082); assert.deepEqual(rows(b.project), [...same, 'Mixed 10: 24', 'Mixed 20: 12']);
  assert.deepEqual(state(b.project), { dash: true, ten: false, twenty: true, 'cv-cycles': false, 'ely-cell': false }); assert.equal(doubt(b).length, 1); assert.ok(!/dash\)|twenty/.test(doubt(b)[0]), 'results of other datasets are not named'); assert.equal(b.notes.filter(n => /uses the \d+ rows with/.test(n)).length, 5); assert.equal(b.notes.filter(n => /export their data again/.test(n)).length, 1);
  assert.deepEqual(collect(b.project).sheets.filter(s => s.rows[1][0] === 'Status').map(s => s.rows[1][1] === 'OUT OF DATE'), [false, true, false, true, true], 'the export says so too');
  for (const { project, saved } of [a, b]) {
    assert.deepEqual(project.results, saved.results, 'results are kept as saved');
    const again = await openProject(saveProject(project)); assert.deepEqual(state(again.project), state(project)); assert.equal(saveProject(again.project, {}, new Date(0)), saveProject(project, {}, new Date(0))); assert.equal(again.notes.filter(n => /uses the|export their data/.test(n)).length, 0, 'said once');
    const A = project.datasets[0], r = await calc(project, 'ely-cell', FORM, [A]); near(voltage(r), 1.70995); assert.ok(current(project, r));
    const o = (await openProject(saveProject(project))).project; assert.ok(current(o, o.results.find(q => q.id === r.id)));
  }
});

test('opening a project calculates nothing', async () => {
  const runs = [], own = workflows.map(w => w.run); workflows.forEach(w => { w.run = () => { runs.push(w.id); }; });
  try { for (const v of ['draft_40d8e45', 'draft_91a09b7', 'saved_by_rc4']) { let o = await openProject(readFileSync(new URL(`../../fixtures/synthetic/project/${v}.kpa.json`, import.meta.url), 'utf8')); assert.ok(o.project.results.length); o = await openProject(saveProject(o.project)); } } finally { workflows.forEach((w, i) => { w.run = own[i]; }); }
  assert.deepEqual(runs, []);
});

test('a curve that 40d8e45 named 0.30000000000000004 is named 0.3 now; the notes name the dataset and its result', async () => {
  const [book] = await both([['Cell voltage (V)', 'Current density (A/cm2)', 'Sample'], ...cell([[0.30000000000000004, 0], [1, 0.08]])], 'iv', 'ely', 2); await calc(book.p, 'ely-cell', FORM, [book.sets[0]]); const old = structuredClone(book.p);
  // as that draft saved it
  const x = old.datasets[0], r = old.results[0]; for (const o of [x, r.inputs.datasets[0]]) { o.mapping.group.value = '0.30000000000000004'; delete o.byLabel; } r.digest = await digestOf(r);
  const o = await openProject(saveProject(old)), notes = o.notes.join(' '); assert.equal(o.project.datasets[0].mapping.group.value, '0.3'); assert.equal(dataOf(o.project, o.project.datasets[0]).n.ok, 12); assert.ok(!current(o.project, o.project.results[0])); assert.match(notes, /uses the 12 rows with Sample = 0\.3, however the value is written/); assert.match(notes, /may come from other rows[^:]*: "Full cell/);
});

test('long numbers and lists of numbers followed by a word do not hold up the export or the import', () => {
  // in its own process: the patterns of 91a09b7 would run for hours, and are stopped after the time limit
  const at = f => new URL(`../src/${f}`, import.meta.url).href, code = `
    const { csvText, sheetNumber } = await import(${JSON.stringify(at('io/cells.mjs'))}), { toNumber } = await import(${JSON.stringify(at('importer.mjs'))}), { unitKey, splitHeader } = await import(${JSON.stringify(at('suite/columns.mjs'))});
    const list = Array.from({ length: 5000 }, (_, i) => 20261201 + i).join(' '), digits = '9'.repeat(400000), gap = ' '.repeat(200000), ok = [];
    ok.push(csvText(list + ' operator KB') === list + ' operator KB', csvText('-1 ' + list + ' operator KB') === "'-1 " + list + ' operator KB', csvText('-1 ' + list) === '-1 ' + list, csvText('a,-' + digits + 'x') === "a,'-" + digits + 'x');
    ok.push(!!sheetNumber(digits + 'x', () => ({})).bad, !!toNumber(digits + 'x', '.').bad, unitKey('current', 'm' + gap + 'x') === null, splitHeader('E' + gap + '(V)').unit === 'V');
    console.log(ok.join());`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 60000, encoding: 'utf8' }); assert.equal(r.error?.code, undefined, 'stopped after 60 s'); assert.equal(r.stdout.trim(), Array(8).fill('true').join(), r.stderr);
});

test('which text of a CSV file is a list of numbers has not changed', () => {
  for (const s of ['-1', '-1.5e-3', '+2', '-.5', '-5.', '-0,5 0,5', ' -1 ; -2;-3 ', '-1\t-2', '-1\r\n-2', '20261201 20261202', '\u00a0-1', '-1e5 2']) assert.equal(csvText(s), s, JSON.stringify(s));
  for (const [s, t] of [['-1 a', "'-1 a"], ['-1;', "'-1;"], ['-', "'-"], ['+-1', "'+-1"], ['-1.2.3', "'-1.2.3"], ['-1e', "'-1e"], ['-1+1', "'-1+1"], ['=1', "'=1"], ['\u00a0=1', "'\u00a0=1"], ['\t=1', "'\t'=1"], ['＝1', "'＝1"], ['－1', "'－1"], ['a;-1+1', "a;'-1+1"], ['a;-1', 'a;-1'], ['2026-12-01 to 2026-12-03, operator KB', '2026-12-01 to 2026-12-03, operator KB']]) assert.equal(csvText(s), t, JSON.stringify(s));
});
