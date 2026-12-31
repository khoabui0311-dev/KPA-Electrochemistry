import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
const near = (a, b, tol, m) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol * Math.abs(b), `${m || ''} ${a} vs ${b}`);
/* C (F) and R (Ω) between 0 and 1 V of the capacitor itself; both sides of each switch are recorded (same time), steps on an unequal time grid */
function cap({ C = 2, R = 1, Ic = 0.02, Id = 0.02, n = 3, sign = 1, leak = 1, cut = 0 }) {
  const t = [], V = [], I = []; let T = 0;
  for (let c = 0; c < n; c++) for (const s of [1, -1]) { const i = s > 0 ? Ic * leak : Id, D = C / i * (s > 0 ? leak : 1), stop = cut && c === n - 1 && s < 0 ? 0.3 : 1; for (let k = 0; k <= 200; k++) { const f = (k / 200) ** 1.3 * stop; t.push(+(T + f * D).toFixed(9)); V.push(s > 0 ? f + i * R : 1 - f - i * R); I.push(s * i * sign); } T += D; }
  return { t, V, I };
}
const file = (o, head = ['time (s)', 'V (V)', 'I (mA)'], f = 1e3) => { const d = cap(o); return csv(head, d.t, d.V, d.I.map(x => x * f)); };
const FORM = { type: 'cap', setup: '2E', per: 'mass', mass: '10' };

