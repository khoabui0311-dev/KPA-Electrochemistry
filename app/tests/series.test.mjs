import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate } from '../src/analysis.mjs';
import { temperature, ensureSeries, calculateSeries, isSeriesStale, arrheniusAt, vtfAt, temperaturePanel } from '../src/series.mjs';

// constants written out here (CODATA 2018), not taken from the tool
const R = 8.31446261815324, F = 96485.33212, rel = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`);
const TXT = 'f/Hz,Re/Ohm,Im/Ohm\n100,1,-1\n10,2,-2\n1,3,-3\n';
/* typed resistances that give sigma(C); [C, sigma, change?] */
async function series(list, settings = {}) {
  const p = newProject();
  for (const [C, sigma, change] of list) {
    const [x] = await addImport(p, { name: `s${p.nextId}.csv`, bytes: new TextEncoder().encode(TXT), source: 'file', settings: suggest(TXT) });
    x.group = 'M'; x.temp.value = String(C); x.analysis.method = 'manual'; x.analysis.manualR = String(100e-4 / (sigma * 2));
    Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '2' }); change?.(x);
    x.result = calculate(p, x).result;
  }
  Object.assign(ensureSeries(p, 'M').settings, { source: 'graph', ...settings });
  return { p, o: p.series[0], run: () => calculateSeries(p, 'M', new Date(0)) };
}
const arr = (s0, Ea) => C => s0 * Math.exp(-Ea / (R * (C + 273.15))), vtf = (A, B, T0) => C => A / Math.sqrt(C + 273.15) * Math.exp(-B / (C + 273.15 - T0));
const TEMPS = [25, 40, 55, 70, 85, 100];

test('Arrhenius: known Ea in kJ/mol and eV, and no VTF where T₀ is not determined', async () => {
  const s = arr(40, 25000), r = (await series(TEMPS.map(C => [C, s(C)]))).run().result;
  rel(r.arr.Ea, 25000, 1e-9); rel(r.arr.EaEV, 25000 / F, 1e-8); rel(r.arr.s0, 40, 1e-8); assert.match(r.vtf.withheld, /T₀/);
  rel(arrheniusAt(r.arr, 60), s(60), 1e-9);
  const t = (await series(TEMPS.map(C => [C, s(C) / (C + 273.15)]), { arrForm: 'sT' })).run().result; rel(t.arr.Ea, 25000, 1e-9); rel(arrheniusAt(t.arr, 60), s(60) / 333.15, 1e-9);
});
test('VTF: known A, B and T₀, free and fixed', async () => {
  const s = vtf(5, 900, 190), pts = TEMPS.map(C => [C, s(C)]), r = (await series(pts)).run().result;
  rel(r.vtf.B, 900, 1e-5); rel(r.vtf.T0, 190, 1e-5); rel(r.vtf.A, 5, 1e-4); rel(vtfAt(r.vtf, 60), s(60), 1e-8);
  const fixed = (await series(pts, { t0Mode: 'fixed', t0: '190' })).run().result; rel(fixed.vtf.B, 900, 1e-9); assert.equal(fixed.vtf.seT0, null);
  const tg = (await series(pts, { t0Mode: 'tg', tg: '-33.15', offset: '50' })).run().result; rel(tg.vtf.T0, 190, 1e-12); rel(tg.vtf.B, 900, 1e-9);
});
test('noisy data: a T₀ the points do not determine is withheld, not reported', async () => {
  const s = vtf(5, 900, 190), wobble = [1.03, 0.97, 1.02, 0.98, 1.03, 0.97], r = (await series(TEMPS.map((C, i) => [C, s(C) * wobble[i]]))).run().result;
  assert.ok(r.vtf.withheld || r.vtf.seT0 < 0.5 * (298.15 - r.vtf.T0)); assert.ok(r.arr.Ea > 0 && r.arr.seEa > 0);
});
test('°C and K give the same answer; bad temperatures are refused', async () => {
  const s = arr(40, 25000), a = (await series(TEMPS.map(C => [C, s(C)]))).run().result, b = (await series(TEMPS.map(C => [(C + 273.15).toFixed(2), s(C), x => { x.temp.unit = 'K'; }]))).run().result;
  rel(b.arr.Ea, a.arr.Ea, 1e-9);
  assert.deepEqual(temperature({ value: '-20.5', unit: 'C' }), { C: -20.5 }); assert.deepEqual(temperature({ value: '', unit: 'C' }), { empty: true });
  for (const [value, unit] of [['-300', 'C'], ['0', 'K'], ['25,5', 'C'], ['x', 'C'], ['1-2', 'C'], [',5', 'C']]) assert.ok(temperature({ value, unit }).error, value);
});
test('too few temperatures and falling conductivity: no activation energy', async () => {
  const s = arr(40, 25000);
  let r = (await series([25, 60].map(C => [C, s(C)]))).run().result; assert.match(r.arr.withheld, /at least 3/); assert.ok(r.vtf.withheld);
  r = (await series([25, 60, 90].map(C => [C, s(C)]))).run().result; rel(r.arr.Ea, 25000, 1e-9); assert.match(r.vtf.withheld, /at least 4/);
  r = (await series([25, 25.3, 60, 60.2].map(C => [C, s(C)]))).run().result; assert.match(r.arr.withheld, /only 2 different/);
  r = (await series([25, 60, 90].map((C, i) => [C, 0.01 / (i + 1)]))).run().result; assert.match(r.arr.withheld, /does not rise/);
});
test('repeats, heating and cooling, and unstable repeats', async () => {
  const s = arr(40, 25000), r = (await series([[25, s(25)], [25, s(25) * 1.002], [60, s(60)], [90, s(90)], [60, s(60) * 1.1]])).run().result;
  assert.equal(r.points.length, 4); assert.equal(r.points[0].members.length, 2); assert.match(r.warnings.join(), /60\.0 °C.*heating and cooling/);
  const heat = (await series([[25, s(25)], [60, s(60)], [90, s(90)], [60, 1], [25, 1]], { branch: 'heating' })).run().result; rel(heat.arr.Ea, 25000, 1e-9);
  const bad = (await series([[25, s(25)], [60, s(60)], [60, s(60) * 1.2], [60, s(60) * 0.8], [90, s(90)], [100, s(100)]])).run().result; assert.match(bad.warnings.join(), /60\.0 °C: 3 values not stable/); rel(bad.arr.Ea, 25000, 1e-9);
});
test('inputs are checked: geometry kinds, missing or old conductivities, source', async () => {
  const s = arr(40, 25000), three = [25, 60, 90];
  const kind = await series(three.map((C, i) => [C, s(C), x => { if (i === 1) Object.assign(x.analysis.geometry, { kind: 'in', gap: '1', width: '1' }); }])); assert.match(kind.run().errors.join(), /cannot be combined/);
  const size = await series(three.map((C, i) => [C, s(C), x => { if (i === 1) { x.analysis.geometry.area = '4'; x.analysis.manualR = String(100e-4 / (s(C) * 4)); } }])), r = size.run().result; assert.match(r.warnings.join(), /same geometry/); rel(r.arr.Ea, 25000, 1e-9);
  const t = await series(three.map(C => [C, s(C)])); t.p.spectra[1].analysis.geometry.thick = '120'; assert.match(t.run().errors.join(), /out of date/);
  t.p.spectra[1].result = null; assert.match(t.run().errors.join(), /no conductivity/); t.o.settings.source = ''; assert.match(t.run().errors.join(), /Choose which/); t.o.settings.source = 'fit'; assert.match(t.run().errors.join(), /circuit fit yet/);
});
test('fit range, stale state and figures', async () => {
  const s = arr(40, 25000), { p, o, run } = await series([...TEMPS.map(C => [C, s(C)]), [120, 1]], { tmax: '100' }), r = o.result = run().result;
  rel(r.arr.Ea, 25000, 1e-9); assert.equal(r.points.at(-1).used, false); assert.equal(isSeriesStale(p, o), false);
  const g = temperaturePanel('arrhenius', [{ group: 'M', slot: 0, result: r }], { perM: true }).panel; rel(g.series[0].points[0].x, 1000 / 298.15, 1e-12); rel(g.series[0].points[0].y, 100 * s(25), 1e-12); assert.equal(g.series[0].points.at(-1).open, true);
  assert.ok(g.series[1].points.every(q => q.x >= 1000 / 373.15 - 1e-9 && q.x <= 1000 / 298.15 + 1e-9), 'no curve outside the fitted temperatures');
  assert.match(temperaturePanel('vtf', [{ group: 'M', slot: 0, result: r }]).missing[0], /no VTF fit/);
  p.spectra[0].temp.value = '26'; assert.equal(isSeriesStale(p, o), true); p.spectra[0].temp.value = '25'; assert.equal(isSeriesStale(p, o), false);
  p.spectra[0].analysis.geometry.thick = '90'; assert.equal(isSeriesStale(p, o), true, 'the conductivity below it is old');
});
