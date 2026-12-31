// 4-band conductivity of a film against known resistors, and what is said when a measurement cannot give it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { add, csv, run, val, col, newProject } from './suite_util.mjs';
import { stepsOf, demoFilm } from '../src/suite/film.mjs';
import { techniqueOf } from '../src/ui/route.mjs';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a / b - 1) <= tol, `${a} vs ${b}`), SIZE = { filmL: '4', filmW: '8', filmD: '50' };
/* steps of mA through R (Ω) with an offset (mV); the first points of each step are still on their way */
const rec = (mA, R, { off = 0, n = 40, drift = 0, settle = true } = {}) => { const t = [], V = [], I = []; mA.forEach((i, s) => { for (let k = 0; k < n; k++) { const late = settle && k < 3 ? 0.05 / (k + 1) : 0; t.push(s * 10 + k / 4); I.push(i * (1 + 0.1 * late)); V.push(i * R * (1 + late + drift * s) + off); } }); return [t, V, I]; };
const film = async (c, meta = SIZE, form = {}, head = ['time (s)', 'Ewe (mV)', 'I (mA)']) => { const p = newProject(); await add(p, 'film', 'film', 'f.csv', csv(head, ...c), meta); return run(p, 'film-4band', form); };
const UP = [10, 20, 10, 30, 20, 40, 30];