test('capacitance, ESR, energy and power of a known capacitor at three currents, unequal time grid', async () => {
  const p = newProject(); for (const i of [0.01, 0.02, 0.05]) await add(p, 'gcd', 'gcd', `${i}.csv`, file({ Ic: i, Id: i }));
  const r = await run(p, 'gcd-rate', FORM); assert.equal(r.errors, undefined, r.errors); const T = 'Results at each current';
  near(val(r, 'ESR from the IR drop at all currents'), 1, 1e-3);
  [0.01, 0.02, 0.05].forEach((i, k) => { near(col(r, T, 'Cell capacitance')[k], 200, 2e-3); near(col(r, T, 'Discharge capacity')[k], 200 / 3.6, 2e-3); near(col(r, T, 'Coulombic')[k], 100, 2e-3); const E = 2 * (1 - i - 0.5) / 0.01 / 3.6; near(col(r, T, 'Energy (Wh')[k], E, 3e-3); near(col(r, T, 'Mean power')[k], E * 3600 / (2 / i), 3e-3); });
});
test('the same data with stated current, reversed sign, falling charge voltage and a current density', async () => {
  const d = cap({}), one = async (text, meta, form) => { const p = newProject(); await add(p, 'gcd', 'gcd', 'a.csv', text, meta); return run(p, 'gcd-rate', { ...FORM, ...form }); }, C = r => { assert.equal(r.errors, undefined, r.errors); return col(r, 'Results at each current', 'Cell capacitance')[0]; };
  near(C(await one(csv(['time (s)', 'V (V)'], d.t, d.V), { current: '20', currentUnit: 'mA' })), 200, 2e-3);
  near(C(await one(file({ sign: -1 }), {}, { sign: 'neg' })), 200, 2e-3); assert.match((await one(file({ sign: -1 }), {})).errors[0], /Charging current/);
  near(C(await one(csv(['time (s)', 'V (V)', 'I (mA)'], d.t, d.V.map(v => -v), d.I.map(x => x * 1e3)), {}, { dir: 'down' })), 200, 2e-3);
  near(C(await one(file({}, ['time (s)', 'V (V)', 'I (A/g)'], 100), {}, { mass: '' })), 200, 2e-3); assert.match((await one(file({}, ['time (s)', 'V (V)', 'I (A/g)'], 100), {})).errors[0], /divided twice/);
  assert.match((await one(csv(['time (s)', 'V (V)'], d.t, d.V), {})).errors[0], /no current/); const bare = await one(file({}), {}, { mass: '' }); assert.equal(bare.errors, undefined); assert.match(bare.warnings.join(), /not per mass: the active mass is missing/); assert.match((await one(file({}), {}, { mass: '0' })).errors[0], /above zero/);
});
test('cycling: coulombic efficiency below 100 %, a truncated last cycle is left out and named, time going back refused', async () => {
  let p = newProject(); await add(p, 'gcd', 'gcd', 'a.csv', file({ leak: 1.05, n: 5, cut: 1 }));
  const r = await run(p, 'gcd-cycling', FORM); assert.equal(r.errors, undefined, r.errors); assert.equal(val(r, 'Complete cycles'), 4); near(val(r, 'Mean coulombic efficiency'), 100 / 1.05, 2e-3); near(val(r, 'Retention at cycle 4'), 100, 1e-3); assert.match(r.warnings.join(), /outside a complete cycle/);
  p = newProject(); await add(p, 'gcd', 'gcd', 'b.csv', 'time (s),V (V),I (mA)\n0,0,1\n5,0.5,1\n3,0.6,1\n8,0.7,1\n9,1,1\n10,1.1,1\n'); assert.match((await run(p, 'gcd-cycling', FORM)).errors[0], /goes back at line 4/);
});
test('flow cell: utilization, charge balance, fade; total capacity given twice and different is refused', async () => {
  // 100 mA/cm² on 5 cm², charge at 1.4 V, discharge at 1.1 V, capacity falls 1 % of the first per cycle
  const t = [], V = [], I = []; let T = 0; const Q0 = 400; for (let c = 0; c < 6; c++) { const Q = Q0 * (1 - 0.01 * c); for (const [s, q, v] of [[1, Q / 0.98, 1.4], [-1, Q, 1.1]]) { const D = q / 0.5; for (let k = 0; k <= 60; k++) { t.push(+(T + D * k / 60).toFixed(9)); V.push(v + s * 0.2 * (k / 60 - 0.5)); I.push(s * 0.5); } T += D; } }
  const p = newProject(); await add(p, 'rfb', 'gcd', 'f.csv', csv(['time (s)', 'V (V)', 'I (A)'], t, V, I)); const f = { area: '5', n: '1', conc: '0.5', volCls: '10' };
  const r = await run(p, 'rfb-cycling', f); assert.equal(r.errors, undefined, r.errors);
  near(val(r, 'Mean coulombic efficiency'), 98, 1e-3); near(val(r, 'Mean voltage efficiency'), 100 * 1.1 / 1.4, 1e-3); near(val(r, 'Mean energy efficiency'), 98 * 1.1 / 1.4, 1e-3); near(val(r, 'Utilization, first cycle'), 100 * Q0 / (96485.33 * 0.005), 1e-3); near(val(r, 'Capacity fade per cycle'), 1, 1e-3);
  assert.match((await run(p, 'rfb-cycling', { ...f, Qth: '100' })).errors[0], /disagree/); assert.match((await run(p, 'rfb-cycling', { area: '' })).errors[0], /Membrane area/);
});
test('flow cell: ASR and peak power of a straight line; per-area data are not divided again; Nernst slope at 60 °C; crossover', async () => {
  const j = Array.from({ length: 21 }, (_, k) => k * 0.02), p = newProject(); await add(p, 'rfb', 'iv', 'p.csv', csv(['I (A)', 'V (V)'], j.map(x => x * 5), j.map(x => 1.2 - 0.9 * x)), { area: '5' });
  const r = await run(p, 'rfb-pol', { hi: '300' }); near(col(r, 'Polarization', 'ASR, discharge')[0], 0.9, 1e-6); near(col(r, 'Polarization', 'Peak power')[0], 0.4 * (1.2 - 0.36) * 1e3, 1e-6); assert.match(r.warnings.join(), /true peak is higher/);
  const q = newProject(); await add(q, 'rfb', 'iv', 'p.csv', csv(['j (mA/cm2)', 'V (V)'], j.map(x => x * 1e3), j.map(x => 1.2 - 0.9 * x)), { area: '5' }); assert.match((await run(q, 'rfb-pol')).errors[0], /divided twice/);
  const S = [10, 20, 30, 50, 70, 80, 90], m = 2 * 8.314462618 * 333.15 / 96485.33212, o = newProject(); await add(o, 'rfb', 'ocv', 'o.csv', csv(['SOC (%)', 'V (V)'], S, S.map(s => 1.26 + m * Math.log(s / (100 - s))))); const n = await run(o, 'rfb-ocv', { T: '60', lo: '5', hi: '95' }); near(val(n, 'Apparent n, both sides'), 1, 1e-6); near(val(n, 'E⁰ (voltage at 50 % SOC)'), 1.26, 1e-9);
  const h = Array.from({ length: 401 }, (_, k) => k * 0.1), s = newProject(); await add(s, 'rfb', 'timeE', 's.csv', csv(['time (h)', 'V (V)'], h, h.map(x => (x < 30 ? 1.3 - 0.002 * x : 0.1)))); const c = await run(s, 'rfb-self', { Qth: '100', area: '5' }); near(col(c, 'Self-discharge', 'Crossover current')[0], 100 / 30, 5e-3); near(col(c, 'Self-discharge', 'Voltage loss')[0], -2, 1e-2);
});
