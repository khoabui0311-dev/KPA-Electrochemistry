import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
import { suggestMapping, readColumns } from '../src/suite/columns.mjs';
import { prepareRun, storeResult, isStale } from '../src/suite/workflow.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { parseRanges, ranges } from '../src/suite/studio.mjs';
import { removeDataset } from '../src/suite/datasets.mjs';

const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol * Math.max(1e-300, Math.abs(b)), `${m || ''} ${a} vs ${b}`);
const g = e => 0.5 * Math.exp(-(((e - 0.4) / 0.08) ** 2)), RATES = [2, 5, 10, 20, 50, 100];
/* independent of the demo: down sweep first, tab separated, amperes per cm² etc. are chosen by the caller */
const cv = (v, i = (e, s) => s * (0.02 * v + g(e) * Math.sqrt(v)), cycles = 2, head = ['Potential (mV)', 'I/uA'], fe = 1000, fi = 1000) => { const E = [], I = []; for (let c = 0; c < cycles; c++) for (const s of [1, -1]) for (let k = 0; k < 400; k++) { const e = s > 0 ? 0.002 * k : 0.8 - 0.002 * k; E.push(e * fe); I.push(i(e, s) * fi); } E.push(0); I.push(i(0, -1) * fi); return csv(head, E, I); };
const series = async (form, make = cv, meta = v => ({ rate: String(v) })) => { const p = newProject(); for (const v of RATES) await add(p, 'cv', 'cv', `s${v}.csv`, make(v), meta(v)); return p; };

