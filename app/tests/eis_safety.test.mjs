// Findings of the independent review of the EIS candidate (#24): each with its reported input, its neighbours, and controls
// that must stay as they were. Expected values come from the closed forms below.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { newProject, addImport } from '../src/project.mjs';
import { suggest } from '../src/importer.mjs';
import { calculate } from '../src/analysis.mjs';
import { setCircuit, fitNow, fitConductivity, isFitStale } from '../src/fit.mjs';
import { calculateSeries, ensureSeries, arcJumps } from '../src/series.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { buildFigure, newOptions } from '../src/export_figure.mjs';
import { resultRows, seriesRows } from '../src/results.mjs';

const W = f => 2 * Math.PI * f, near = (a, b, rel, m = '') => assert.ok(Math.abs(a / b - 1) <= rel, `${m} ${a} vs ${b}`);
/* arc R ‖ CPE with its top at f0 (n = 1: capacitor); CPE; inductance; series of parts */
const arc = (R, f0, n = 1) => f => { const u = (f / f0) ** n, a = 1 + u * Math.cos(n * Math.PI / 2), b = u * Math.sin(n * Math.PI / 2), d = a * a + b * b; return [R * a / d, -R * b / d]; };
const cpe = (Q, n) => f => { const m = 1 / (Q * W(f) ** n); return [m * Math.cos(n * Math.PI / 2), -m * Math.sin(n * Math.PI / 2)]; };
const ohm = R => () => [R, 0], coil = L => f => [0, W(f) * L], sum = (...z) => f => z.reduce((s, q) => { const [a, b] = q(f); return [s[0] + a, s[1] + b]; }, [0, 0]);
const random = seed => { const u = () => (seed = (seed * 16807) % 2147483647) / 2147483647; return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()); };
export async function put(p, name, z, { hi = 1e6, lo = 0.1, ppd = 10, noise = 0, seed = 11 } = {}) {
  const g = random(seed); let t = 'f/Hz,Re/Ohm,Im/Ohm\n';
  for (let k = 0; hi / 10 ** (k / ppd) > lo * 0.999; k++) { const f = hi / 10 ** (k / ppd), [a, b] = z(f), s = noise * Math.hypot(a, b); t += `${f},${a + s * g()},${b + s * g()}\n`; }
  return (await addImport(p, { name: `${name}.csv`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }))[0];
}
const through = x => Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '1' });
const read = async (z, o = {}, a = {}) => { const p = newProject(), x = await put(p, 't', z, o); through(x); Object.assign(x.analysis, a); return calculate(p, x); };

test('CP1-A: an inductive arc cut off at low frequency is never read as 5 Ω without a word', async () => {
  const z = sum(ohm(5), arc(100, 1e4), coil(1e-6));
  assert.match((await read(z, { lo: 5e3 })).errors.join(), /Two readings are possible.*top near 10000 Hz/);
  for (const L of [0, 2e-7, 5e-6]) for (const lo of [2e4, 1e4, 4e3]) for (const [n, noise] of [[1, 0], [0.85, 0.005]]) {
    const q = sum(ohm(5), arc(100, 1e4, n), coil(L)), tag = `L ${L} lo ${lo} n ${n}`;
    assert.ok((await read(q, { lo, noise })).errors, tag); assert.ok((await read(q, { lo, noise }, { method: 'arc' })).errors, tag);
    const h = (await read(q, { lo, noise }, { method: 'hf' })).result; assert.ok(h.flagged && h.warnings.some(w => /R_s/.test(w)), tag); near(h.R, 5, 0.15, tag);
  }
  // the same cut made with the frequency window; a small arc on a large series resistance
  assert.ok((await read(z, { lo: 1 }, { fmin: '5000' })).errors); assert.ok((await read(sum(ohm(5), arc(10, 1e4), coil(2e-7)), { lo: 5e4 })).errors);
  // what the user states is used as stated
  const m = (await read(z, { lo: 5e3 }, { method: 'manual', manualR: '105' })).result; assert.equal(m.R, 105); near(m.sigma, 0.01 / 105, 1e-12); assert.equal(m.used, 'manual');
});
test('CP1-A controls: complete arcs and blocking cells keep their answers', async () => {
  for (const L of [0, 1e-6]) { const r = (await read(sum(ohm(5), cpe(1e-5, 0.9), coil(L)), { lo: 1 })).result; near(r.R, 5, 1e-3); assert.equal(r.flagged, false); assert.deepEqual(r.warnings, []); }
  const full = (await read(sum(ohm(5), arc(100, 1e4), cpe(1e-4, 0.9)), { lo: 1 })).result; near(full.R, 105, 0.01); assert.equal(full.flagged, false);
  const a = (await read(sum(ohm(5), arc(100, 1e4), cpe(1e-4, 0.9)), { lo: 1 }, { method: 'arc' })).result; near(a.R, 105, 0.02);
  // two slopes of a real electrode are no arc; the misfit is said where the user asks for the intercept
  const two = await read(sum(ohm(5), cpe(1e-5, 0.9), cpe(3e-4, 0.5)), { lo: 1 }, { method: 'hf' }); assert.ok(two.result.warnings.every(w => !/cut off/.test(w)));
});

