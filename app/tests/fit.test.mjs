import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate, isStale } from '../src/analysis.mjs';
import { PRESETS, readCircuit, setCircuit, newFit, fitNow, prepare, curve, residuals, isFitStale, fitConductivity, isSigmaStale } from '../src/fit.mjs';
import { layout } from '../src/topology.mjs';
import { freqs, arc, csv } from './synthetic.mjs';

const w = f => 2 * Math.PI * f, rel = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`);
const add = (...z) => f => z.map(g => g(f)).reduce((a, b) => [a[0] + b[0], a[1] + b[1]]);
const cpe = (Q, n) => f => { const m = 1 / (Q * w(f) ** n); return [m * Math.cos(n * Math.PI / 2), -m * Math.sin(n * Math.PI / 2)]; };
// R || CPE written out: 1 / (1/R + Q (jw)^n)
const rq = (R, Q, n) => f => { const a = 1 / R + Q * w(f) ** n * Math.cos(n * Math.PI / 2), b = Q * w(f) ** n * Math.sin(n * Math.PI / 2), d = a * a + b * b; return [a / d, -b / d]; };
const noisy = (z, e, seed) => { const r = () => (seed = seed * 16807 % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()); return f => { const v = z(f), m = Math.hypot(...v); return v.map(q => q + e * m * g()); }; };
const F = freqs(1e6, 1, 10), TRUE = add(() => [5, 0], rq(100, 3e-7, 0.88), cpe(1e-4, 0.9)), C = 'R1-p(R2,CPE1)-CPE2';
async function sample(text, circuit, more = {}) {
  const p = newProject(), [x] = await addImport(p, { name: 's.csv', bytes: new TextEncoder().encode(text), source: 'file', settings: suggest(text) });
  setCircuit(x.fit, circuit); Object.assign(x.fit, more);
  return { p, x, run: () => fitNow(p, x, new Date(0)) };
}
const val = (r, k) => r.params.find(q => q.key === k);

test('circuits: presets and typed text are read, bad text is refused with a reason', () => {
  for (const [t] of PRESETS) { const c = readCircuit(t); assert.equal(c.error, undefined, t); assert.equal(c.text, t); const b = layout(c.tree, new Map(c.params.map(p => [p.u, p.name]))); assert.equal(b.boxes.length, new Set(c.params.map(p => p.u)).size); assert.ok(b.boxes.every(q => q.name && q.x >= 0 && q.y >= 0 && q.x + q.w <= b.w && q.y + q.h <= b.h)); }
  for (const t of ['', 'R1-', 'p(R1)', 'X1', 'R1-p(R2,CPE1', 'R1/R2', 'r||c', 'R1-G1']) assert.match(readCircuit(t).error, /cannot be read/, t);
  assert.deepEqual(readCircuit('R1-p(R2,CPE1)-Ws1').params.map(p => [p.key, p.unit]), [['R1', 'Ω'], ['R2', 'Ω'], ['CPE1.Q', 'F s^(n−1)'], ['CPE1.n', ''], ['Ws1.R', 'Ω'], ['Ws1.τ', 's']]);
  assert.deepEqual(readCircuit('R1-p(R2,CPE1)-Ws1').resistors, ['R1', 'R2', 'Ws1']);
});
test('a changed circuit clears settings bound to element names; renumbering is reported', () => {
  const f = newFit(); setCircuit(f, C);
  f.pars.R2 = { init: '100', fix: true }; f.use = ['R2'];
  assert.equal(setCircuit(f, ` ${C} `), ''); assert.deepEqual(f.use, ['R2'], 'the same circuit keeps them');
  assert.match(setCircuit(f, 'p(R2,CPE1)-R1-CPE2'), /p\(R1,CPE1\)-R2-CPE2.*cleared/); assert.deepEqual([f.pars, f.use], [{}, []]);
  f.use = ['R1']; assert.match(setCircuit(f, 'R1-p('), /cannot be read/); assert.deepEqual(f.use, []);
});
test('known answers: R, R || C, R-CPE and an arc with electrode line', async () => {
  const cases = [['R1', () => [100, 0], { R1: 100 }], ['p(R1,C1)', arc(0, 100, 1e-6), { R1: 100, C1: 1e-6 }], ['R1-CPE1', add(() => [25, 0], cpe(1e-5, 0.8)), { R1: 25, 'CPE1.Q': 1e-5, 'CPE1.n': 0.8 }], [C, TRUE, { R1: 5, R2: 100, 'CPE1.Q': 3e-7, 'CPE1.n': 0.88, 'CPE2.Q': 1e-4, 'CPE2.n': 0.9 }]];
  for (const [c, z, want] of cases) {
    const { x, run } = await sample(csv(F, z), c, { use: ['R1'] }), r = run().result;
    for (const [k, v] of Object.entries(want)) rel(val(r, k).value, v, 1e-6, `${c} ${k}`);
    assert.ok(r.search.ok && r.quality.ok && r.ident.ok && !r.flagged, c); assert.equal(r.R, val(r, 'R1').value);
    for (const q of curve(r)) { const t = z(q.f); assert.ok(Math.hypot(q.re - t[0], q.im - t[1]) < 1e-5 * Math.hypot(...t)); }
    assert.ok(residuals(r, x).every(q => Math.abs(q.re) < 1e-4 && Math.abs(q.im) < 1e-4));
  }
});
test('noise: the true values lie within the stated errors about as often as they should', async () => {
  const N = 40, hit = { R1: 0, R2: 0 };
  for (let k = 1; k <= N; k++) { const r = (await sample(csv(F, noisy(TRUE, 0.01, k * 7919)), C)).run().result; for (const [n, v] of [['R1', 5], ['R2', 100]]) if (Math.abs(val(r, n).value - v) <= 2 * val(r, n).se) hit[n]++; }
  for (const n of Object.keys(hit)) assert.ok(hit[n] >= 33, `${n}: ${hit[n]} of ${N} within 2 standard errors`);
});
test('three separate verdicts: search, match, identifiability', async () => {
  const wrong = (await sample(csv(F, TRUE), 'R1-CPE1')).run().result;
  assert.equal(wrong.quality.ok, false); assert.equal(wrong.flagged, true);
  const two = (await sample(csv(F, TRUE), 'R1-R2-p(R3,CPE1)-CPE2', { use: ['R1'] })).run().result;
  assert.equal(two.quality.ok, true, 'the curve matches'); assert.equal(two.ident.ok, false, 'but R1 and R2 cannot be told apart'); assert.equal(two.Rse, null); assert.match(two.ident.notes.join(), /R1 is not determined/);
  const sum = (await sample(csv(F, TRUE), 'R1-R2-p(R3,CPE1)-CPE2', { use: ['R1', 'R2'] })).run().result; rel(sum.R, 5, 1e-6); assert.notEqual(sum.Rse, null, 'their sum is determined');
  const cut = (await sample(csv(freqs(1e6, 2e5, 10), noisy(arc(5, 100, 1.6e-7), 0.01, 5)), 'R1-p(R2,C1)', { use: ['R2'] })).run().result;
  assert.equal(cut.ident.ok, false, 'a small piece of an arc does not give its diameter');
});
test('fixed values, starting values and invalid input', async () => {
  const text = csv(F, TRUE);
  const fix = (await sample(text, C, { pars: { R1: { init: '5', fix: true } } })).run().result; assert.equal(val(fix, 'R1').value, 5); assert.equal(val(fix, 'R1').se, null); assert.equal(val(fix, 'R1').fixed, true); rel(val(fix, 'R2').value, 100, 1e-6);
  const wrongFix = (await sample(text, C, { pars: { R2: { init: '50', fix: true } } })).run().result; assert.equal(val(wrongFix, 'R2').value, 50); assert.equal(wrongFix.quality.ok, false);
  for (const pars of [{ R1: { init: '500' } }, { R1: { init: '0.01' }, R2: { init: '1' }, 'CPE1.Q': { init: '1e-3' } }]) rel(val((await sample(text, C, { pars })).run().result, 'R2').value, 100, 1e-4, 'other starting values');
  const allFixed = (await sample(csv(F, arc(5, 100, 1e-7)), 'R1-p(R2,C1)', { use: ['R2'], pars: { R1: { init: '5', fix: true }, R2: { init: '100', fix: true }, C1: { init: '1e-7', fix: true } } })).run().result;
  assert.equal(allFixed.search.evaluated, true); assert.ok(allFixed.chi < 1e-12);
  const err = async (c, more, re, t = text) => assert.match((await sample(t, c, more)).run().errors.join(), re);
  await err('', {}, /Choose or type/); await err('R1-', {}, /cannot be read/); await err(C, { pars: { R1: { init: '', fix: true } } }, /type its value/); await err(C, { pars: { R1: { init: '-2' } } }, /more than zero/);
  await err(C, { pars: { 'CPE1.n': { init: '1.2' } } }, /at most 1/); await err(C, { fmin: '1e5', fmax: '1e4' }, /below the highest/); await err(C, { fmin: '3e5' }, /too few/);
  const nyq = 'Re/Ohm,Im/Ohm\n1,-1\n2,-2\n3,-3\n4,-4\n', s = suggest(nyq); s.nyquistOnly = true; const p = newProject(), [x] = await addImport(p, { name: 'n.csv', bytes: new TextEncoder().encode(nyq), source: 'file', settings: s }); setCircuit(x.fit, 'R1');
  assert.match(fitNow(p, x).errors.join(), /no frequencies/);
});
test('window and left-out rows are recorded and used', async () => {
  const lines = csv(F, TRUE).trim().split('\n'); lines[20] = lines[20].replace(/,([^,]+),/, ',9999,');   // one wild point
  const { x, run } = await sample(lines.join('\n'), C); assert.equal(run().result.quality.ok, false);
  x.fit.exclude = [x.rows[19].rowId]; x.fit.fmin = '10';
  const r = run().result; rel(val(r, 'R2').value, 100, 1e-5); assert.equal(r.rows.includes(x.rows[19].rowId), false); assert.equal(r.rows.length, 50); rel(r.window.fLow, 10, 1e-9);
});
test('conductivity needs an explicit choice of resistors; graphical and fitted results stay apart', async () => {
  const { p, x, run } = await sample(csv(F, TRUE), C);
  Object.assign(x.analysis.geometry, { kind: 'through', thick: '50', area: '2', dArea: '3' }); x.analysis.method = 'arc';
  x.result = calculate(p, x).result; const before = structuredClone(x.result);
  x.fitResult = run().result; assert.equal(x.fitResult.R, null); assert.match(fitConductivity(p, x).errors[0], /Tick which resistor/);
  x.fit.use = ['R2']; assert.match(fitConductivity(p, x).errors[0], /out of date/);
  x.fitResult = run().result; x.fitSigma = fitConductivity(p, x).result;
  rel(x.fitSigma.R, 100, 1e-6, 'R2 only, not R1 + R2'); rel(x.fitSigma.sigma, 50e-4 / 200, 1e-6); rel(x.fitSigma.uRel, 0.03, 1e-12); assert.deepEqual(x.fitSigma.use, ['R2']);
  assert.deepEqual(x.result, before); assert.equal(isStale(p, x), false);
  assert.equal(isFitStale(p, x) || isSigmaStale(p, x), false);
  x.analysis.geometry.thick = '60'; assert.deepEqual([isFitStale(p, x), isSigmaStale(p, x), isStale(p, x)], [false, true, true]); x.analysis.geometry.thick = '50';
  x.fit.fmin = '5'; assert.deepEqual([isFitStale(p, x), isSigmaStale(p, x), isStale(p, x)], [true, true, false]); x.fit.fmin = '';
  x.fitResult = { ...run().result, computedAt: '2027-01-01T00:00:00.000Z' }; assert.equal(isSigmaStale(p, x), true, 'a new fit needs a new conductivity');
  assert.ok(prepare(p, x).job.spectrum.y.every(v => v > 0));
});