test('columns: units from the header, bad rows kept with their line, a contradicting unit is asked', () => {
  const t = 'E (mV);I [µA cm-2]\n100;1,5\n200;x\n300;2,5\n', m = suggestMapping(t, 'cv'), r = readColumns(t, m);
  assert.ok(r.ready); assert.equal(r.basis.I, 'A/cm²'); near(r.cols.E[0], 0.1, 1e-12); near(r.cols.I[2], 2.5e-6, 1e-12); assert.deepEqual(r.line, [2, 3, 4]); assert.equal(r.reason[1], 'invalid_numeric_token'); assert.ok(Number.isNaN(r.cols.E[1]));
  m.cols.I.unit = 'mA'; assert.equal(readColumns(t, m).ready, false); m.ack.push('I:1:mA'); assert.ok(readColumns(t, m).ready);
  const u = suggestMapping('E,I\n0.1,1\n0.2,2\n', 'cv'); assert.match(readColumns('E,I\n0.1,1\n0.2,2\n', u).problems[0].text, /does not say/);
});
test('ranges of lines', () => { assert.deepEqual(parseRanges('2 5-7', [2, 3, 5, 6, 7]).v, [2, 5, 6, 7]); assert.ok(parseRanges('9', [2]).bad); assert.equal(ranges([2, 5, 6, 7]), '2 5-7'); });
test('Dunn: k1, k2, b and shares of a known series, in mV and µA', async () => {
  const p = await series(), r = await run(p, 'cv-dunn', { eMin: '0.1', eMax: '0.7' });
  assert.equal(r.errors, undefined, r.errors); const E = col(r, 'Fit at every potential', 'E (V)'), k1 = col(r, 'Fit at every potential', 'k₁ up'), k2 = col(r, 'Fit at every potential', 'k₂ up'), j = E.findIndex(e => Math.abs(e - 0.4) < 1e-6);
  near(k1[j], 0.02, 1e-6); near(k2[j], 0.5, 1e-3); const dE = E.at(-1) - E[0]; col(r, 'Contributions', 'Surface part').forEach((a, i) => near(a, 2 * 0.02 * RATES[i] * dE, 1e-6));
  near(val(await run(p, 'cv-trasatti', { eMin: '0.1', eMax: '0.7' }), 'Outer charge q*_outer'), 1000 * 0.02 * dE, 1e-6);
});
test('a missing scan rate is asked for, never guessed; two different bases are refused', async () => {
  const p = await series({}, cv, () => ({})), r = await run(p, 'cv-dunn'); assert.equal(r.errors.length, 6); assert.match(r.errors[0], /Scan rate/);
  const q = await series(); await add(q, 'cv', 'cv', 'd.csv', cv(200, undefined, 2, ['E (V)', 'j (mA/cm2)'], 1, 1), { rate: '200' }); assert.match((await run(q, 'cv-dunn')).errors[0], /different bases/);
});
test('kinetics: a surface film gives E0, coverage and b = 1, for both sign conventions; density with area is refused', async () => {
  const F = 96485.332, f = F / (8.314462618 * 298.15), G = 1e-9, ip = (e, v) => { const x = Math.exp(f * (e - 0.4)); return F * f * (v / 1000) * G * x / (1 + x) ** 2; };
  for (const sg of [1, -1]) {
    const p = await series({}, v => cv(v, (e, s) => sg * s * ip(e, v), 2, ['E (V)', 'I (A)'], 1, 1)), r = await run(p, 'cv-kinetics', { def: 'base', system: 'film', model: 'surf', A: '1' });
    assert.equal(r.errors, undefined, r.errors); near(val(r, 'b-value of the peak currents'), 1, 1e-3); near(val(r, 'Γ from the charge'), G, 0.02); near(val(r, 'E⁰′'), 0.4, 1e-3); assert.equal(val(r, 'Sign convention'), sg > 0 ? 'oxidation positive' : 'oxidation negative');
  }
  const q = await series({}, v => cv(v, undefined, 2, ['E (V)', 'j (mA/cm2)'], 1, 1)); assert.match((await run(q, 'cv-kinetics', { def: 'base', system: 'solution', model: 'rev', A: '0.5' })).errors[0], /divided twice/);
});
test('capacitance of an ideal capacitor, per mass and for a two-electrode cell; also for one curve', async () => {
  const p = newProject(); await add(p, 'cv', 'cv', 'c.csv', cv(10, (e, s) => s * 1, 2, ['E (V)', 'I (mA)'], 1, 1), { rate: '10' });   // 1 mA at 10 mV/s: 0.1 F
  let r = await run(p, 'cv-storage', { setup: '3E', per: 'mass', mass: '2', eMin: '0.1', eMax: '0.7' }); assert.equal(r.errors, undefined, r.errors); near(col(r, 'Storage', 'Capacitance')[0], 50, 1e-6);
  r = await run(p, 'cv-storage', { setup: '2E', scope: 'both' }); near(col(r, 'Storage', 'Capacitance of one')[0], 200, 1e-6); const dU = val(r, 'Potential window ΔU'); near(col(r, 'Storage', 'Energy')[0], 0.5 * 50 * dU * dU / 3.6, 1e-6);
  assert.match((await run(p, 'cv-storage', { mass: '' })).errors[0], /active mass/);
});
test('peaks: positions, separation, cycle identity and an incomplete last sweep', async () => {
  const shift = 0.03, peak = (e, c) => Math.exp(-(((e - c) / 0.05) ** 2)), p = newProject(), full = cv(50, (e, s) => (s > 0 ? peak(e, 0.4 + shift) : -0.5 * peak(e, 0.4 - shift)), 3, ['E (V)', 'I (mA)'], 1, 1).trimEnd().split('\n');
  await add(p, 'cv', 'cv', 'p.csv', full.slice(0, 1 + 800 * 2 + 150).join('\n'), { rate: '50' }); const r = await run(p, 'cv-cycles', { def: 'top', base: 'none' });
  assert.equal(col(r, 'Cycles and peaks', 'Cycle').length, 2); for (const x of col(r, 'Cycles and peaks', 'ΔE_p')) near(x, 60, 0.02); near(col(r, 'Cycles and peaks', 'i_pa / i_pc')[0], 2, 1e-3); assert.match(r.warnings.join(), /incomplete sweep/);
});
test('project: v3 round trip keeps results and state; old results become out of date; changed results are refused', async () => {
  const p = await series(), wf = workflow('cv-dunn'), r = await run(p, 'cv-dunn'); await storeResult(p, wf, r.prepared, (({ prepared, ...x }) => x)(r));
  assert.equal(isStale(p, wf, p.results[0]), false);
  const text = saveProject(p), q = (await openProject(text)).project; assert.deepEqual(JSON.parse(JSON.stringify(q.results)), JSON.parse(JSON.stringify(p.results))); assert.equal(isStale(q, wf, q.results[0]), false); assert.equal(saveProject(q, {}, new Date(0)), saveProject(p, {}, new Date(0)));
  q.datasets[0].meta.rate = '3'; assert.equal(isStale(q, wf, q.results[0]), true);
  const bad = JSON.parse(text); bad.results[0].values[2].value = 0.5; await assert.rejects(openProject(JSON.stringify(bad)), /changed outside the app/);
  p.forms['cv-dunn'].r2 = '0.9'; assert.equal(isStale(p, wf, p.results[0]), true); assert.ok(prepareRun(p, wf).job); removeDataset(p, p.datasets[0].id); assert.equal(p.files.length, 5);
});
test('project files of versions 1 and 2 (EIS only) open unchanged', async () => {
  const p = newProject(); p.name = 'old';
  for (const version of [1, 2]) { const d = JSON.parse(saveProject(p)); d.version = version; for (const k of ['datasets', 'forms', 'results']) delete d[k]; const { project: q, notes } = await openProject(JSON.stringify(d)); assert.deepEqual([q.datasets, q.results, q.forms, notes], [[], [], {}, []]); }
});