const TWO = 'R1-p(R2,CPE1)-p(R3,CPE2)-CPE3', pair = sum(ohm(5), arc(10, 1e5), arc(500, 1e3), cpe(0.05, 0.9));
const fitted = async (p, name, z, circuit, use, place = {}, o = {}) => { const x = await put(p, name, z, o); through(x); setCircuit(x.fit, circuit); x.fit.use = use; x.fit.place = place; const r = fitNow(p, x); assert.ok(r.result, r.errors?.join()); x.fitResult = r.result; return x; };
test('CP2-A: the 10 Ω membrane and the 500 Ω electrode arc cannot be exchanged without a word', async () => {
  for (const noise of [0, 0.003]) {
    const p = newProject(), x = await fitted(p, 'a', pair, TWO, ['R2'], {}, { noise }), r = x.fitResult;
    assert.equal(r.flagged, true); assert.equal(r.identity.ok, false); assert.match(r.identity.notes[0], /can change places/);
    assert.match(fitConductivity(p, x).errors[0], /State next to R2/);
    near(r.arcs[0].f, 1e5, 0.02); near(r.arcs[0].value, 10, 0.02); near(r.arcs[1].f, 1e3, 0.02); near(r.arcs[1].value, 500, 0.02);
    // stated: one of the two names is right, the other is refused; the numbers are not touched
    const first = r.arcs[0].R, second = r.arcs[1].R, before = JSON.stringify(r.params);
    x.fit.use = [first]; x.fit.place = { [first]: '1' }; assert.equal(isFitStale(p, x), true);
    const good = x.fitResult = fitNow(p, x).result; assert.equal(JSON.stringify(good.params), before); assert.equal(good.identity.ok, true); near(good.R, 10, 0.02);
    const c = fitConductivity(p, x).result; near(c.sigma, 0.01 / 10, 0.02); assert.match(c.note, /stated as the highest-frequency arc/); assert.equal(c.flagged, false);
    x.fit.use = [second]; x.fit.place = { [second]: '1' };
    x.fitResult = fitNow(p, x).result; assert.equal(x.fitResult.identity.ok, false); assert.match(fitConductivity(p, x).errors[0], /Nothing was exchanged/);
  }
});
test('CP2-A controls: single arcs, sums and arcs told apart by a fixed value need no statement', async () => {
  const p = newProject(), one = sum(ohm(5), arc(100, 1e4), cpe(1e-3, 0.9));
  const a = (await fitted(p, 'a', one, 'R1-p(R2,CPE1)-CPE2', ['R2'], {}, { lo: 1 })).fitResult; near(a.R, 100, 1e-3); assert.equal(a.flagged, false); assert.equal('place' in a.inputs, false);
  const b = (await fitted(p, 'b', pair, TWO, ['R2', 'R3'])).fitResult; near(b.R, 510, 1e-3); assert.equal(b.identity.ok, true); assert.equal(b.flagged, false);
  const x = await put(p, 'c', pair); setCircuit(x.fit, TWO); x.fit.use = ['R2']; x.fit.pars = { R2: { init: '10', fix: true } };
  const c = fitNow(p, x).result; assert.equal(c.identity.ok, true); assert.equal(c.R, 10);
  // larger blocks of one shape: no frequency to name them by, so the result is marked for a check
  const y = await put(p, 'd', pair); setCircuit(y.fit, 'R1-p(R2-W1,C1)-p(R3-W2,C2)'); y.fit.use = ['R2']; const d = fitNow(p, y).result; assert.equal(d.flagged, true); assert.match(d.identity.doubts.join(), /can change places/);
});
test('CP2-A: a temperature series does not mix two arcs', async () => {
  // membrane arc 163 to 10 Ω beside a constant 500 Ω electrode arc: in the review the name R2 went to one or the other
  const Rm = [163, 95, 57, 36, 23.5, 15.5, 10], run = async place => {
    const p = newProject(), xs = [];
    for (let i = 0; i < 7; i++) { const x = await fitted(p, `s${i}`, sum(ohm(5), arc(Rm[i], 1e5 * 163 / Rm[i] / 10), arc(500, 1e3), cpe(0.05, 0.9)), TWO, ['R2'], place ? { R2: place } : {}, { lo: 1, ppd: 7 }); x.group = 'M'; Object.assign(x.temp, { value: String(20 + 10 * i), unit: 'C' }); xs.push(x); }
    return { p, xs };
  };
  const { xs } = await run(''); assert.ok(xs.every(x => x.fitResult.identity.ok === false));
  const { p, xs: ys } = await run('1');
  for (const [i, x] of ys.entries()) {
    const a = x.fitResult.arcs[0]; near(a.value, Rm[i], 0.02);
    if (a.R !== 'R2') { assert.match(fitConductivity(p, x).errors.join(), /Nothing was exchanged/); x.fit.use = [a.R]; x.fit.place = { [a.R]: '1' }; x.fitResult = fitNow(p, x).result; }
    x.fitSigma = fitConductivity(p, x).result; near(x.fitSigma.sigma, 0.01 / Rm[i], 0.02); 
  }
  ensureSeries(p, 'M').settings.source = 'fit';
  const s = calculateSeries(p, 'M'); assert.ok(s.result, s.errors?.join()); assert.ok(!s.result.warnings.some(w => /change its identity/.test(w)));
  // the user states the other arc at one temperature: no series until it is confirmed, then said in the series
  const x = ys[3], e = x.fitResult.arcs[1]; x.fit.use = [e.R]; x.fit.place = { [e.R]: '2' }; x.fitResult = fitNow(p, x).result; x.fitSigma = fitConductivity(p, x).result;
  assert.match(calculateSeries(p, 'M').errors.join(), /may change its identity between s2 and s3/); ensureSeries(p, 'M').settings.arcsOk = arcJumps(p, 'M').key;
  assert.match(calculateSeries(p, 'M').result.warnings.join(), /may change its identity between s2 and s3/);
});
test('CP2-B: a misfit that passes only because the points are widely spaced is said', async () => {
  const p = newProject(), z = sum(ohm(5), arc(2, 1e4), cpe(1e-4, 0.9));
  const bad = (await fitted(p, 'b', z, 'R1-CPE1', ['R1'], {}, { lo: 1, ppd: 5 })).fitResult;
  assert.equal(bad.quality.ok, true); assert.match(bad.quality.passed[0], /5 per decade.*limit is three times/); assert.match(fitConductivity(p, p.spectra[0]).result.warnings.join(), /larger than the scatter/);
  for (const [ppd, noise] of [[5, 0], [5, 0.005], [10, 0.005]]) assert.deepEqual((await fitted(p, 'g', z, 'R1-p(R2,CPE1)-CPE2', ['R2'], {}, { lo: 1, ppd, noise })).fitResult.quality.passed, []);
  assert.equal((await fitted(p, 'h', z, 'R1-CPE1', ['R1'], {}, { lo: 1 })).fitResult.quality.ok, false);
});
test('CP2-C: renumbering is said also when the circuit stays the same', () => {
  const f = { circuit: '', pars: {}, use: [], place: {} }; setCircuit(f, 'R1-p(R2,C1)'); f.use = ['R2'];
  assert.match(setCircuit(f, 'R2-p(R1,C1)'), /numbered by their position.*choices stay with R2/); assert.deepEqual(f.use, ['R2']);
  assert.equal(setCircuit(f, 'R1-p(R2,C1)'), ''); assert.equal(setCircuit(f, ' r1 - p(r2, c1) '), '');
});