test('R, sheet resistance and σ of a known film; offset and settling do not enter', async () => {
  const r = await film(rec(UP, 1.5, { off: 3 })); assert.equal(r.errors, undefined, r.errors);
  near(val(r, 'Resistance between the inner bands'), 1.5, 1e-6); near(val(r, 'Sheet resistance'), 3, 1e-6);          // R·w/L = 1.5·8/4
  near(val(r, 'Electronic conductivity σ'), 1 / (3 * 50e-7), 1e-6); near(col(r, 'Films', 'σ (S/m)')[0], 100 / (3 * 50e-7), 1e-6); near(col(r, 'Films', 'Voltage at zero')[0], 3, 1e-4);
  assert.equal(col(r, 'Current steps', 'Step').length, 7); near(col(r, 'Current steps', 'Power')[0], 10 * 18 / 1000, 1e-6);
  const both = await film(rec([-10, 10, -20, 20], 1.5)); near(val(both, 'Resistance between the inner bands'), 1.5, 1e-6);
});
test('a missing size gives what can be given and names what is missing', async () => {
  const a = await film(rec(UP, 1.5), {}); near(val(a, 'Resistance between the inner bands'), 1.5, 1e-6); assert.equal(val(a, 'Sheet resistance'), null); assert.match(a.warnings.join(), /no sheet resistance: enter the distance of the inner bands, the film width and the film thickness/);
  const b = await film(rec(UP, 1.5), { filmL: '4', filmW: '8' }); near(val(b, 'Sheet resistance'), 3, 1e-6); assert.equal(val(b, 'Electronic conductivity σ'), null);
});
test('the uncertainty joins the scatter of the line and the sizes', async () => {
  const s = r => r.values.find(v => v.name === 'Electronic conductivity σ'), a = s(await film(rec(UP, 1.5), SIZE, { uL: '3', uW: '0', uD: '4' })); near(a.se / a.value, 0.05, 1e-3);
  const y = [10, 20, 30].flatMap((i, k) => Array(10).fill(i * 2 + [1, -2, 1][k])), x = [10, 20, 30].flatMap(i => Array(10).fill(i)), b = await film([x.map((_, i) => i), y, x]); near(b.values[0].se, Math.sqrt(6 / 1 / 200), 1e-6); near(val(b, 'Resistance between the inner bands'), 2, 1e-9);
});
test('swept current, one current, reversed leads, a film that changes, a bent line', async () => {
  const x = Array.from({ length: 401 }, (_, i) => -10 + i / 20), sweep = await film([x.map((_, i) => i), x.map(i => 2 * i + 1), x]); near(val(sweep, 'Resistance between the inner bands'), 2, 1e-9); assert.equal(stepsOf(x), null);
  const few = [1, 2, 3, 4, 5]; near(val(await film([few.map(i => 2 * i), few], SIZE, {}, ['V (mV)', 'I (mA)']), 'Resistance between the inner bands'), 2, 1e-9);
  const one = await film(rec([10], 1.5)); near(val(one, 'Resistance between the inner bands'), 1.5, 1e-6); assert.equal(one.values[0].se, null); assert.match(one.warnings.join(), /only one current/);
  const back = await film(rec(UP, -1.5)); near(val(back, 'Resistance between the inner bands'), 1.5, 1e-6); assert.match(back.warnings.join(), /reversed/);
  assert.match((await film(rec(UP, 1.5, { drift: 0.01 }))).warnings.join(), /at another time/); assert.doesNotMatch((await film(rec(UP, 1.5))).warnings.join(), /another time|straight line|zero current/);
  assert.match((await film([x.map((_, i) => i), x.map(i => i + 0.05 * i ** 3), x])).warnings.join(), /straight line/);
  assert.match((await film(rec(UP, 1.5), SIZE, {}, ['time (s)', 'V (mV)', 'j (mA/cm2)'])).errors[0], /current itself/); assert.match((await film(rec([0], 1.5, { off: 1 }))).errors[0], /current is zero/);
});
test('the example gives the conductivities it was made with', async () => {
  const p = newProject(); for (const f of demoFilm()) await add(p, 'film', f.kind, f.name, f.text, f.meta); const r = await run(p, 'film-4band'); near(col(r, 'Films', 'σ (S/cm)')[0], 1, 1e-4); near(col(r, 'Films', 'σ (S/cm)')[1], 800, 1e-4);
});
test('an EC-Lab constant-current file of a resistor belongs here, one of a cell to charge–discharge', () => {
  const mpt = c => ['EC-Lab ASCII FILE', 'Nb header lines : 6', '', 'Galvanostatic Cycling with Potential Limitation', '', 'time/s\tEwe/V\tI/mA', ...c[0].map((_, i) => c.map(x => x[i]).join('\t'))].join('\n'), V = c => [c[0], c[1].map(v => v / 1000), c[2]];
  assert.equal(techniqueOf(mpt(V(rec(UP, 1.5)))), 'film'); const cell = rec([10, -10, 20, -20], 1.5); assert.equal(techniqueOf(mpt([cell[0], cell[1].map((v, i) => 3.5 + v / 1000 + 0.2 * Math.sin(i / 25)), cell[2]])), 'gcd');
  const cap = rec([10, -10, 10, -10], 1.5); let q = 0; assert.equal(techniqueOf(mpt([cap[0], cap[2].map(i => (q += i / 4000) + i / 1000), cap[2]])), 'gcd');
});
/* the case of the 2.0.1 review: three close currents, 50 mV of offset */
const close = (noise = 0, n = 6) => { let q = 1; const u = () => (q = (q * 16807) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()), t = [], v = [], a = []; [1, 1.01, 1.02].forEach((m, s) => { for (let k = 0; k < n; k++) { t.push(s * n + k); a.push(m + noise * g()); v.push(50 + 50 * m); } }); return [t, v, a]; }, CLOSE = { filmL: '5', filmW: '10', filmD: '100' };
test('close currents that are clearly apart give the slope, not V/I; the offset stays out', async () => {
  for (const [noise, tol] of [[0, 1e-6], [1e-4, 0.01]]) { const r = await film(close(noise), CLOSE); near(val(r, 'Resistance between the inner bands'), 50, tol); near(col(r, 'Films', 'σ (S/cm)')[0], 1000, tol); near(col(r, 'Films', 'σ (S/m)')[0], 1e5, tol); near(col(r, 'Films', 'Voltage at zero')[0], 50, tol); assert.equal(col(r, 'Current steps', 'Step').length, 3); assert.match(r.warnings.join(), /differ by only 1\.\d+ %/); }
});
test('close currents that cannot be told apart give no number; the scatter of one current does', async () => {
  const r = await film(close(2e-3, 100), CLOSE); assert.equal(r.errors, undefined, r.errors); assert.equal(val(r, 'Resistance between the inner bands'), null); assert.equal(val(r, 'Electronic conductivity σ'), undefined); assert.equal(col(r, 'Films', 'σ (S/cm)')[0], null); assert.match(r.warnings.join(), /cannot be told apart/);
  const x = Array.from({ length: 60 }, (_, i) => 10 + 0.05 * ((i * 7919) % 61 / 30 - 1)), one = await film([x.map((_, i) => i), x.map(i => 1.5 * i), x]); near(val(one, 'Resistance between the inner bands'), 1.5, 1e-9); assert.match(one.warnings.join(), /only one current/);
});
