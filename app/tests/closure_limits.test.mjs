// Numbers that must not look like results: j₀ of a resistor or of a transport-limited curve, D and k⁰ without diffusion, the
// mesh of a simulation in which nothing moves; and the conductivity of a temperature series that is not the one marked ★.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
import { Piezo, polarizationFit } from '../lib/kpa_piezo.mjs';
import { demoSimForm } from '../src/suite/simulation.mjs';
import { asShown } from '../src/suite/simulation.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { prepareRun, execute, storeResult, isStale, digestOf } from '../src/suite/workflow.mjs';
import { resultCsv, resultRecord, figureSource } from '../src/suite/output.mjs';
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

const near = (a, b, rel, m = '') => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= rel * Math.abs(b), `${m} ${a} vs ${b}`), said = (r, re) => r.warnings.some(w => re.test(w)), J0 = 'Exchange current density j₀', F = { cfg: 'three', Ae: '1', n: '1', T: '25' }, LOOSE = 'Numbers of the fit that are not results';
const rng = seed => { let a = seed; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, gauss = u => () => Math.sqrt(-2 * Math.log(u() + 1e-300)) * Math.cos(2 * Math.PI * u());
const fit = async (U, I, form = {}) => { const p = newProject(); await add(p, 'piezo', 'iv', 'p.csv', csv(['E (V)', 'I (A)'], U, I)); const r = await run(p, 'pz-bv', { ...F, ...form }); assert.equal(r.errors, undefined, r.errors); return r; };
const cell = (o, half, n = 101) => { const nf = Piezo.FC / (Piezo.RG * 298.15), P = { cfg: 'three', Ae: 1, R: 10, Eeq: 0, i0: 1e-3, alpha: 0.5, nf, ila: Infinity, ilc: Infinity, ...o }; let prev = NaN; const U = Array.from({ length: n }, (_, i) => half * (2 * i / (n - 1) - 1)); return [U, U.map(x => (prev = Piezo.cellI(x, P, prev)))]; };
/* a resistor with the noise of the instrument: the draws in which the tool alone gives a j₀ without a warning (review of Library #68) */
function resistor(n, seed, draw) { const u = rng(seed), g = gauss(u); let R, U, I; for (let d = 0; d <= draw; d++) { R = 10 ** (3 * u()); const s = 10 ** (-2 + 1.7 * u()); U = []; I = []; for (let k = 0; k < n; k++) { const v = s * (2 * k / (n - 1) - 1); U.push(v); I.push(v / R * (1 + 0.004 * g()) + 0.001 * s / R * g()); } } return [U, I]; }

test('a resistor gives no j₀ and no α, with noise in which the earlier tool gave them', async () => {
  for (const [n, seed, draw] of [[101, 31, 74], [249, 32, 18], [249, 32, 29]]) { const r = await fit(...resistor(n, seed, draw)); assert.equal(val(r, J0), null); assert.equal(val(r, 'Transfer coefficient α'), null); assert.ok(val(r, 'Series resistance') > 0); assert.ok(said(r, /a straight line describes the data as well/)); assert.ok(col(r, LOOSE, 'j₀ of the fit')[0] > 0); assert.ok(r.values.every(v => v.se === null || v.se === undefined)); }
});
test('real kinetics keep j₀, α and R', async () => {
  const g = gauss(rng(5)), [U, I] = cell({ i0: 1e-3 }, 0.15), top = Math.max(...I.map(Math.abs)), noisy = I.map(i => i * (1 + 0.004 * g()) + 0.001 * top * g());
  for (const J of [I, noisy]) { const r = await fit(U, J); near(val(r, J0), 1, 0.05); near(val(r, 'Transfer coefficient α'), 0.5, 0.05); near(val(r, 'Series resistance'), 10, 0.05); assert.ok(!said(r, /not given/)); assert.ok(!r.tables.some(t => t.title === LOOSE)); }
});
test('driven by less than RT/nF, with α and R both fitted: only the sum is seen', async () => { const [U, I] = cell({ i0: 1e-4 }, 0.015), r = await fit(U, I); assert.equal(val(r, J0), null); const fixed = await fit(U, I, { alpha: '0.5', R: '10' }); near(val(fixed, J0), 0.1, 0.05); });
/* a fast interface (Rct/R 0.001) that reaches its limiting current: the fit is about 99.8 % too low and calls itself in order */
const plateau = (R, il) => { const nf = Piezo.FC / (Piezo.RG * 298.15), i0 = 1000 / (nf * R); return [i0, ...cell({ R, i0, ila: il, ilc: il }, 0.3, 61)]; };
test('with a limiting current j₀ is never a result, also where the tool calls a j₀ 99 % too low in order', async () => {
  for (const [R, il] of [[10, 0.02], [1, 0.2], [100, 0.002]]) {
    const [i0, U, I] = plateau(R, il), raw = polarizationFit(U, I, { cfg: 'three', lim: true }); assert.equal(raw.status, 'ok'); assert.deepEqual(raw.warnings, []); assert.ok(raw.j0 < 0.01 * i0, `${raw.j0 / i0}`);
    const r = await fit(U, I, { lim: true, couple: 'redox' }); for (const n of [J0, 'Transfer coefficient α', 'Series resistance']) assert.equal(val(r, n), null, n); assert.match(r.limit, /^j₀ not qualified/); assert.equal(r.warnings[0], r.limit); near(col(r, LOOSE, 'j₀ of the fit')[0], raw.j0 * 1e3, 1e-6); near(val(r, 'Limiting current density'), il * 1e3, 0.1, 'only near: exploratory'); assert.match(r.values.find(v => v.name === 'Limiting current density').note, /exploratory/);
  }
  const [U, I] = cell({}, 0.15); assert.equal((await fit(U, I)).limit, undefined);
});
test('the limit stands in every export; a result saved before says it too, with its values and its record unchanged', async () => {
  const [, U, I] = plateau(10, 0.02), p = newProject(); await add(p, 'piezo', 'iv', 'p.csv', csv(['E (V)', 'I (A)'], U, I)); const wf = workflow('pz-bv'); p.forms['pz-bv'] = { ...F, lim: true, couple: 'redox' };
  const q = prepareRun(p, wf), r = await storeResult(p, wf, q, await execute(wf, structuredClone(q.job)));
  const old = structuredClone(r); delete old.limit; old.inputs.version = 1; old.inputs.library = '499e6c1ce234b2659279b90aa057faf85705392a'; old.warnings = []; old.tables = []; old.values.forEach(v => { v.note = ''; if (v.name === J0) v.value = 5.42; }); old.digest = await digestOf(old); const before = JSON.stringify(old);
  for (const [x, stale] of [[r, false], [old, true]]) {
    assert.equal(isStale(p, wf, x), stale); for (const sep of [',', ';']) assert.match(resultCsv(x, stale, sep), /j₀ NOT QUALIFIED/); assert.match(JSON.parse(resultRecord(x, stale)).limit, /^j₀ not qualified/);
    const f = figureSource([{ name: 'x', figure: x.figures[0], result: x, stale }]).build({ ...newOptions(), kind: 'r0' }); assert.equal(f.errors, undefined); assert.match(f.svg, /j₀ not qualified/); assert.ok(f.notes.some(n => /^j₀ not qualified/.test(n)));
    p.results = [x]; const book = JSON.stringify(collect(p, { tech: 'piezo' }).sheets); assert.match(book, /j₀ NOT QUALIFIED/);
  }
  assert.match(asShown(old).values.find(v => v.name === J0).note, /not to be reported/); assert.equal(asShown(old).values.find(v => v.name === J0).value, 5.42); assert.equal(JSON.stringify(old), before);
  const back = (await openProject(saveProject(p))).project.results[0]; assert.equal(JSON.stringify(back), before); const plain = { ...old, inputs: { ...old.inputs, params: { ...old.inputs.params, lim: false } } }; assert.equal(asShown(plain), plain);
});
test('D and k⁰ are not given when the peaks do not follow diffusion', async () => {
  const p = newProject(), half = Array.from({ length: 201 }, (_, i) => -0.3 + 0.003 * i), E = [...half, ...half.slice(0, -1).reverse()]; for (const v of [20, 50, 100]) await add(p, 'piezo', 'cv', `${v}.csv`, csv(['E (V)', 'I (mA)'], E, E.map((e, i) => (i < 201 ? 1 : -1) * v / 1e3 * Math.exp(-((e / 0.05) ** 2)))), { rate: String(v) });
  const r = await run(p, 'pz-cv', { cfg: 'three', A: '1', n: '1', c: '1', Ru: '0', T: '25' }); assert.equal(r.errors, undefined, r.errors); near(val(r, 'Slope of log i_p against log v'), 1, 0.05); assert.equal(val(r, 'Diffusion coefficient D'), null); assert.equal(val(r, 'Rate constant k⁰'), null); assert.ok(said(r, /not that of a diffusion/));
});
test('a layer that no liquid can leave: the zero voltage is said, and nothing about its mesh is concluded from rounding', async () => {
  const base = { ...Object.fromEntries(Object.entries(demoSimForm).filter(([k]) => !/^fit_/.test(k))), rest0: '5', hold: '60', rest: '60', nz: '12', check: true, mapT: '20', q_psi: true, msteps: '8' }, shut = { d_top: false, d_bottom: false }, mesh = /finer mesh and time step|drains a layer|too coarse|One-way coupling|steps per doubling/;
  for (const id of ['sim-run', 'sim-map']) { const r = await run(newProject(), id, { ...base, ...shut }); assert.equal(r.errors, undefined, r.errors); assert.ok(said(r, /Nothing moves in this cell/)); assert.ok(!said(r, mesh), r.warnings.join('\n')); if (id === 'sim-run') assert.equal(val(r, 'Largest change with the finer mesh'), null); }
  const open = await run(newProject(), 'sim-run', base); assert.ok(said(open, /changes by up to \d+ %/) && said(open, /drains a layer/) && said(open, /One-way coupling/)); assert.ok(!said(open, /Nothing moves/));
});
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
