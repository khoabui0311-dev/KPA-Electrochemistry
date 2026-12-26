// The membrane arc over temperature (independent review of #30, CP2): which arc was chosen is compared between temperatures by
// the arcs themselves, whether or not a fixed value makes their names unique within one fit.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { newProject, addImport } from '../src/project.mjs';
import { suggest } from '../src/importer.mjs';
import { setCircuit, fitNow, fitConductivity, isFitStale, isSigmaStale } from '../src/fit.mjs';
import { calculateSeries, ensureSeries, isSeriesStale, arcJumps, oneArcNote } from '../src/series.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { seriesRows } from '../src/results.mjs';
import { buildFigure, newOptions } from '../src/export_figure.mjs';
import { swaps, unresolved } from '../src/arcs.mjs';

const near = (a, b, rel, m = '') => assert.ok(Math.abs(a / b - 1) <= rel, `${m} ${a} vs ${b}`), W = f => 2 * Math.PI * f;
const arc = (R, f0) => f => { const u = f / f0; return [R / (1 + u * u), -R * u / (1 + u * u)]; }, cpe = (Q, n) => f => { const m = 1 / (Q * W(f) ** n); return [m * Math.cos(n * Math.PI / 2), -m * Math.sin(n * Math.PI / 2)]; };
const sum = (...z) => f => z.reduce((s, q) => { const [a, b] = q(f); return [s[0] + a, s[1] + b]; }, [0, 0]);
// the reported case: membrane arc 130 to 13 Ω with its top at 1e4·130/R Hz beside a constant electrode arc of 500 Ω at 1 kHz
const T = [20, 35, 50, 65, 80], RM = [130, 72, 41, 23, 13], TWO = 'R1-p(R2,CPE1)-p(R3,CPE2)-CPE3', ONE = 'R1-p(R2,CPE1)-CPE2', two = i => sum(() => [5, 0], arc(RM[i], 1e4 * 130 / RM[i]), arc(500, 1e3), cpe(0.05, 0.9));
const refit = (p, x) => { const r = fitNow(p, x); assert.ok(r.result, r.errors?.join()); x.fitResult = r.result; const c = fitConductivity(p, x); assert.ok(c.result, c.errors?.join()); x.fitSigma = c.result; return x; };
async function put(p, i, z, circuit) {
  let t = 'f/Hz,Re/Ohm,Im/Ohm\n'; for (let k = 0; k <= 48; k++) { const f = 1e6 / 10 ** (k / 8); t += `${[f, ...z(f)].join()}\n`; }
  const [x] = await addImport(p, { name: `T${T[i]}.csv`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) });
  Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '1' }); setCircuit(x.fit, circuit); x.group = 'M'; Object.assign(x.temp, { value: String(T[i]) }); return x;
}
/* choose the arc of a fit by its place, free */
const choose = (p, x, place) => { x.fit.pars = {}; if (!x.fitResult) x.fitResult = fitNow(p, x).result; const { R } = x.fitResult.arcs[place - 1]; x.fit.use = [R]; x.fit.place = { [R]: String(place) }; return refit(p, x); };
/* the same choice with fixed values, started from the free fit: keys(chosen arc, other arc) */
const fix = (p, x, keys) => { const a = x.fitResult.arcs.find(q => x.fit.use.includes(q.R)), b = x.fitResult.arcs.find(q => q !== a); x.fit.pars = Object.fromEntries([...everything(x).map(([k, v]) => [k, { init: String(v), fix: false }]), ...keys(a, b).map(([k, v]) => [k, { init: String(v), fix: true }])]); x.fit.place = {}; return refit(p, x); };
const project = async () => { const p = newProject(); for (const i of T.keys()) choose(p, await put(p, i, two(i), TWO), 1); ensureSeries(p, 'M').settings.source = 'fit'; return p; };
const everything = x => x.fitResult.params.map(q => [q.key, q.value === Infinity ? 1e6 : q.value]), good = p => { const r = calculateSeries(p, 'M'); assert.ok(r.result, r.errors?.join()); assert.ok(!/change its identity|confirmed/.test(r.result.warnings.join())); r.result.points.forEach((q, i) => near(q.sigma, 0.01 / RM[i], 5e-3)); return r.result; };
const refused = (p, pairs) => { const r = calculateSeries(p, 'M'); assert.equal(r.result, undefined); assert.equal(r.errors.length, pairs.length + 1, r.errors.join()); pairs.forEach(([a, b], i) => assert.match(r.errors[i], new RegExp(`identity between T${a} and T${b}`))); return r.errors; };
const base = await project(), copy = async () => (await openProject(saveProject(base))).project;

