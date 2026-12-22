import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { suggest } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate, isStale, typed } from '../src/analysis.mjs';
import { LIBRARY_COMMIT } from '../src/version.mjs';
import { freqs, blocking, arc, csv } from './synthetic.mjs';

async function sample(text, analysis = {}, geometry = {}) {
  const p = newProject(), [x] = await addImport(p, { name: 's.csv', bytes: new TextEncoder().encode(text), source: 'file', settings: suggest(text) });
  Object.assign(x.analysis, analysis); Object.assign(x.analysis.geometry, geometry);
  return { p, x, run: () => calculate(p, x) };
}
const rel = (a, b, tol) => assert.ok(Math.abs(a / b - 1) <= tol, `${a} vs ${b}`);
const through = { kind: 'through', thick: '50', area: '2' };
const BLOCK = csv(freqs(1e5, 1, 8), blocking(25, 1e-3)), ARC = csv(freqs(1e7, 10, 10), arc(5, 100, 1e-8, 1e-4));

test('the recorded Library commit is the locked one', () => {
  assert.equal(LIBRARY_COMMIT, JSON.parse(readFileSync(new URL('../../library.lock.json', import.meta.url), 'utf8')).commit);
});
test('known answers: R and σ from closed-form spectra', async () => {
  const hf = (await (await sample(BLOCK, { method: 'hf' }, through)).run()).result;
  rel(hf.R, 25, 1e-9); assert.equal(hf.kind, 'graphical estimate');
  rel(hf.sigma, 50e-4 / (25 * 2), 1e-9);                       // 1e-4 S/cm
  rel(hf.sigmaSm, 1e-2, 1e-9);                                 // the same in S/m
  const auto = (await sample(BLOCK, {}, through)).run().result;
  rel(auto.R, 25, 1e-6); assert.equal(auto.kind, 'fitted', 'a fit inside "automatic" is shown as fitted');
  const total = (await sample(ARC, { method: 'arc' })).run().result, diam = (await sample(ARC, { method: 'arc', take: 'diam' })).run().result;
  rel(total.R, 105, 1e-3); rel(diam.R, 100, 1e-3); assert.equal(diam.quantity, 'diam');
  rel((await sample(csv(freqs(1e6, 1, 8), blocking(25, 1e-3, 1e-6)), { method: 'hf' })).run().result.R, 25, 1e-6);   // cable inductance
});
test('known answers: repository cases D01, D02, and the geometry part of D03', async () => {
  const cases = JSON.parse(readFileSync(new URL('../../fixtures/synthetic/eis_known_answers.json', import.meta.url), 'utf8')).cases;
  const get = id => cases.find(c => c.id === id), typedR = { method: 'manual', manualR: '100' };
  const d1 = (await sample(BLOCK, typedR, { kind: 'through', thick: '100', area: '1' })).run().result, d2 = (await sample(BLOCK, typedR, { kind: 'in', thick: '100', gap: '1', width: '1' })).run().result;
  for (const [r, id] of [[d1, 'D01'], [d2, 'D02']]) { rel(r.sigma, get(id).expects.sigma_S_per_cm, 1e-12); rel(r.sigmaSm, get(id).expects.sigma_S_per_m, 1e-12); assert.equal(r.kind, 'typed value'); assert.equal(r.uRel, null); }
  const u = (await sample(BLOCK, typedR, { kind: 'through', thick: '100', area: '1', dThick: '2', dArea: '4' })).run().result;
  rel(u.uRel, Math.hypot(0.02, 0.04), 1e-12);
});
test('an answer to another question is refused or flagged', async () => {
  // a full arc without a low-frequency line: the tool would return R_s = 5 instead of 105
  const bare = csv(freqs(1e6, 1, 10), arc(5, 100, 1e-6));
  assert.match((await sample(bare, { method: 'arc' })).run().errors[0], /No complete arc/);
  assert.equal((await sample(bare)).run().result.flagged, true);
  const hf = (await sample(ARC, { method: 'hf' })).run().result;
  rel(hf.R, 5, 1e-3); assert.equal(hf.flagged, true); assert.match(hf.warnings.join(), /series resistance/);
  assert.equal((await sample(csv([100, 10, 1], () => [100, 0]), { method: 'hf' })).run().result.flagged, true, 'last point is not an intercept');
});
test('measured point: Z′ of the selected row', async () => {
  const { x, run } = await sample(ARC, { method: 'point' });
  assert.match(run().errors[0], /Select a usable row/);
  x.analysis.pointRow = x.rows[30].rowId;
  assert.equal(run().result.R, x.rows[30].re); assert.equal(run().result.kind, 'measured point');
  x.analysis.pointRow = x.rows[60].rowId;
  assert.equal(run().result.flagged, true, 'far above the axis');
});
test('invalid input is rejected with a reason', async () => {
  const err = async (a, re) => assert.match((await sample(BLOCK, a)).run().errors.join(), re);
  await err({ method: 'manual' }, /Type a resistance/); await err({ method: 'manual', manualR: '1,5' }, /decimal point/); await err({ method: 'manual', manualR: '-3' }, /more than zero/);
  await err({ fmin: '100', fmax: '10' }, /below the highest/); await err({ fmin: '0' }, /more than zero/); await err({ fmin: '1e5', fmax: '1e6' }, /Only 1 usable point/); await err({ fmin: 'abc' }, /not a number/);
  await err({ method: 'hf', blank: '30' }, /must be more than zero/); await err({ method: 'arc', take: 'diam', blank: '1' }, /leave that field empty/);
  const sig = async (g, re) => { const r = (await sample(BLOCK, { method: 'hf' }, g)).run().result; rel(r.R, 25, 1e-9); assert.equal(r.sigma, null); assert.match(r.sigmaError, re); };
  await sig({}, /Choose the geometry/); await sig({ kind: 'through', thick: '50' }, /Missing: electrode area/); await sig({ kind: 'in', thick: '50', area: '1' }, /Missing: electrode gap, sample width/);
  await sig({ ...through, thick: '-50' }, /more than zero/); await sig({ ...through, dArea: '-1' }, /zero or more/); await sig({ ...through, dArea: '150' }, /below 100/);
  assert.match((await sample(BLOCK, { method: 'hf' }, { ...through, thick: '0.05' })).run().result.warnings.join(), /check the unit/);
  assert.equal(typed('1e400', 'x').error !== undefined, true);
});
test('results become stale when something they depend on changes, and only then', async () => {
  const { p, x, run } = await sample(BLOCK, { method: 'hf' }, through);
  x.result = run().result;
  const R = x.result.R;
  assert.equal(isStale(p, x), false);
  x.name = 'other'; x.visible = false; x.analysis.manualR = '7'; x.analysis.geometry.gap = '3';
  assert.equal(isStale(p, x), false, 'name and unused fields do not matter');
  x.analysis.geometry.thick = '60'; assert.equal(isStale(p, x), true);
  assert.equal(x.result.R, R); rel(x.result.sigma, 1e-4, 1e-9);
  x.analysis.geometry.thick = '50'; assert.equal(isStale(p, x), false);
  p.imports[0].settings.im.sign = 'neg'; assert.equal(isStale(p, x), true);
});
