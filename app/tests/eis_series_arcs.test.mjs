// The membrane arc over temperature (independent review of #30, CP2): which arc was chosen is compared between temperatures by
// the arcs themselves, whether or not a fixed value makes their names unique within one fit.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { newProject, addImport } from '../src/project.mjs';
import { suggest } from '../src/importer.mjs';
import { setCircuit, fitNow, fitConductivity, isFitStale, isSigmaStale } from '../src/fit.mjs';
import { calculateSeries, ensureSeries, isSeriesStale, arcJumps } from '../src/series.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { seriesRows } from '../src/results.mjs';
import { swaps } from '../src/arcs.mjs';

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
test('a series saved by the reviewed version keeps its numbers and is out of date; so do fits that stored no arcs', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_rc2.kpa.json', import.meta.url), 'utf8'), d = JSON.parse(text);
  assert.equal(d.app, '1.1.0-rc.2'); near(d.series[0].result.points[2].sigma, 2e-5, 1e-9); assert.ok(!/identity/.test(d.series[0].result.warnings.join()));
  const { project: p } = await openProject(text); assert.deepEqual(p.doubts, {}); assert.deepEqual(p.series[0].result, d.series[0].result); assert.deepEqual(p.spectra.map(x => [x.fitResult, x.fitSigma]), d.spectra.map(x => [x.fitResult, x.fitSigma]));
  assert.match(seriesRows(p)[1][1], /^OUT OF DATE/); refused(p, [[35, 50], [50, 65]]);
  const e = JSON.parse(text); delete e.seals; const x = e.spectra[2]; delete x.fitResult.arcs; delete x.fitResult.identity; delete x.fitSigma.arcs; x.fitSigma.note = x.fitSigma.note.replace(/; R\d: arc.*/, ''); const q = (await openProject(JSON.stringify(e))).project; assert.ok(!Object.values(q.doubts).some(o => o.state === 'edited'), JSON.stringify(q.doubts)); refused(q, [[35, 50], [50, 65]]);
});
