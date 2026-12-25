// CV peaks against closed-form curves: one definition of E_p for both peaks whatever the slope and the spacing of the points,
// refusals instead of another definition, and figures that hold whole cycles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, col, val, csv as table } from './suite_util.mjs';
import { panelsOf } from '../src/suite/output.mjs';
import { simplify } from '../src/simplify.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { prepareRun } from '../src/suite/workflow.mjs';

const near = (a, b, tol, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} vs ${b}`), T = 'Cycles and peaks', H = 'How each peak was found';
/* i = m E + exp(−((E − 0.45)/0.05)²) up, −m(0.8 − E) − 0.8 exp(−((E − 0.38)/0.05)²) down: heights 1 and 0.8 on an exactly straight background */
const W = 0.05, bell = (e, c = 0.45) => Math.exp(-(((e - c) / W) ** 2));
const curve = (m, step, sg = 1, cycles = 2) => { const E = [], I = []; for (let c = 0; c < cycles; c++) for (const d of [1, -1]) for (let k = 0; k < Math.round(0.8 / step); k++) { const e = +(d > 0 ? step * k : 0.8 - step * k).toFixed(6); E.push(e); I.push(sg * (d > 0 ? m * e + bell(e) : -m * (0.8 - e) - 0.8 * bell(e, 0.38))); } E.push(0); I.push(sg * -m * 0.8); return table(['E (V)', 'I (mA)'], E, I); };
async function peaks(m, form = {}, step = 0.002, sg = 1) {
  const p = newProject(); await add(p, 'cv', 'cv', 'p.csv', curve(m, step, sg), { rate: '50' });
  const r = await run(p, 'cv-cycles', { def: 'base', ...form }); assert.equal(r.errors, undefined, String(r.errors)); const c = n => col(r, T, n)[1];
  return { r, E: c('E_pa'), i: c('i_pa'), Ec: c('E_pc'), ic: c('i_pc'), dE: c('ΔE_p'), why: c('Remark') };
}
/* top of the measured curve by bisection: m = ±2 (E − c)/w² · h · exp(…) on the falling side near the top */
const top = (m, h = 1) => { let a = 0, b = W / Math.SQRT2; for (let k = 0; k < 80; k++) { const x = (a + b) / 2; if (m > 2 * x / W ** 2 * h * Math.exp(-((x / W) ** 2))) a = x; else b = x; } return (a + b) / 2; };
const LINE = { base: 'range', bA0: '0.05', bA1: '0.25', bC0: '0.6', bC1: '0.75' }, WIN = { lo: '0.3', hi: '0.52', own: true, loC: '0.33', hiC: '0.6' };

test('the definition is asked for, and an old automatic baseline is not taken over', async () => {
  const p = newProject(); await add(p, 'cv', 'cv', 'p.csv', curve(2, 0.004), { rate: '50' });
  assert.match((await run(p, 'cv-cycles')).errors.join(), /Choose: E_p is the/);
  assert.match((await run(p, 'cv-kinetics', { def: 'top', base: 'auto', system: 'solution', model: 'rev' })).errors.join(), /Choose: Baseline/);
  const w = workflow('cv-cycles'); p.forms['cv-cycles'] = { def: 'top' }; assert.equal(prepareRun(p, w).inputs.version, 2, 'results of the mixed definition are out of date');
});
test('height above the baseline: both true potentials and heights at every slope, spacing and sign of the current', async () => {
  for (const sg of [1, -1]) for (const m of [0, 2, 12, 18]) for (const step of [0.0005, 0.002, 0.005]) {
    const f = await peaks(m, {}, step, sg), at = `slope ${m}, ${step} V, ${sg}`; near(f.E, 0.45, step / 2 + 1e-4, at); near(f.Ec, 0.38, step / 2 + 1e-4, at); near(f.dE, 70, 1000 * step + 0.2, at); near(f.i, 1, 3e-3, at); near(f.ic, 0.8, 3e-3, at);
  }
});
test('top of the measured curve: both tops of the curve at every spacing, moved by the slope as the formula says', async () => {
  for (const m of [2, 5, 8, 12]) for (const step of [0.0005, 0.002]) {
    const f = await peaks(m, { def: 'top', ...LINE, ...WIN }, step), a = top(m), c = top(m, 0.8), at = `slope ${m}, ${step} V`;
    near(f.E, 0.45 + a, step / 2 + 2e-4, at); near(f.Ec, 0.38 - c, step / 2 + 2e-4, at); near(f.i, Math.exp(-((a / W) ** 2)), 0.03, at); near(f.ic, 0.8 * Math.exp(-((c / W) ** 2)), 0.03, at);
  }
  // the reported case: 86 mV and 110 mV for one curve, because one of the peaks changed its definition with the spacing
  const both = [await peaks(12, { def: 'top', ...LINE, ...WIN }), await peaks(12, { def: 'top', ...LINE, ...WIN }, 0.0005)]; near(both[0].dE, both[1].dE, 2.1); near(both[1].dE, 1000 * (0.07 + top(12) + top(12, 0.8)), 0.6);
});
test('no top in the range: refused with a reason, the other definition is not tried, no ΔE_p', async () => {
  const f = await peaks(18, { def: 'top' }); assert.deepEqual([f.E, f.i, f.Ec, f.dE], [null, null, null, null]); assert.match(f.why, /oxidation: the measured curve has no top.*reduction: the measured curve has no top/);
  const one = await peaks(12, { def: 'top', lo: '0.3', hi: '0.52' }); assert.ok(one.E > 0.46); assert.equal(one.dE === null, one.Ec === null, 'half a pair gives no separation');
});
test('baseline under the peak: never silent; a range that reaches the peak is refused, a good range gives the height', async () => {
  const bad = await peaks(0, { lo: '0.35', hi: '0.6' }); near(bad.i, 0.655, 5e-3); assert.ok(val(bad.r, 'Largest change of i_p with half of the baseline range') > 10); assert.match(bad.r.warnings.join(), /The baseline decides the peak.*oxidation/);
  const lim = [col(bad.r, H, 'i_p, first half')[2], col(bad.r, H, 'i_p, second half')[2]]; assert.ok(lim[0] > bad.i && lim[1] < bad.i, `${lim}`);
  const good = await peaks(0, { lo: '0.35', hi: '0.6', ...LINE }); near(good.i, 1, 1e-3); assert.ok(val(good.r, 'Largest change of i_p with half of the baseline range') < 0.1); assert.doesNotMatch(good.r.warnings.join(), /baseline decides/);
  const over = await peaks(0, { ...LINE, bA1: '0.47' }); assert.equal(over.E, null); assert.match(over.why, /baseline range reaches the peak/);
  assert.match((await peaks(0, { ...LINE, bA0: '0.2505', bA1: '0.2515' })).why, /fewer than 3 measured points/); assert.match((await peaks(0, { ...LINE, bA0: '-0.2' })).why, /outside the data/);
  const p = newProject(); await add(p, 'cv', 'cv', 'p.csv', curve(0, 0.002), { rate: '50' }); assert.match((await run(p, 'cv-cycles', { def: 'top', ...LINE, bC0: '0.8', bC1: '0.7' })).errors[0], /sweep down is empty/);
});
test('by hand: the chosen definition within the distance, the potential itself at 0 mV, no maximum is said', async () => {
  const h = { peaks: 'hand', Ea: '0.455', Ec: '0.375', ...LINE }; near((await peaks(12, h)).E, 0.45, 1.1e-3); near((await peaks(12, { ...h, def: 'top' })).E, 0.45 + top(12), 1.2e-3);
  const f = await peaks(12, { ...h, snap: '0', def: '' }); assert.equal(f.E, 0.455); assert.equal(f.Ec, 0.375); assert.equal(val(f.r, 'Definition of E_p'), 'the potential you gave');
  const no = await peaks(12, { ...h, snap: '20', Ea: '0.55' }); assert.equal(no.E, null); assert.match(no.why, /no maximum within 20 mV/);
});
test('kinetics uses the same definition for every rate, and the table says how each peak was found', async () => {
  const p = newProject(); for (const v of [10, 20, 50, 100]) await add(p, 'cv', 'cv', `${v}.csv`, curve(12, 0.002), { rate: String(v) });
  const f = { system: 'solution', model: 'rev', A: '1', C: '1' }, r = await run(p, 'cv-kinetics', { ...f, def: 'base' }); assert.equal(r.errors, undefined, r.errors); for (const x of col(r, 'Peaks', 'ΔE_p')) near(x, 70, 2.2);
  assert.equal(col(r, H, 'E_p is the').length, 8); assert.ok(col(r, H, 'E_p is the').every(x => x === 'highest point above the baseline')); assert.ok(col(r, H, 'Point spacing').every(x => Math.abs(x - 2) < 1e-6));
  const t = await run(p, 'cv-kinetics', { ...f, def: 'top', ...LINE, ...WIN }); for (const x of col(t, 'Peaks', 'ΔE_p')) near(x, 1000 * (0.07 + top(12) + top(12, 0.8)), 2.2);
  const none = await run(p, 'cv-kinetics', { ...f, def: 'top', base: 'linear', own: false, lo: '', hi: '' }); assert.match([...(none.errors || []), ...(none.warnings || [])].join(), /no peak pair|peak/i);
});

/* n cycles of 2N points; the peak falls from 1 to a half, so every cycle is known by its height */
async function many(n, form = {}, N = 40, same = false) {
  const E = [], I = [], h = k => (same ? 1 : 1 - 0.5 * k / n); for (let k = 0; k < n; k++) for (const d of [1, -1]) for (let j = 0; j < N; j++) { const e = +(d > 0 ? 0.8 * j / N : 0.8 - 0.8 * j / N).toFixed(6); E.push(e); I.push(d > 0 ? 0.1 + h(k) * bell(e, 0.46) : -0.1 - 0.8 * h(k) * bell(e, 0.38)); } E.push(0); I.push(-0.1);
  const p = newProject(); await add(p, 'cv', 'cv', 'm.csv', table(['E (V)', 'I (mA)'], E, I), { rate: '50' }); const r = await run(p, 'cv-cycles', { def: 'base', ...form }); assert.equal(r.errors, undefined, String(r.errors));
  const s = panelsOf(r.figures[0])[0].series; return { r, h, E, I, data: s[0], base: s.find(q => /^baseline/.test(q.name)), top: s.find(q => /: peaks/.test(q.name)) };
}
test('figure of 25 to 50 cycles: every measured point is there; identical cycles are drawn identical', async () => {
  for (const n of [25, 45, 50]) { const q = await many(n, {}, 200, true); assert.equal(q.data.points.length, q.E.length); assert.equal(q.r.thinned, false); assert.ok(q.data.points.every((x, i) => x.x === q.E[i])); assert.equal(q.top.points.length, 2 * n); assert.equal(q.base.points.filter(x => x.breakBefore).length, 2 * n - 1); assert.doesNotMatch(q.r.warnings.join(), /figure only/); }
});
test('long files: whole cycles only, named in the curve, the peaks and the baselines; the tables have all', async () => {
  for (const [n, N] of [[260, 40], [600, 40], [201, 200], [40, 2000]]) {
    const q = await many(n, {}, N), k = q.top.points.length / 2, all = n * 2 * N + 1 <= 24000; assert.equal(col(q.r, T, 'E_pa').length, n); assert.equal(q.base.points.length, 6 * k); assert.equal(k, all ? n : Math.min(n, Math.floor(24000 / (2 * N))), `${n} x ${N}`);
    for (const s of [q.data, q.base, q.top]) assert.equal(s.name.includes(`of ${n}`), !all, s.name);
    // each drawn cycle: all its points, its own height at its own maximum
    const parts = []; for (const x of q.data.points) { if (!parts.length || x.breakBefore) parts.push([]); parts.at(-1).push(x); }
    const start = 2, cyc = x => Math.floor((x.rowId - start) / (2 * N)), got = new Map(); for (const x of q.data.points) got.set(cyc(x), (got.get(cyc(x)) || 0) + 1);
    let whole = 0; for (const [, c] of got) if (c >= 2 * N - 1) whole++; assert.equal(whole, k, 'complete cycles'); assert.ok(q.data.points.every(x => x.x === q.E[x.rowId - start]), 'measured points only');
    const E = col(q.r, T, 'E_pa'), i = col(q.r, T, 'i_pa'); for (let j = 0; j < k; j++) { const m = q.top.points[2 * j], c = i.findIndex((v, a) => Math.abs(v + 0.1 - m.y) < 1e-6 && Math.abs(E[a] - m.x) < 1e-6); assert.ok(c >= 0 && got.get(c) >= 2 * N - 1, `marker ${j} belongs to a drawn cycle`); }
    near(q.top.points[0].y, 0.1 + q.h(0), 2e-3); near(q.top.points.at(-2).y, 0.1 + q.h(n - 1), 2e-3);
  }
});
test('cycles named by the user are drawn, with those numbers; a number that does not exist is refused', async () => {
  const q = await many(300, { draw: '1 7 50-52' }, 200); assert.equal(q.top.points.length, 10); assert.match(q.data.name, /cycles 1 7 50-52 of 300/); near(q.top.points[2].y, 0.1 + q.h(6), 2e-3); assert.equal(q.data.points.filter(x => x.breakBefore).length, 2, 'cycles 50 to 52 follow each other');
  const p = newProject(); await add(p, 'cv', 'cv', 'p.csv', curve(0, 0.002), { rate: '50' }); assert.match((await run(p, 'cv-cycles', { def: 'top', draw: '9' })).errors[0], /no .*cycle 9/i);
});
test('one cycle of very many points keeps its shape', async () => {
  const q = await many(1, {}, 40000), d = q.data.points, far = Math.max(...d.slice(1).map((b, i) => { const a = d[i], m = (a.rowId + b.rowId) >> 1, X = 4000 / 0.8, Y = 4000 / 2, dx = (b.x - a.x) * X, dy = (b.y - a.y) * Y, cx = (q.E[m - 2] - a.x) * X, cy = (q.I[m - 2] - a.y) * Y, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, (cx * dx + cy * dy) / L)) : 0; return Math.hypot(cx - t * dx, cy - t * dy); })); assert.ok(d.length < 24000); assert.ok(far < 1.5, `${far}`); assert.match(q.r.warnings.join(), /1\/4000/);
});
test('fewer points on the screen: every point left out lies on the drawn line; loops, returns and gaps stay', () => {
  let a = 7; const u = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
  const make = [i => [300 + 280 * Math.sin(i / 90), 150 + 100 * Math.sin(i / 60)], i => [i % 400 < 200 ? i % 200 : 200 - i % 200, 5], i => [i / 20, 100 * u()], i => [300 * Math.sin(i / 50), 90 * Math.cos(i / 50) + u()]];
  for (const f of make) { const P = Array.from({ length: 6000 }, (_, i) => f(i)), k = simplify(P.map(q => q[0]), P.map(q => q[1]), 0.25, i => i === 3000); assert.ok(k.includes(2999) && k.includes(3000)); let worst = 0;
    for (let j = 1; j < k.length; j++) for (let i = k[j - 1] + 1; i < k[j]; i++) { const [A, B, C] = [P[k[j - 1]], P[k[j]], P[i]], dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((C[0] - A[0]) * dx + (C[1] - A[1]) * dy) / L)) : 0; worst = Math.max(worst, Math.hypot(C[0] - A[0] - t * dx, C[1] - A[1] - t * dy)); } assert.ok(worst < 0.5, `${worst}`); }
});
test('a line that an earlier version saved without its gaps is not drawn', async () => {
  const old = structuredClone((await many(20)).r.figures[0]), s = old.panels[0].series.find(q => q.gaps && q.kind === 'fit'); s.x = Array.from({ length: 1600 }, (_, k) => k % 7); s.y = s.x.map((v, k) => (k === 1599 ? null : v)); delete s.whole;
  assert.equal(panelsOf(old)[0].series.find(q => /not drawn/.test(q.name)).points.length, 0);
});