test('the reported case: a fixed 500 Ω electrode arc among free membrane fits gives no series, and nothing is exchanged', async () => {
  const p = await copy(), x = p.spectra[2]; good(p);
  choose(p, x, 2); refused(p, [[35, 50], [50, 65]]);                                                     // free: was a warning only
  fix(p, x, a => [[a.R, 500]]); assert.ok(x.fitResult.arcs.every(a => a.group === null)); near(x.fitSigma.sigma, 2e-5, 1e-9);
  const before = JSON.stringify(p.spectra), errors = refused(p, [[35, 50], [50, 65]]); assert.match(errors[0], /72 Ω.*41 Ω.*chosen R\d \(500 Ω, top 1000 Hz\)/); assert.match(errors.at(-1), /confirm it under/);
  assert.equal(JSON.stringify(p.spectra), before); assert.equal(isFitStale(p, x) || isSigmaStale(p, x), false);
  // resolved by leaving the temperature out, or by choosing the other arc
  x.temp.use = false; assert.ok(calculateSeries(p, 'M').result); x.temp.use = true; choose(p, x, 1); good(p);
});
test('every mix of fixed and free: the wrong arc is refused, the right one gives the same series as before', async () => {
  const MIX = { 'chosen R': a => [[a.R, a.value]], 'other R': (a, b) => [[b.R, b.value]], 'both R': (a, b) => [[a.R, a.value], [b.R, b.value]], 'a CPE': (a, b) => [[`${b.el}.Q`, 0]] };
  for (const [name, keys] of Object.entries(MIX)) for (const at of [[2], [0], [4], [0, 1, 2, 3, 4]]) {
    const p = await copy(), k = x => (name === 'a CPE' ? (a, b) => [[`${b.el}.Q`, everything(x).find(([q]) => q === `${b.el}.Q`)[1]]] : keys);
    for (const i of at) fix(p, p.spectra[i], k(p.spectra[i]));
    good(p);
    const x = p.spectra[at.length > 1 ? 2 : at[0]], i = p.spectra.indexOf(x), fits = JSON.stringify(p.spectra.filter(q => q !== x)); choose(p, x, 2); fix(p, x, k(x));
    refused(p, [[T[i - 1], T[i]], [T[i], T[i + 1]]].filter(q => q.every(Number.isFinite))); assert.equal(JSON.stringify(p.spectra.filter(q => q !== x)), fits, name);
  }
});
test('every parameter fixed at every temperature', async () => {
  const p = await copy(); for (const x of p.spectra) fix(p, x, () => everything(x)); assert.ok(p.spectra.every(x => x.fitResult.search.evaluated)); good(p);
  const x = p.spectra[2], all = everything(x); choose(p, x, 2); fix(p, x, () => all); refused(p, [[35, 50], [50, 65]]);
});
test('one arc: a plain series is as before; one-arc and two-arc fits are compared by the arc too', async () => {
  const p = newProject(), single = i => sum(() => [5, 0], arc(RM[i], 1e4 * 130 / RM[i]), cpe(1e-3, 0.9)); ensureSeries(p, 'M').settings.source = 'fit';
  for (const i of T.keys()) { const x = await put(p, i, single(i), ONE); x.fit.use = ['R2']; if (i === 2) x.fit.pars = { R2: { init: '41', fix: true } }; refit(p, x); }
  good(p); assert.equal(arcJumps(p, 'M').length, 0);
  // the electrode arc alone (membrane arc not seen) beside two-arc fits; the right single arc raises nothing
  const q = await copy(), old = q.spectra[2]; q.spectra.splice(2, 1); const x = await put(q, 2, sum(() => [46, 0], arc(500, 1e3), cpe(0.05, 0.9)), ONE); x.fit.use = ['R2']; refit(q, x); near(x.fitSigma.R, 500, 0.01);
  refused(q, [[35, 50], [50, 65]]); q.spectra.pop(); q.spectra.push(await put(q, 2, single(2), ONE)); q.spectra.at(-1).fit.use = ['R2']; refit(q, q.spectra.at(-1)); assert.ok(calculateSeries(q, 'M').result); assert.ok(old);
  // both arcs together at one temperature, one of them at the others
  const s = await copy(), y = s.spectra[2]; y.fit.use = ['R2', 'R3']; y.fit.place = {}; refit(s, y); near(y.fitSigma.R, 541, 0.01); assert.match(refused(s, [[35, 50], [50, 65]])[0], /does not continue as the chosen R\d .* \+ R\d/);
});
test('a fit with a parameter that ran away can be saved and opened, and a removed value is noticed', async () => {
  const r = base.spectra[2].fitResult; assert.equal(r.params.find(q => q.key === 'CPE3.Q').value, Infinity); const text = saveProject(base), { project: p } = await openProject(text);
  assert.deepEqual(p.doubts, {}); assert.deepEqual(p.spectra[2].fitResult.params, r.params); assert.equal(saveProject(p, {}, new Date(0)), saveProject(base, {}, new Date(0)));
  for (const bare of [false, true]) { const d = JSON.parse(text), q = d.spectra[2].fitResult.params.find(o => o.key === 'CPE1.Q'); q.value = q.se = null; if (bare) delete d.seals; const o = (await openProject(JSON.stringify(d))).project; assert.equal(o.doubts[`${o.spectra[2].id}.fitResult`].state, 'edited'); }
});
test('the pairing: three arcs, arcs that appear, and a fit without arcs between two others', () => {
  const s = (use, ...arcs) => ({ use, arcs: arcs.map(([R, value, f]) => ({ R, value, f })) }), A = [['R2', 100, 1e5], ['R3', 300, 1e3], ['R4', 900, 10]], B = [['R4', 80, 1.2e5], ['R2', 280, 1.1e3], ['R3', 880, 11]];
  assert.equal(swaps([s(['R2'], ...A), s(['R4'], ...B)]).length, 0); assert.equal(swaps([s(['R2'], ...A), s(['R2'], ...B)]).length, 1); assert.equal(swaps([s(['R2', 'R3'], ...A), s(['R4', 'R2'], ...B)]).length, 0);
  assert.equal(swaps([s(['R2'], ...A), s(['R2'], B[0].with(0, 'R2'))]).length, 0); assert.equal(swaps([s(['R2'], ...A), s(['R2'], ['R2', 890, 11])]).length, 1);
  assert.equal(swaps([s(['R2'], ...A), { use: ['R1'], arcs: [] }, s(['R1'], ...A), s(['R3'], ...B)]).length, 1);
});
test('a confirmed choice is used, said everywhere, saved, and lapses with the fit it was given for', async () => {
  let p = await copy(); fix(p, choose(p, p.spectra[2], 2), a => [[a.R, 500]]); const o = p.series[0], clean = JSON.stringify(calculateSeries(await copy(), 'M').result.inputs); assert.ok(!clean.includes('arcsOk'));
  o.settings.arcsOk = arcJumps(p, 'M').key; const r = o.result = calculateSeries(p, 'M').result; near(r.points[2].sigma, 2e-5, 1e-9); assert.match(r.warnings.join(), /between T35 and T50.*between T50 and T65.*You confirmed/); assert.equal(isSeriesStale(p, o), false);
  const rows = seriesRows(p); assert.equal(rows[1][1], 'check'); assert.ok(rows.some(q => q[2] === 'Warning' && /You confirmed/.test(q[3])));
  p = (await openProject(saveProject(p))).project; assert.deepEqual(p.doubts, {}); assert.deepEqual(p.series[0].result, r); assert.equal(isSeriesStale(p, p.series[0]), false);
  p.series[0].settings.arcsOk = ''; assert.equal(isSeriesStale(p, p.series[0]), true); refused(p, [[35, 50], [50, 65]]); p.series[0].settings.arcsOk = o.settings.arcsOk;
  await new Promise(z => { setTimeout(z, 3); }); refit(p, p.spectra[2]); assert.equal(isSeriesStale(p, p.series[0]), true); refused(p, [[35, 50], [50, 65]]);
});
/* the conductivities of an older tool version, calculated again from the saved fits, which stay current: the same numbers */
const anew = p => { for (const x of p.spectra) { assert.equal(isSigmaStale(p, x), true); const r = fitConductivity(p, x).result; if (r) { near(r.sigma, x.fitSigma.sigma, 1e-12); x.fitSigma = r; } } return p; };
test('a series saved by the reviewed version keeps its numbers and is out of date; so do fits that stored no arcs', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_rc2.kpa.json', import.meta.url), 'utf8'), d = JSON.parse(text);
  assert.equal(d.app, '1.1.0-rc.2'); near(d.series[0].result.points[2].sigma, 2e-5, 1e-9); assert.ok(!/identity/.test(d.series[0].result.warnings.join()));
  const { project: p } = await openProject(text); assert.deepEqual(p.doubts, {}); assert.deepEqual(p.series[0].result, d.series[0].result); assert.deepEqual(p.spectra.map(x => [x.fitResult, x.fitSigma]), d.spectra.map(x => [x.fitResult, x.fitSigma]));
  assert.match(seriesRows(p)[1][1], /^OUT OF DATE/); assert.ok(p.spectra.every(x => !isFitStale(p, x))); refused(anew(p), [[35, 50], [50, 65]]);
  const e = JSON.parse(text); delete e.seals; const x = e.spectra[2]; delete x.fitResult.arcs; delete x.fitResult.identity; delete x.fitSigma.arcs; x.fitSigma.note = x.fitSigma.note.replace(/; R\d: arc.*/, ''); const q = (await openProject(JSON.stringify(e))).project; assert.ok(!Object.values(q.doubts).some(o => o.state === 'edited'), JSON.stringify(q.doubts)); refused(anew(q), [[35, 50], [50, 65]]);
});