/* a project of the present version with a typed, a graphical, a fitted result and a series */
const SIGMA = [0.001402, 0.001947, 0.002706, 0.003675, 0.004599, 0.006249, 0.007794];                // Arrhenius law with 2 % scatter (review CP3-A)
const typedSeries = async (list, units = {}) => {
  const p = newProject();
  for (const [i, s] of list.entries()) { const x = await put(p, `T${i}`, ohm(1), { lo: 1e5, ppd: 1 }); through(x); Object.assign(x.analysis, { method: 'manual', manualR: String(0.01 / s) }); x.group = 'M'; Object.assign(x.temp, { value: String(20 + 10 * i) }, units[i]); x.result = calculate(p, x).result; }
  const o = ensureSeries(p, 'M'); o.settings.source = 'graph'; const r = calculateSeries(p, 'M'); assert.ok(r.result, r.errors?.join()); o.result = r.result; return { p, r: r.result };
};
const whole = async () => {
  const { p } = await typedSeries(SIGMA), x = await fitted(p, 'fit', sum(ohm(5), arc(100, 1e4), cpe(1e-3, 0.9)), 'R1-p(R2,CPE1)-CPE2', ['R2'], {}, { lo: 1 });
  x.analysis.geometry.dThick = '2'; x.fitSigma = fitConductivity(p, x).result; x.analysis.method = 'hf'; x.result = calculate(p, x).result; assert.ok(x.result.flagged); return p;
};
const status = p => { const [h, ...rows] = resultRows(p); return rows.map(r => r[h.indexOf('Status')]); }, seriesStatus = p => seriesRows(p)[1][1];
const EDITS = {
  'typed R and σ': [d => { const r = d.spectra[0].result; r.R /= 10; r.sigma *= 10; r.sigmaSm *= 10; }, 0],
  'geometry and σ': [d => { const r = d.spectra[0].result; r.geometry.thick *= 10; r.sigma *= 10; r.sigmaSm *= 10; }, 0],
  'warnings emptied': [d => { const r = d.spectra[7].result; r.warnings = []; r.flagged = false; }, 7],
  'fitSigma.R and σ': [d => { const r = d.spectra[7].fitSigma; r.R *= 2; r.sigma /= 2; r.sigmaSm /= 2; }, 8],
  'fitResult.R': [d => { d.spectra[7].fitResult.R *= 2; }, 8], 'a fitted parameter': [d => { d.spectra[7].fitResult.params[1].value *= 2; }, 8], 'a standard error': [d => { d.spectra[7].fitResult.params[1].se = null; }, 8],
  'Ea of the series': [d => { d.series[0].result.arr.Ea *= 2; }, 's'], 'Ea in both units': [d => { const a = d.series[0].result.arr; a.Ea *= 2; a.EaEV *= 2; }, 's'],
  'σ of a series point': [d => { d.series[0].result.points[2].sigma *= 10; }, 's'], 'T of a series point': [d => { d.series[0].result.points[2].C += 50; }, 's'],
};
test('CP3: every edited value is kept, marked and not used further, with and without checksums', async () => {
  const p = await whole(), text = saveProject(p), was = (await openProject(text)).project; assert.deepEqual(was.doubts, {}); assert.equal(seriesStatus(was), seriesStatus(p)); assert.deepEqual(status(was), status(p)); assert.ok(!status(was).some(s => /VERIFIED|checksum/.test(s)));
  for (const bare of [false, true]) for (const [name, [change, at]] of Object.entries(EDITS)) {
    const d = JSON.parse(text); change(d); if (bare) { delete d.seals; delete d.doubts; }
    const { project: q, notes } = await openProject(JSON.stringify(d)), tag = `${name}${bare ? ', no checksum' : ''}`;
    assert.match(notes.join(), /NOT VERIFIED/, tag); assert.match(at === 's' ? seriesStatus(q) : status(q)[at], /^NOT VERIFIED/, tag);
    assert.deepEqual([q.spectra.map(x => [x.result, x.fitResult, x.fitSigma]), q.series[0].result], [d.spectra.map(x => [x.result, x.fitResult, x.fitSigma]), d.series[0].result], tag);
    if (at === 0) { assert.match(calculateSeries(q, 'M').errors.join(), /T0: its conductivity is not verified/, tag); assert.match(seriesStatus(q), /^OUT OF DATE/); }
    if (/fitResult|parameter|standard/.test(name)) assert.match(fitConductivity(q, q.spectra[7]).errors[0], /not verified/, tag);
    // the mark survives saving and goes only with a new calculation
    const again = (await openProject(saveProject(q))).project; assert.deepEqual(again.doubts, q.doubts, tag);
    if (at === 0) { const x = again.spectra[0]; x.result = calculate(again, x).result; assert.equal(status(again)[0], 'current', tag); }
    // the mark cannot be removed from the file
    const e = JSON.parse(saveProject(q)); e.doubts = {}; assert.match((await openProject(JSON.stringify(e))).notes.join(), /NOT VERIFIED/, tag);
  }
  const d = JSON.parse(text); d.series[0].result.arr.Ea *= 2; const f = buildFigure((await openProject(JSON.stringify(d))).project, { ...newOptions(), kind: 'arrhenius' }); assert.match(f.errors.join(), /NOT VERIFIED, so no figure/);
});
test('CP3: a project of the frozen candidate opens with its values, a status and without a new fit', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_rc1.kpa.json', import.meta.url), 'utf8'), d = JSON.parse(text), { project: q, notes } = await openProject(text), [pairX, one, cut] = q.spectra;
  assert.deepEqual(q.spectra.map(x => [x.result, x.fitResult, x.fitSigma]), d.spectra.map(x => [x.result, x.fitResult, x.fitSigma])); assert.deepEqual(q.series[0].result, d.series[0].result);
  const s = status(q); assert.deepEqual(s.slice(0, 4), Array(4).fill('OUT OF DATE, saved without checksum'), 'the conductivity tool is a newer one'); assert.match(seriesStatus(q), /^OUT OF DATE/);
  assert.ok(isFitStale(q, pairX)); assert.equal(isFitStale(q, one), false); { const z = fitConductivity(q, one).result; near(z.sigma, one.fitSigma.sigma, 1e-12, 'the same fit gives the same number'); } near(cut.result.R, 5.016, 1e-3); assert.ok(calculate(q, cut).errors); assert.match(notes.join(), /which one is the membrane/);
  // the same tampering as in the review, on the old file
  for (const [change, at] of [[e => { const r = e.spectra[1].result; r.R /= 10; r.sigma *= 10; r.sigmaSm *= 10; }, 1], [e => { e.spectra[1].fitResult.params[1].value *= 2; }, 2], [e => { const r = e.spectra[1].fitSigma; r.R *= 2; r.sigma /= 2; r.sigmaSm /= 2; }, 2], [e => { const a = e.series[0].result.arr; a.Ea *= 2; a.EaEV *= 2; }, 's']]) {
    const e = JSON.parse(text); change(e); const { project: z } = await openProject(JSON.stringify(e)); assert.match(at === 's' ? seriesStatus(z) : status(z)[at], /^NOT VERIFIED/);
  }
});
test('CP4: what the points say about VTF is told, and both fits stay', async () => {
  const { r } = await typedSeries(SIGMA); near(r.vtf.T0, 20, 0.05); near(r.vtf.seT0, 69, 0.05); assert.ok(!r.arr.withheld);
  assert.match(r.warnings.join(), /do not support VTF over Arrhenius/); assert.match(r.warnings.join(), /not distinguished from 0 K/); assert.ok(r.evidence.vtf > r.evidence.arr);
  // AICc written out: n ln(SSR/n) + 2k + 2k(k+1)/(n−k−1), k = 2, from a line fitted here
  const X = SIGMA.map((_, i) => 1 / (293.15 + 10 * i)), Y = SIGMA.map(Math.log), n = 7, mx = X.reduce((a, b) => a + b) / n, my = Y.reduce((a, b) => a + b) / n, m = X.reduce((a, x, i) => a + (x - mx) * (Y[i] - my), 0) / X.reduce((a, x) => a + (x - mx) ** 2, 0);
  near(r.evidence.arr, n * Math.log(Y.reduce((a, y, i) => a + (y - my - m * (X[i] - mx)) ** 2, 0) / n) + 4 + 12 / 4, 1e-6);
  const curved = (await typedSeries([0, 1, 2, 3, 4, 5, 6].map(i => 3 / Math.sqrt(293.15 + 10 * i) * Math.exp(-900 / (293.15 + 10 * i - 180)) * (1 + 0.002 * (-1) ** i)))).r; near(curved.vtf.T0, 180, 0.1);
  assert.match(curved.warnings.join(), /favours VTF over Arrhenius/); assert.ok(!/weakly/.test(curved.warnings.join())); assert.ok(!curved.arr.withheld);
});
test('CP4: mixed units and a missing conductivity are said', async () => {
  const mixed = (await typedSeries(SIGMA.slice(0, 5), { 0: { value: '20', unit: 'K' } })).r; assert.match(mixed.warnings.join(), /in °C and in K. In K: T0 \(20\)/);
  assert.ok(!/and in K/.test((await typedSeries(SIGMA)).r.warnings.join()));
  const p = newProject(), x = await put(p, 'r', sum(ohm(5), cpe(1e-5, 0.9)), { lo: 1 }); x.result = calculate(p, x).result; assert.deepEqual(status(p), ['current, R only, no conductivity']);
});
