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
/* steps of constant current, one line every 10 s: [charge current, discharge current (A), capacity (C)] for each cycle */
function steps(list) {
  const t = [], V = [], I = []; let T = 0;
  for (const [ic, id, Q] of list) for (const [s, i] of [[1, ic], [-1, id]]) { const D = Q / i, n = Math.round(D / 10); for (let k = 0; k <= n; k++) { t.push(+(T + D * k / n).toFixed(6)); V.push(s > 0 ? 3.35 + 0.3 * k / n : 3.55 - 0.3 * k / n); I.push(s * i * 1e3); } T += D; }
  return csv(['time (s)', 'V (V)', 'I (mA)'], t, V, I);
}
const BAT = { type: 'bat', setup: '2E', per: 'none' }, TABLE = 'Results at each current';
test('the current of a file is that of the discharge, also after a slower charge, and that of the cycle in use', async () => {
  const p = newProject(); for (const i of [0.04, 0.01, 0.02]) await add(p, 'gcd', 'gcd', `${i * 1e3}.csv`, steps([[0.001, i, 10], [0.001, i, 10]]));
  const r = await run(p, 'gcd-rate', { ...BAT, theory: 'value', capth: '100', mact: '10' }); assert.equal(r.errors, undefined, r.errors);
  assert.deepEqual(col(r, TABLE, 'Current'), [10, 20, 40]); col(r, 'C-rate and utilization', 'C-rate').forEach((x, i) => near(x, [10, 20, 40][i], 1e-9));
  const q = newProject(); await add(q, 'gcd', 'gcd', 'rate.csv', steps([[0.001, 0.01, 10], [0.001, 0.02, 9.5], [0.001, 0.04, 9]]));
  assert.deepEqual(col(await run(q, 'gcd-rate', { ...BAT, cycle: 'n', cycleN: '2' }), TABLE, 'Current'), [20]); assert.deepEqual(col(await run(q, 'gcd-rate', { cycle: 'last' }), TABLE, 'Current'), [40]); assert.match((await run(q, 'gcd-rate', { cycle: 'avg' })).warnings.join(), /averaged cycles were discharged at different currents \(10 to 40 mA\)/);
  const f = newProject(); await add(f, 'rfb', 'gcd', 'f.csv', steps(Array(3).fill([0.1, 0.5, 100]))); const c = await run(f, 'rfb-cycling', { area: '5', n: '1', conc: '0.5', volCls: '10', flow: '20' });
  near(val(c, 'Current density'), 100, 1e-9); near(val(c, 'Stoichiometric flow factor'), 20 / 60000 * 0.5 * 96485.33 / 0.5, 1e-6);
});
test('formation cycles at another current do not hold back the fade of the cycles after them', async () => {
  const p = newProject(); await add(p, 'gcd', 'gcd', 'c.csv', steps([[0.001, 0.001, 10], [0.001, 0.001, 10], ...Array.from({ length: 11 }, (_, i) => [0.01, 0.01, 9.5 - 0.095 * i])]));
  const all = await run(p, 'gcd-cycling', { ...BAT, fadeFrom: '1' }); assert.equal(val(all, 'Capacity fade per cycle'), undefined); assert.match(all.warnings.join(), /no fade is given/);
  const r = await run(p, 'gcd-cycling', { fadeFrom: '3' }); near(val(r, 'Capacity fade per cycle'), 1, 1e-6); assert.match(r.warnings.join(), /Retention then follows the current as well as the ageing\. The fade line from cycle 3 is at one current/);
});
test('no current at 1C when the capacity it rests on is not known', async () => {
  const L = ['time (s),V (V),I (mA)']; let T = 0; for (let c = 0; c < 2; c++) for (const s of [1, -1]) for (let k = 0; k < 6; k++) { L.push(`${T},${s > 0 ? 3 + 0.1 * k : 3.5 - 0.1 * k},${s * 10}`); T += 100; }
  const p = newProject(); await add(p, 'gcd', 'gcd', 'c.csv', `${L.join('\n')}\n`); const r = await run(p, 'gcd-rate', { ...BAT, oneC: 'low' }); assert.equal(r.errors, undefined, r.errors);
  assert.match(r.warnings.join(), /No C-rate is given/); assert.equal(val(r, 'Current at 1C'), undefined);
});
test('flow cell: ASR and peak power of a straight line; per-area data are not divided again; Nernst slope at 60 °C; crossover', async () => {
  const j = Array.from({ length: 21 }, (_, k) => k * 0.02), p = newProject(); await add(p, 'rfb', 'iv', 'p.csv', csv(['I (A)', 'V (V)'], j.map(x => x * 5), j.map(x => 1.2 - 0.9 * x)), { area: '5' });
  const r = await run(p, 'rfb-pol', { hi: '300' }); near(col(r, 'Polarization', 'ASR, discharge')[0], 0.9, 1e-6); near(col(r, 'Polarization', 'Peak power')[0], 0.4 * (1.2 - 0.36) * 1e3, 1e-6); assert.match(r.warnings.join(), /true peak is higher/);
  const q = newProject(); await add(q, 'rfb', 'iv', 'p.csv', csv(['j (mA/cm2)', 'V (V)'], j.map(x => x * 1e3), j.map(x => 1.2 - 0.9 * x)), { area: '5' }); assert.match((await run(q, 'rfb-pol')).errors[0], /divided twice/);
  const S = [10, 20, 30, 50, 70, 80, 90], m = 2 * 8.314462618 * 333.15 / 96485.33212, o = newProject(); await add(o, 'rfb', 'ocv', 'o.csv', csv(['SOC (%)', 'V (V)'], S, S.map(s => 1.26 + m * Math.log(s / (100 - s))))); const n = await run(o, 'rfb-ocv', { T: '60', lo: '5', hi: '95' }); near(val(n, 'Apparent n, both sides'), 1, 1e-6); near(val(n, 'E⁰ (voltage at 50 % SOC)'), 1.26, 1e-9);
  const h = Array.from({ length: 401 }, (_, k) => k * 0.1), s = newProject(); await add(s, 'rfb', 'timeE', 's.csv', csv(['time (h)', 'V (V)'], h, h.map(x => (x < 30 ? 1.3 - 0.002 * x : 0.1)))); const c = await run(s, 'rfb-self', { Qth: '100', area: '5' }); near(col(c, 'Self-discharge', 'Crossover current')[0], 100 / 30, 5e-3); near(col(c, 'Self-discharge', 'Voltage loss')[0], -2, 1e-2);
});