/* ---- resistors that are no plain R ‖ C arc (second review of #30, finding 1) ---- */
const inv = ([a, b]) => { const d = a * a + b * b; return [a / d, -b / d]; }, par = (...z) => f => inv(z.map(q => inv(q(f))).reduce(([a, b], [c, d]) => [a + c, b + d])), res = R => () => [R, 0], cap = C => f => [0, -1 / (W(f) * C)], warburg = s => f => [s / Math.sqrt(W(f)), -s / Math.sqrt(W(f))];
const C2 = 1 / (W(1e3) * 500), top = i => 1e4 * 130 / RM[i], C1 = i => 1 / (W(top(i)) * RM[i]), RANDLES = 'R1-p(R2,C1)-p(R3-W1,C2)', withRandles = i => sum(res(5), arc(RM[i], top(i)), par(sum(res(500), warburg(200)), cap(C2)));
const startAt = (x, values, fixed = []) => { x.fit.pars = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { init: String(v), fix: fixed.includes(k) }])); };
/* five fits of one circuit from the true values; use(i): the ticked resistors */
const series5 = async (circuit, z, values, use) => { const p = newProject(); ensureSeries(p, 'M').settings.source = 'fit'; for (const i of T.keys()) { const x = await put(p, i, z(i), circuit); startAt(x, values(i)); x.fit.use = use(i); refit(p, x); } return p; };
const truth = i => ({ R1: 5, R2: RM[i], C1: C1(i), R3: 500, W1: 200, C2 }), open = (p, pairs, what = /./) => { const before = JSON.stringify(p.spectra), r = calculateSeries(p, 'M'); assert.equal(r.result, undefined); assert.deepEqual(arcJumps(p, 'M').map(j => [j.a, j.b]), pairs.map(q => q.map(C => `T${C}`))); for (const j of arcJumps(p, 'M')) assert.match(j.text, what); assert.match(r.errors.at(-1), /confirm it under/); assert.equal(JSON.stringify(p.spectra), before); return r.errors; };

