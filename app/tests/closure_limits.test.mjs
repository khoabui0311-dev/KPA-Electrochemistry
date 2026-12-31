// The conductivity of a temperature series that is not the one marked ★, and rows of a sheet that belong to no curve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, col, csv } from './suite_util.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { prepareRun, execute, storeResult } from '../src/suite/workflow.mjs';
import { resultCsv } from '../src/suite/output.mjs';
import { collect } from '../src/io/export_data.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { addImport } from '../src/project.mjs';
import { suggest, review } from '../src/importer.mjs';
import { calculate } from '../src/analysis.mjs';
import { setCircuit, fitNow, fitConductivity } from '../src/fit.mjs';
import { ensureSeries, calculateSeries, isSeriesStale } from '../src/series.mjs';
import { suggestLayout, suggestMapping, readColumns, groupsIn } from '../src/suite/columns.mjs';
import { decodeBytes } from '../src/importer.mjs';
import { openSource } from '../src/io/sources.mjs';
import { rawBook, rowsXml } from './io_util.mjs';
import { mark, unmark } from '../src/reporting.mjs';
import { resultsOf, resultsCsv, seriesCsv, starNote } from '../src/results.mjs';
import { buildFigure, newOptions } from '../src/export_figure.mjs';

test('a temperature series that does not use the ★ results says so on screen, in the CSV and in the figure; nothing is exchanged', async () => {
  const p = newProject(); ensureSeries(p, 'M').settings.source = 'graph';
  for (const [i, R] of [[0, 80], [1, 40], [2, 20]]) {
    let t = 'f/Hz,Re/Ohm,Im/Ohm\n'; for (let k = 0; k <= 48; k++) { const f = 1e6 / 10 ** (k / 8), u = f / 1e3; t += `${[f, 5 + R / (1 + u * u), -R * u / (1 + u * u)].join()}\n`; }
    const [x] = await addImport(p, { name: `T${i}.csv`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }); Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '1' }); Object.assign(x.analysis, { method: 'manual', manualR: String(R + 5) }); x.group = 'M'; x.temp.value = String(20 + 20 * i); const c = calculate(p, x); assert.ok(c.result, c.errors?.join()); x.result = c.result;
    setCircuit(x.fit, 'R1-p(R2,C1)'); x.fit.use = ['R2']; const q = fitNow(p, x); assert.ok(q.result, q.errors?.join()); x.fitResult = q.result; x.fitSigma = fitConductivity(p, x).result; assert.ok(x.fitSigma);
  }
  const o = ensureSeries(p, 'M'); o.result = calculateSeries(p, 'M').result; const sigma = JSON.stringify(o.result), x = p.spectra[1], pick = s => resultsOf(p, x).find(q => q.source === s); assert.equal(starNote(p, o.result.inputs), '');
  mark(p, x, pick('graph')); assert.equal(starNote(p, o.result.inputs), '', 'the same saved result'); mark(p, x, pick('fit')); const note = starNote(p, o.result.inputs);
  assert.match(note, /T1: 2\.222e-4 S\/cm here, ★ 2\.500e-4 S\/cm \(Circuit fit: R2/); assert.match(seriesCsv(p), /Other result marked/); const fig = buildFigure(p, { ...newOptions(), kind: 'sigma' }); assert.match(JSON.stringify(fig), /not the results marked ★/); assert.equal(JSON.stringify(o.result), sigma); assert.equal(isSeriesStale(p, o), false);
  unmark(x); assert.equal(starNote(p, o.result.inputs), ''); assert.ok(!/Other result marked/.test(seriesCsv(p)));
});
test('every technique has example data for each of its calculations', async () => {
  const { TECHS } = await import('../src/suite/registry.mjs');
  for (const T of TECHS) { const kinds = new Set(T.demo().map(f => f.kind)); for (const w of T.workflows) if (w.kinds) assert.ok(w.kinds.some(k => kinds.has(k)), `${T.id}: no example for ${w.id}`); }
});
test('a result and the EIS table name the Excel sheet, also after the dataset was renamed; data that are gone are told apart from data that are not ticked', async () => {
  const p = newProject(); await add(p, 'gcd', 'timeE', 'a.csv', csv(['time (h)', 'V (V)'], [0, 1, 2, 3, 4, 5], [1, 0.9, 0.8, 0.7, 0.6, 0.5])); const wf = workflow('gcd-self'), d = p.datasets[0], q = prepareRun(p, wf), r = await storeResult(p, wf, q, await execute(wf, structuredClone(q.job)));
  assert.ok(!/Excel sheet/.test(resultCsv(r, false))); r.inputs.datasets[0].mapping.sheet = 'run 7'; assert.match(resultCsv(r, false), /Left out,Excel sheet\r?\n.*run 7/);
  d.techs.gcd = false; assert.deepEqual(collect(p, { tech: 'gcd', only: true }).contents.results.map(x => [x.apart, x.gone]), [[['a'], []]]); p.datasets = []; assert.deepEqual(collect(p, { tech: 'gcd', only: true }).contents.results.map(x => [x.apart, x.gone]), [[[], ['a']]]);
});
test('cycles written 1.1 and 1.10: never put together silently; as text they stay apart in names, results, sheets and after reopening', async () => {
  const text = 'freq/Hz,Re(Z)/Ohm,-Im(Z)/Ohm,cycle number\n' + [['1.1', 10], ['1.10', 20], ['1.2', 30]].flatMap(([c, R]) => [1e5, 1e4, 1e3, 100, 10, 1].map(f => `${f},${R},${1e3 / f},${c}`)).join('\n') + '\n', bytes = new TextEncoder().encode(text), s = suggest(text);
  const q = review(text, s); assert.equal(q.ready, false); assert.match(q.confirms[0].text, /1\.1 and 1\.10/); await assert.rejects(addImport(newProject(), { name: 'a.csv', bytes, source: 'file', settings: s }), /writes the same number in different ways/);
  const one = review(text, { ...s, acknowledged: [q.confirms[0].id] }); assert.ok(one.ready); assert.deepEqual(one.spectra.map(x => [x.cycle, x.rows.length]), [[1.1, 12], [1.2, 6]], 'one cycle only when the user says so');
  const p = newProject(); await addImport(p, { name: 'a.csv', bytes, source: 'file', settings: { ...s, cycle: { ...s.cycle, label: true } } }); assert.deepEqual(p.spectra.map(x => [x.name, x.cycle, x.rows.length]), [['a (cycle 1.1)', '1.1', 6], ['a (cycle 1.10)', '1.10', 6], ['a (cycle 1.2)', '1.2', 6]]);
  for (const x of p.spectra) { x.analysis.method = 'hf'; x.result = calculate(p, x).result; } assert.deepEqual(p.spectra.map(x => x.result.R), [10, 20, 30]); assert.match(resultsCsv(p), /a \(cycle 1\.10\),a\.csv,1\.10,/); assert.ok(collect(p, {}).sheets.some(x => x.name === 'a (cycle 1.10)'));
  const o = await openProject(saveProject(p)); assert.deepEqual(o.notes, []); assert.deepEqual(o.project.spectra, p.spectra);
  assert.deepEqual(review(text.replaceAll('1.10\n', '1.3\n'), s).confirms, [], 'no question where every number has one spelling');
  const g = newProject(), sets = await add(g, 'gcd', 'gcd', 'g.csv', csv(['t (s)', 'V (V)', 'I (mA)', 'run'], [0, 1, 0, 1, 0, 1], [0, 1, 0, 1, 0, 1], [1, 1, 1, 1, 1, 1], ['1.1', '1.1', '1.10', '1.10', '1.2', '1.2']), {}, m => { m.group = { col: 3 }; }); assert.deepEqual(sets.map(d => d.name), ['g (run 1.1)', 'g (run 1.10)', 'g (run 1.2)']);
});
test('a worksheet whose text cells 1.1 and 1.10 name the curves: one curve only after a tick; 10 and the text 10 need none', async () => {
  const rows = [['t (s)', 'V (V)', 'run'], [0, 1, '1.1'], [1, 2, '1.1'], [0, 1, '1.10'], [1, 2, '1.10'], [0, 1, 10], [1, 2, '10']], ask = async list => { const book = await rawBook({ S: rowsXml(list) }); await openSource('t.xlsx', book); const text = decodeBytes('t.xlsx', book, 'S'), m = { ...suggestMapping(text, 'timeE', suggestLayout(text, 'S')), group: { col: 2 } }; return { text, m, r: readColumns(text, m) }; };
  const { text, m, r } = await ask(rows), c = r.confirms.filter(x => /^label:/.test(x.id)); assert.equal(c.length, 1); assert.match(c[0].text, /1\.1 and 1\.10/); assert.doesNotMatch(c[0].text, /10 and 10/); assert.equal(r.ready, false);
  const yes = { ...m, ack: r.confirms.map(x => x.id) }; assert.ok(readColumns(text, yes).ready); assert.deepEqual(groupsIn(text, yes), ['1.1', '10']);
  const apart = await ask(rows.map(l => l.map(x => (x === '1.10' ? 'run 1.10' : x)))); assert.ok(!apart.r.confirms.some(x => /^label:/.test(x.id))); assert.deepEqual(groupsIn(apart.text, apart.m), ['1.1', 'run 1.10', '10']);
});
