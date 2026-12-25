// Numbers that must not look like results: j₀ of a resistor or of a transport-limited curve, D and k⁰ without diffusion, the
// mesh of a simulation in which nothing moves; and the conductivity of a temperature series that is not the one marked ★.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
import { Piezo } from '../lib/kpa_piezo.mjs';
import { demoSimForm } from '../src/suite/simulation.mjs';
import { addImport } from '../src/project.mjs';
import { suggest } from '../src/importer.mjs';
import { calculate } from '../src/analysis.mjs';
import { setCircuit, fitNow, fitConductivity } from '../src/fit.mjs';
import { ensureSeries, calculateSeries, isSeriesStale } from '../src/series.mjs';
import { mark, unmark } from '../src/reporting.mjs';
import { resultsOf, seriesCsv, starNote } from '../src/results.mjs';
import { buildFigure, newOptions } from '../src/export_figure.mjs';

const near = (a, b, rel, m = '') => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= rel * Math.abs(b), `${m} ${a} vs ${b}`), said = (r, re) => r.warnings.some(w => re.test(w)), J0 = 'Exchange current density j₀', F = { cfg: 'three', Ae: '1', n: '1', T: '25' }, LOOSE = 'Numbers of the fit that are not results';
const rng = seed => { let a = seed; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }, gauss = u => () => Math.sqrt(-2 * Math.log(u() + 1e-300)) * Math.cos(2 * Math.PI * u());
const fit = async (U, I, form = {}) => { const p = newProject(); await add(p, 'piezo', 'iv', 'p.csv', csv(['E (V)', 'I (A)'], U, I)); const r = await run(p, 'pz-bv', { ...F, ...form }); assert.equal(r.errors, undefined, r.errors); return r; };
const cell = (o, half, n = 101) => { const nf = Piezo.FC / (Piezo.RG * 298.15), P = { cfg: 'three', Ae: 1, R: 10, Eeq: 0, i0: 1e-3, alpha: 0.5, nf, ila: Infinity, ilc: Infinity, ...o }; let prev = NaN; const U = Array.from({ length: n }, (_, i) => half * (2 * i / (n - 1) - 1)); return [U, U.map(x => (prev = Piezo.cellI(x, P, prev)))]; };
/* a resistor with the noise of the instrument: the draws in which the tool alone gives a j₀ without a warning (review of Library #68) */
function resistor(n, seed, draw) { const u = rng(seed), g = gauss(u); let R, U, I; for (let d = 0; d <= draw; d++) { R = 10 ** (3 * u()); const s = 10 ** (-2 + 1.7 * u()); U = []; I = []; for (let k = 0; k < n; k++) { const v = s * (2 * k / (n - 1) - 1); U.push(v); I.push(v / R * (1 + 0.004 * g()) + 0.001 * s / R * g()); } } return [U, I]; }

test('a resistor gives no j₀, no α and no separate resistance, with noise in which the tool alone gives them', async () => {
  for (const [n, seed, draw] of [[101, 31, 74], [249, 32, 18], [249, 32, 29]]) { const r = await fit(...resistor(n, seed, draw)); assert.equal(val(r, J0), null); assert.equal(val(r, 'Transfer coefficient α'), null); assert.equal(val(r, 'Series resistance'), null); assert.ok(said(r, /j₀ is not given: a straight line describes/)); assert.ok(col(r, LOOSE, 'j₀ of the fit')[0] > 0); assert.ok(r.values.every(v => v.se === null || v.se === undefined)); }
});
test('real kinetics keep j₀, α and R', async () => {
  const g = gauss(rng(5)), [U, I] = cell({ i0: 1e-3 }, 0.15), top = Math.max(...I.map(Math.abs)), noisy = I.map(i => i * (1 + 0.004 * g()) + 0.001 * top * g());
  for (const J of [I, noisy]) { const r = await fit(U, J); near(val(r, J0), 1, 0.05); near(val(r, 'Transfer coefficient α'), 0.5, 0.05); near(val(r, 'Series resistance'), 10, 0.05); assert.ok(!said(r, /not given/)); assert.ok(!r.tables.some(t => t.title === LOOSE)); }
});
test('driven by less than RT/nF, with α and R both fitted: only the sum is seen', async () => { const [U, I] = cell({ i0: 1e-4 }, 0.015), r = await fit(U, I); assert.equal(val(r, J0), null); const fixed = await fit(U, I, { alpha: '0.5', R: '10' }); near(val(fixed, J0), 0.1, 0.05); });
test('with a limiting current j₀ is never a result; here the fit is more than 90 % too low without a sign of it', async () => {
  const nf = Piezo.FC / (Piezo.RG * 298.15), i0 = 1 / (nf * 10 * 0.001), [U, I] = cell({ i0, ila: 0.02, ilc: 0.02 }, 0.3, 61), r = await fit(U, I, { lim: true, couple: 'redox' });
  assert.equal(val(r, J0), null); assert.ok(said(r, /j₀ is not given: a limiting current/)); assert.ok(col(r, LOOSE, 'j₀ of the fit')[0] < 0.1 * i0 * 1e3); assert.equal(r.values.find(v => v.name === J0).note, 'not determined'); assert.match(r.values.find(v => v.name === 'Limiting current density').note, /exploratory/);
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
