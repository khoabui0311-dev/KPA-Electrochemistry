// What a batch will give before it runs, the mark for reporting. The
// expected numbers are written out from the formulas here, not taken from the tools under test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest, decodeBytes } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate } from '../src/analysis.mjs';
import { setCircuit, fitNow, fitConductivity } from '../src/fit.mjs';
import { foresee, tally } from '../src/batch.mjs';
import { mark, unmark, markOf } from '../src/reporting.mjs';
import { resultsOf, resultsCsv } from '../src/results.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { freqs, csv } from './synthetic.mjs';

const near = (a, b, tol, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} vs ${b}`);
/* Rs + arcs (R parallel C) + blocking electrode C */
const cell = (Rs, arcs) => f => { const w = 2 * Math.PI * f; let re = Rs, im = -1 / (w * 1e-4); for (const [R, C] of arcs) { const x = w * R * C; re += R / (1 + x * x); im -= R * x / (1 + x * x); } return [re, im]; };
const ONE = 'R1-p(R2,C1)-C2', TWO = 'R1-p(R2,C1)-p(R3,C2)-C3';
async function three() {
  const p = newProject();
  for (const [n, a] of [['one', [[100, 1e-9]]], ['two', [[80, 1e-9], [400, 1e-6]]], ['bare', [[200, 1e-9]]]]) {
    const bytes = new TextEncoder().encode(csv(freqs(1e7, 1, 8), cell(5, a)));
    await addImport(p, { name: `${n}.csv`, bytes, source: 'file', settings: suggest(decodeBytes(`${n}.csv`, bytes)) });
  }
  const [a, b, c] = p.spectra, fit = (x, circuit, use) => { setCircuit(x.fit, circuit); x.fit.use = use; if (use[0] === 'R3') x.fit.place = { ...x.fit.place, R3: 'low' }; };
  Object.assign(a.analysis.geometry, { kind: 'through', thick: '50', area: '1', dArea: '2' }); Object.assign(b.analysis.geometry, { kind: 'through', thick: '100', area: '2' });
  fit(a, ONE, ['R2']); fit(b, ONE, ['R1']); fit(c, ONE, ['R2']); setCircuit(b.fit, 'R1-p(R2,C1)-C2');
  for (const x of [a, c]) x.fitResult = fitNow(p, x).result;
  return { p, a, b, c };
}
const entry = (p, x, source) => resultsOf(p, x).find(o => o.source === source);

test('a batch is foreseen by the calculation itself, stores nothing, and changes no setting', async () => {
  const { p, a, b, c } = await three(), before = JSON.stringify(p);
  for (const x of [a, b, c]) for (const s of ['graph', 'fit']) foresee(p, x, s);
  assert.equal(JSON.stringify(p), before);
  const A = foresee(p, a, 'fit'), B = foresee(p, b, 'fit'), C = foresee(p, c, 'fit');
  assert.deepEqual([A.R.ok, A.sigma.ok, A.u.ok], [true, true, true]); assert.equal(A.from, `R2 of ${ONE}`); near(A.r.R, 100, 1e-3); near(A.r.sigma, 50e-4 / 100, 1e-9);   // σ = L / (R A)
  assert.deepEqual([B.R.ok, B.sigma.ok], [false, false]); assert.match(B.R.text, /Fit the circuit first/);
  assert.deepEqual([C.R.ok, C.sigma.ok], [true, false]); assert.match(C.sigma.text, /geometry/); assert.equal(C.r.sigma, null);
  const list = [['one', A], ['two', B], ['bare', C]].map(([name, see]) => ({ name, see }));
  assert.equal(tally(list), 'R and σ: 1. R only, no σ: 1 (bare). Nothing: 1 (two).');
  for (const [x, s, see] of [[a, 'fit', A], [c, 'fit', C]]) assert.equal(fitConductivity(p, x).result.R, see.r.R, s);
  assert.equal(foresee(p, a, 'graph').r.R, calculate(p, a).result.R);
});
test('different circuits: each sample keeps its own ticked resistor; none ticked or a changed circuit gives nothing', async () => {
  const { p, a, b } = await three();
  setCircuit(b.fit, TWO); b.fit.use = ['R3']; b.fitResult = fitNow(p, b).result;
  const open = foresee(p, b, 'fit'); assert.equal(open.R.ok, false, 'arcs that can change places need the user\'s statement'); assert.match(open.R.text, /change places/);
  const R3 = b.fitResult.params.find(q => q.key === 'R3').value, R2 = b.fitResult.params.find(q => q.key === 'R2').value; near(R2 + R3, 480, 0.01);
  b.fit.use = ['R2', 'R3']; b.fitResult = fitNow(p, b).result; const sum = foresee(p, b, 'fit'); assert.equal(sum.from, `R2 + R3 of ${TWO}`); near(sum.r.R, 480, 0.01); near(sum.r.sigma, 100e-4 / (480 * 2), 1e-9);
  assert.equal(foresee(p, a, 'fit').from, `R2 of ${ONE}`);
  b.fit.use = []; b.fitResult = fitNow(p, b).result; assert.equal(foresee(p, b, 'fit').R.ok, false);
  setCircuit(a.fit, 'R1-p(R2,CPE1)-C2'); const old = foresee(p, a, 'fit'); assert.equal(old.R.ok, false, 'a fit of an earlier circuit is not used');
});
test('mark for reporting: only by the user, one per sample, lost with its source, kept in the file', async () => {
  const { p, a } = await three(); a.result = calculate(p, a).result; a.fitSigma = fitConductivity(p, a).result;
  const plain = resultsCsv(p); assert.equal(a.report, undefined); assert.doesNotMatch(plain, /reporting/i);
  assert.equal(resultsOf(p, a).filter(o => !o.stale).length, 2);
  assert.ok(mark(p, a, entry(p, a, 'fit'))); assert.ok(markOf(p, a, entry(p, a, 'fit')).ok); assert.equal(markOf(p, a, entry(p, a, 'graph')), null);
  const marked = resultsCsv(p).trim().split(/\r?\n/), lines = plain.trim().split(/\r?\n/); lines.forEach((l, i) => assert.ok(marked[i].startsWith(l), `line ${i + 1}: only a column at the end is added`));
  const now = new Date(0), text = saveProject(p, {}, now), q = await openProject(text), x = q.project.spectra[0];
  assert.deepEqual(q.notes, []); assert.ok(markOf(q.project, x, entry(q.project, x, 'fit')).ok); assert.equal(saveProject(q.project, {}, now), text);
  // its source changes
  a.analysis.geometry.thick = '60'; assert.match(markOf(p, a, entry(p, a, 'fit')).why, /out of date/); assert.equal(mark(p, a, entry(p, a, 'fit')), false); assert.match(resultsCsv(p), /NO LONGER VALID/);
  assert.match((await openProject(saveProject(p))).notes.join(), /mark/i);
  a.fitSigma = { ...fitConductivity(p, a).result, computedAt: '2030-01-01T00:00:00.000Z' }; assert.match(markOf(p, a, entry(p, a, 'fit')).why, /calculated again/);
  a.result = calculate(p, a).result; assert.ok(mark(p, a, entry(p, a, 'graph'))); assert.equal(markOf(p, a, entry(p, a, 'fit')), null); unmark(a); assert.equal('report' in a, false);
});
test('a mark in a file that was moved to another result or cannot be read does not hold', async () => {
  const { p, a } = await three(); a.result = calculate(p, a).result; a.fitSigma = fitConductivity(p, a).result; mark(p, a, entry(p, a, 'fit'));
  const d = JSON.parse(saveProject(p)); d.spectra[0].report.source = 'graph'; let q = await openProject(JSON.stringify(d)); const x = q.project.spectra[0]; assert.equal(markOf(q.project, x, entry(q.project, x, 'graph')).ok, false); assert.ok(q.notes.length);
  d.spectra[0].report = { source: 'best' }; q = await openProject(JSON.stringify(d)); assert.equal(q.project.spectra[0].report, undefined); assert.ok(q.notes.length);
});
