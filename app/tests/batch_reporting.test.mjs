// What a batch will give before it runs, the mark for reporting, and the CV peaks against closed-form references. The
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
import { add, run, col, csv as table } from './suite_util.mjs';
import { panelsOf } from '../src/suite/output.mjs';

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

/* i = m E + exp(−((E − 0.45) / 0.05)²) up; the straight background is exactly the baseline, the height above it is exactly 1 at 0.45 V */
const C = 0.45, W = 0.05, bell = (e, c = C) => Math.exp(-(((e - c) / W) ** 2));
async function peaks(m, form = {}, step = 0.002) {
  const E = [], I = [], up = e => m * e + bell(e), dn = e => -m * (0.8 - e) - 0.8 * bell(e, 0.38);
  for (let c = 0; c < 2; c++) for (const d of [1, -1]) for (let k = 0; k < 0.8 / step - 1e-9; k++) { const e = d > 0 ? step * k : 0.8 - step * k; E.push(e); I.push(d > 0 ? up(e) : dn(e)); } E.push(0); I.push(dn(0));
  const p = newProject(); await add(p, 'cv', 'cv', 'p.csv', table(['E (V)', 'I (mA)'], E, I), { rate: '50' });
  const r = await run(p, 'cv-cycles', form), T = 'Cycles and peaks'; assert.equal(r.errors, undefined, String(r.errors));
  const s = r.figures[0].panels[0].series.at(-1); return { r, s, up, E: col(r, T, 'E_pa')[1], i: col(r, T, 'i_pa')[1], Ec: col(r, T, 'E_pc')[1], ic: col(r, T, 'i_pc')[1], dE: col(r, T, 'ΔE_p')[1] };
}
/* top of the measured curve: m = 2 (E − c)/w² · exp(…), solved by bisection on the falling side near the top */
const top = m => { let a = C, b = C + W / Math.SQRT2; for (let k = 0; k < 80; k++) { const e = (a + b) / 2; if (m - 2 * (e - C) / W ** 2 * bell(e) > 0) a = e; else b = e; } return (a + b) / 2; };
test('CV peaks on a flat background: position, height and marker agree with the formula', async () => {
  const { r, s, E, i, up } = await peaks(0); near(E, 0.45, 2e-5); near(i, 1, 1e-4);
  const drawn = panelsOf(r.figures[0]).flatMap(p => p.series).filter(q => /peaks/.test(q.name)); assert.equal(drawn.length, 1); assert.equal(drawn[0].markers, true, 'the marker is drawn'); assert.notEqual(drawn[0].line, true);
  assert.equal(s.x.length, 4); near(s.y[2], up(s.x[2]), 1e-4, 'the marker lies on the curve');
});
// Recorded as it is, not as it should be: which of the two potentials is E_p is a decision for the owner of the method.
test('CV peaks on a sloping background: "found" gives the top of the curve near by, "by hand" the largest height above the baseline', async () => {
  for (const m of [2, 5, 8, 12]) {
    const f = await peaks(m), h = await peaks(m, { peaks: 'hand', Ea: '0.45', Ec: '0.38' });
    near(f.E, top(m), 1e-3, `slope ${m}: top of the curve, to half the 2 mV between the points`); near(f.i, bell(f.E), 1e-3, `slope ${m}: height at that potential`); near(f.s.y[2], m * f.E + f.i, 2e-3, 'marker = baseline + i_p');
    near(h.E, 0.45, 1e-3, `slope ${m}: largest height above the baseline`); near(h.i, 1, 1e-3);
  }
  assert.ok(top(12) - 0.45 > 0.016, 'the two definitions differ by 16 mV here');
  const far = await peaks(18); assert.ok(far.E < 0.451, 'where no top is near, the largest height is given: the position jumps back');
});
test('CV baseline: the first tenth of the searched range; a range that starts on the peak lowers i_p', async () => {
  near((await peaks(0, { lo: '0.35', hi: '0.6' })).i, 0.651, 2e-3); near((await peaks(0, { lo: '0.1', hi: '0.7' })).i, 1, 1e-3);
});
// Recorded as it is: both are listed in PLAN.md for the owner of the method.
test('CV on a slope of 12: one cycle can mix both definitions of E_p, and the spacing of the points decides which one is used', async () => {
  const a = await peaks(12), b = await peaks(12, {}, 0.0005);                              // true heights 1 at 0.45 V and 0.8 at 0.38 V, 70 mV apart
  near(a.E, 0.466, 2e-3); near(a.Ec, 0.380, 1e-3); near(a.ic, 0.8, 2e-3); near(a.dE, 86, 1.5);
  near(b.E, 0.467, 2e-3); near(b.Ec, 0.357, 1e-3); near(b.ic, 0.644, 3e-3); near(b.dE, 110, 1.5);
});
/* n cycles of 80 points, the peak falls from 1 to a half: every cycle has its own height */
async function many(n, form = {}) {
  const E = [], I = [], h = k => 1 - 0.5 * k / n;
  for (let k = 0; k < n; k++) for (const d of [1, -1]) for (let j = 0; j < 40; j++) { const e = d > 0 ? 0.02 * j : 0.8 - 0.02 * j; E.push(e); I.push(d > 0 ? 0.1 + h(k) * bell(e, 0.46) : -0.1 - 0.8 * h(k) * bell(e, 0.38)); } E.push(0); I.push(-0.1);
  const p = newProject(); await add(p, 'cv', 'cv', 'm.csv', table(['E (V)', 'I (mA)'], E, I), { rate: '50' }); const r = await run(p, 'cv-cycles', form); assert.equal(r.errors, undefined, String(r.errors)); return { r, h };
}
test('CV with many cycles: the figure says how many cycles it marks, every baseline stays a line of its own, the table has all', async () => {
  for (const n of [150, 200, 201, 260, 600]) {
    const { r, h } = await many(n), list = panelsOf(r.figures[0])[0].series, base = list.find(s => /^baseline/.test(s.name)), top = list.find(s => /: peaks/.test(s.name)), k = Math.min(n, 200);
    assert.equal(col(r, 'Cycles and peaks', 'E_pa').length, n); assert.equal(top.points.length, 2 * k, `${n}: two peaks of each drawn cycle`); assert.equal(top.markers, true);
    assert.equal(base.points.length, 6 * k); assert.equal(base.points.filter(q => q.breakBefore).length, 2 * k - 1, `${n}: the lines are not joined`);
    for (const s of [base, top]) assert.equal(s.name.includes(`(200 of ${n} cycles)`), n > 200, s.name); assert.equal(r.warnings.some(w => w.includes(`200 of ${n} cycles`)), n > 200);
    // first and last cycle are among the drawn ones; each marker is the peak of the table on its own baseline
    near(top.points[0].y, 0.1 + h(0), 2e-3); near(top.points.at(-2).y, 0.1 + h(n - 1), 2e-3); near(top.points[0].x, col(r, 'Cycles and peaks', 'E_pa')[0], 1e-6);
    for (let j = 0; j < base.points.length; j += 3) { assert.ok(base.points[j + 1].x === base.points[j + 2].x); assert.ok(top.points.some(q => q.x === base.points[j + 2].x && q.y === base.points[j + 2].y)); }
  }
});
test('CV with many cycles: a curve with too few points per cycle is said to have lost its shape; a line saved without its gaps is not drawn', async () => {
  const few = (await many(20)).r, lots = (await many(100)).r; assert.doesNotMatch(few.warnings.join(), /measured shape/); assert.match(lots.warnings.join(), /about 20 points of each cycle/); assert.equal(lots.thinned, true);
  const old = structuredClone(few.figures[0]), s = old.panels[0].series.find(q => q.gaps); s.x = Array.from({ length: 1600 }, (_, k) => k % 7); s.y = s.x.map((v, k) => (k === 1599 ? null : v));
  const shown = panelsOf(old)[0].series.find(q => /not drawn/.test(q.name)); assert.equal(shown.points.length, 0);
});