test('the electrode as a Randles block: 500 Ω at 50 °C, free or fixed, is never put into the series without a decision', async () => {
  const p = await series5(RANDLES, withRandles, truth, () => ['R2']), x = p.spectra[2]; good(p); assert.equal(oneArcNote(p, 'M'), '');
  for (const fixed of [[], ['R3']]) {
    startAt(x, truth(2), fixed); x.fit.use = ['R3']; refit(p, x); near(x.fitSigma.sigma, 2e-5, 1e-3); assert.equal(x.fitSigma.flagged, false);
    const e = open(p, [[35, 50], [50, 65]], /identity of the membrane resistance is unresolved/); assert.match(e[0], /R2 \(72 Ω.*R3 \(500 Ω, block with W1 and C2, 1000 Hz\).*different places/); assert.match(e.at(-1), /while the identity of the membrane is unresolved/);
  }
  // confirmed: used and said; the confirmation lapses with a named fit, with the choice, and with the order of temperature
  const o = p.series[0], key = o.settings.arcsOk = arcJumps(p, 'M').key; o.result = calculateSeries(p, 'M').result; near(o.result.points[2].sigma, 2e-5, 1e-3); assert.match(o.result.warnings.join(), /unresolved between T35 and T50.*You confirmed that the chosen resistors/); assert.equal(isSeriesStale(p, o), false);
  const q = (await openProject(saveProject(p))).project; assert.deepEqual(q.doubts, {}); assert.equal(isSeriesStale(q, q.series[0]), false);
  q.spectra[2].temp.value = '10'; assert.notEqual(arcJumps(q, 'M').key, key); assert.equal(isSeriesStale(q, q.series[0]), true); assert.ok(calculateSeries(q, 'M').errors); q.spectra[2].temp.value = '50'; assert.equal(isSeriesStale(q, q.series[0]), false);
  await new Promise(r => { setTimeout(r, 3); }); refit(q, q.spectra[1]); assert.equal(isSeriesStale(q, q.series[0]), true); open(q, [[35, 50], [50, 65]]);
  o.settings.arcsOk = 'yes'; assert.ok(calculateSeries(p, 'M').errors); o.settings.arcsOk = key; startAt(x, truth(2)); x.fit.use = ['R2']; refit(p, x); assert.equal(isSeriesStale(p, o), true); assert.ok(!good(p).inputs.settings.arcsOk);
});
test('a Randles block chosen at every temperature is compared by its own R and C; the names exchanged by a fit are noticed', async () => {
  // the membrane is the Randles block now, the electrode the plain arc
  const z = i => sum(res(5), arc(500, 1e3), par(sum(res(RM[i]), warburg(200)), cap(C1(i)))), v = i => ({ R1: 5, R2: 500, C1: C2, R3: RM[i], W1: 200, C2: C1(i) });
  good(await series5(RANDLES, z, v, () => ['R3']));
  const RW2 = 'R1-p(R2-W1,C1)-p(R3-W2,C2)', both = i => sum(res(5), par(sum(res(RM[i]), warburg(50)), cap(C1(i))), par(sum(res(500), warburg(50)), cap(C2))), a = i => ({ R1: 5, R2: RM[i], W1: 50, C1: C1(i), R3: 500, W2: 50, C2 }), b = i => ({ R1: 5, R2: 500, W1: 50, C1: C2, R3: RM[i], W2: 50, C2: C1(i) });
  const p = await series5(RW2, both, i => (i === 2 ? b : a)(i), () => ['R2']); near(p.spectra[2].fitSigma.R, 500, 0.01); open(p, [[35, 50], [50, 65]], /change its identity/); p.spectra[2].fit.use = ['R3']; refit(p, p.spectra[2]); assert.ok(calculateSeries(p, 'M').result);
});
test('nested circuits, sums and series resistances: every ticked resistor counts', async () => {
  const LADDER = 'R1-p(R2-p(R3,C2),C1)', c1 = 1e-9, z = i => sum(res(5), par(sum(res(RM[i]), par(res(500), cap(C2))), cap(c1))), v = i => ({ R1: 5, R2: RM[i], C1: c1, R3: 500, C2 });
  for (const use of [['R2'], ['R3']]) open(await series5(LADDER, z, v, () => use), [[20, 35], [35, 50], [50, 65], [65, 80]], /nested resistor/);
  // the whole nested part: nothing is left to confuse
  const whole = await series5(LADDER, z, v, () => ['R2', 'R3']); assert.ok(calculateSeries(whole, 'M').result); whole.spectra[2].fit.use = ['R3']; refit(whole, whole.spectra[2]); open(whole, [[35, 50], [50, 65]], /different places|nested/);
  // a sum with one part missing at one temperature, or with the series resistance added
  const p = await series5(RANDLES, withRandles, truth, i => (i === 2 ? ['R2', 'R3'] : ['R2'])); open(p, [[35, 50], [50, 65]]); p.spectra[2].fit.use = ['R1', 'R2']; refit(p, p.spectra[2]); open(p, [[35, 50], [50, 65]], /R1 \(5 Ω, in series\) \+ R2/);
  assert.ok(calculateSeries(await series5(RANDLES, withRandles, truth, () => ['R1', 'R2']), 'M').result);
  // a blocking cell at every temperature is as before; the intercept beside an arc is another quantity
  const block = i => sum(res(RM[i]), cap(1e-5)), b = await series5('R1-C1', block, i => ({ R1: RM[i], C1: 1e-5 }), () => ['R1']); good(b); assert.equal(oneArcNote(b, 'M'), '');
  const x = b.spectra[0]; b.spectra.shift(); const y = await put(b, 0, sum(res(5), arc(130, 1e4), cap(1e-5)), 'R1-p(R2,C1)-C2'); startAt(y, { R1: 5, R2: 130, C1: C1(0), C2: 1e-5 }); y.fit.use = ['R2']; refit(b, y); open(b, [[20, 35]], /different places/); y.fit.use = ['R1']; refit(b, y); open(b, [[20, 35]], /beside different other parts/); assert.ok(x);
});
test('a chosen resistor without a usable value is reported, not skipped', () => {
  const s = (value, f) => ({ circuit: 'x', use: ['R2'], parts: [{ R: 'R2', kind: 'arc', value, f }] }); assert.equal(unresolved(s(100, 1e4), s(50, 2e4)), null);
  for (const [v, f] of [[Infinity, 1], [NaN, 1], [null, 1], [100, 0], [100, NaN], [0, 1]]) assert.match(unresolved(s(100, 1e4), s(v, f)), /no usable value/); assert.match(unresolved(s(1, 1), { ...s(1, 1), use: ['R2', 'R9'] }), /no usable value/);
});
test('a Randles series saved by rc.3 keeps its numbers, is out of date, and is not calculated again without a decision', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_rc3.kpa.json', import.meta.url), 'utf8'), d = JSON.parse(text); assert.equal(d.app, '1.1.0-rc.3'); near(d.series[0].result.points[2].sigma, 2e-5, 1e-9); assert.deepEqual(d.series[0].result.warnings, []);
  const { project: p } = await openProject(text); assert.deepEqual(p.doubts, {}); assert.deepEqual(p.series[0].result, d.series[0].result); assert.match(seriesRows(p)[1][1], /^OUT OF DATE/); open(anew(p), [[35, 50], [50, 65]]);
  p.spectra.forEach(x => { x.visible = true; }); const f = buildFigure(p, { ...newOptions(), kind: 'arrhenius', widthMm: 170, heightMm: 120 }); assert.match(f.svg, /OUT OF DATE \(the identity of the membrane resistance is unresolved\)/);
});
test('one arc in the fit: calculated, and the limit and the assignment are said on every output', async () => {
  const p = await series5('R1-p(R2,C1)', i => sum(res(5), i === 2 ? arc(500, 1e3) : arc(RM[i], top(i))), i => (i === 2 ? { R1: 5, R2: 500, C1: C2 } : { R1: 5, R2: RM[i], C1: C1(i) }), () => ['R2']), o = p.series[0]; o.result = calculateSeries(p, 'M').result; near(o.result.points[2].sigma, 2e-5, 1e-3);
  const note = oneArcNote(p, 'M'); assert.match(note, /cannot establish whether the observed arc is the membrane or the electrode/); assert.match(note, /assignment is the user's: T20: R2 \(130 Ω, top 10000 Hz\) of R1-p\(R2,C1\), fit of \d{4}-/); assert.match(note, /T50: R2 \(500 Ω, top 1000 Hz\)/); assert.deepEqual(o.result.warnings.filter(w => /arc/.test(w)), []);
  assert.ok(seriesRows(p).some(r => r[2] === 'Interpretation' && r[3] === note)); const f = buildFigure(p, { ...newOptions(), kind: 'sigma', widthMm: 170, heightMm: 120 }); assert.match(f.svg, /class="remark"[^>]*>One arc in the fit: membrane or electrode is the user/); assert.ok(f.notes.includes(`M: ${note}`));
  assert.equal(oneArcNote(base, 'M'), ''); const q = (await openProject(saveProject(p))).project; assert.equal(oneArcNote(q, 'M'), note);
});

/* ---- values that are missing or not finite (second review of #30, finding 2) ---- */
test('missing and overflowing values: kept, not verified, nothing drawn, also in a project where a CPE ran away', async () => {
  const text = saveProject(base), kinds = [2, 0], EDIT = { 'missing': q => { q.value = q.se = null; }, '1e160': q => { q.value = 1e160; }, '1e160, no error': q => { q.value = 1e160; q.se = null; }, '1e308': q => { q.value = 1e308; q.se = null; } };
  for (const bare of [true, false]) for (const at of kinds) for (const [name, edit] of Object.entries(EDIT)) for (const key of ['R1', 'R2', 'R3', 'CPE1.Q', 'CPE1.n', 'CPE2.Q', 'CPE2.n', 'CPE3.n']) {
    const d = JSON.parse(text), tag = [bare, at, name, key].join(), q = d.spectra[at].fitResult.params.find(o => o.key === key); edit(q); if (bare) delete d.seals;
    const p = (await openProject(JSON.stringify(d))).project, x = p.spectra[at], got = x.fitResult.params.find(o => o.key === key); assert.equal(p.doubts[`${x.id}.fitResult`]?.state, 'edited', tag);
    assert.equal(JSON.stringify(got), JSON.stringify(q), tag); p.spectra.forEach(s => { s.visible = s === x; }); const f = buildFigure(p, { ...newOptions(), kind: 'fitres' }); assert.match(f.errors.join(), /NOT VERIFIED/, tag); assert.doesNotMatch(buildFigure(p, { ...newOptions(), kind: 'nyquist' }).svg, /-fit"/, tag); assert.ok(fitConductivity(p, x).errors, tag);
    assert.equal((await openProject(saveProject(p))).project.doubts[`${x.id}.fitResult`].state, 'edited', tag);
  }
  // an infinite number written as 1e999, a fixed value taken away, the runaway CPE replaced
  { const t = text.replace(/("key": "R1",\s*"unit": "Ω",\s*"value": )[\d.e+-]+/, (m, a) => `${a}1e999`); assert.notEqual(t, text); const d = t.replace(/,\s*"seals": \{[^}]*\}/, ''); assert.equal(JSON.parse(d).seals, undefined); assert.equal((await openProject(d)).project.doubts[`${base.spectra[0].id}.fitResult`].state, 'edited'); }
  const p = await copy(); fix(p, p.spectra[2], a => [[a.R, a.value]]); const d = JSON.parse(saveProject(p)); d.spectra[2].fitResult.params.find(q => q.fixed).value = null; delete d.seals; await assert.rejects(openProject(JSON.stringify(d)), /circuit fit of "T50" cannot be read/);
  const e = JSON.parse(text); e.spectra[2].fitResult.params.find(q => q.key === 'CPE3.Q').value = 1e-3; delete e.seals; assert.equal((await openProject(JSON.stringify(e))).project.doubts[`${base.spectra[2].id}.fitResult`].state, 'edited');
});
test('correct files stay usable: a genuine runaway CPE without checksums, and every project of an older version', async () => {
  const d = JSON.parse(saveProject(base)); delete d.seals; const { project: p } = await openProject(JSON.stringify(d)), x = p.spectra[2]; assert.equal(x.fitResult.params.find(q => q.key === 'CPE3.Q').value, Infinity); assert.ok(Object.values(p.doubts).every(o => o.state === 'unsealed'));
  p.spectra.forEach(s => { s.visible = s === x; }); assert.ok(buildFigure(p, { ...newOptions(), kind: 'fitres' }).svg); assert.ok(good(p));
  for (const v of ['m1', 'rc1', 'rc2', 'rc3']) for (const bare of [false, true]) { const t = JSON.parse(readFileSync(new URL(`../../fixtures/synthetic/project/saved_by_${v}.kpa.json`, import.meta.url), 'utf8')); if (bare) delete t.seals; assert.ok(Object.values((await openProject(JSON.stringify(t))).project.doubts).every(o => o.state === 'unsealed'), v); }
});
