// Charge–discharge files whose current changes inside a discharge or between cycles, and files with holes: what is added up
// stays, what needs one constant current is withheld. Expected values are those of the capacitor written out here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';

const near = (a, b, rel, m = '') => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= rel * Math.abs(b), `${m} ${a} vs ${b}`), said = (r, re) => r.warnings.some(w => re.test(w));
/* C 2 F, R 1 Ω; steps [current A, seconds]; both sides of every switch are recorded; noise relative to the current; skip(t) leaves lines out */
function record(steps, { noise = 0, skip = () => false, C = 2, R = 1, cur = true, unit = 'mA', f = 1e3 } = {}) {
  const t = [], V = [], I = []; let T = 0, q = 0, a = 3; const u = () => { a = (a * 16807) % 2147483647; return 2 * a / 2147483647 - 1; };
  for (const [i, s] of steps) { for (let k = 0; k <= 100; k++) { const x = T + s * k / 100; if (k && k < 100 && skip(x)) continue; t.push(+x.toFixed(6)); V.push(+((q + i * s * k / 100) / C + i * R).toFixed(9)); I.push(i * f * (1 + noise * u())); } T += s; q += i * s; }
  return cur ? csv(['time (s)', 'V (V)', `I (${unit})`], t, V, I) : csv(['time (s)', 'V (V)'], t, V);
}
const up = [0.02, 100], down = [-0.02, 100], step = [[-0.02, 80], [-0.005, 80]], FORM = { type: 'cap', setup: '2E', per: 'none', rest: false };
const go = async (text, id = 'gcd-rate', form = FORM, meta = {}, tech = 'gcd') => { const p = newProject(); await add(p, tech, 'gcd', 'a.csv', text, meta); const r = await run(p, id, form); assert.equal(r.errors, undefined, r.errors); return r; };

test('20 to 5 mA inside the discharge: charge and energy stay, capacitance and any advice on the cell are withheld', async () => {
  for (const R of [0, 1]) for (const noise of [0, 0.01]) for (const type of ['cap', 'bat']) {
    const r = await go(record([up, ...step, up, ...step], { R, noise }), 'gcd-rate', { ...FORM, type }); near(col(r, 'Results at each current', 'Discharge capacity')[0], 2 / 3.6, 5e-3); near(col(r, 'Results at each current', 'Coulombic')[0], 100, 5e-3); near(col(r, 'Results at each current', 'Discharge time')[0], 160, 1e-6);
    assert.ok(said(r, /recorded current changes inside the discharge \((20|19\.\d+|20\.\d+) mA to (5|4\.9\d*|5\.0\d*) mA between lines/), r.warnings.join('\n')); assert.ok(!said(r, /Consider "battery"|single capacitance|straight line/)); if (type === 'cap') assert.equal(col(r, 'Results at each current', 'Cell capacitance')[0], null);
  }
});
test('constant current with readings that scatter is not a step: the known results stay', async () => {
  for (const noise of [0, 0.01, 0.05]) { const r = await go(record([up, down, up, down], { noise })); assert.ok(!said(r, /recorded current changes/), `${noise}`); near(col(r, 'Results at each current', 'Cell capacitance')[0], 2, 0.02); near(col(r, 'Results at each current', 'Discharge capacity')[0], 2 / 3.6, 0.01); }
});
test('a charge with two currents, and rests in the file, change nothing for the discharge', async () => {
  const r = await go(record([[0.02, 50], [0.01, 100], [0, 30], down, [0, 30], [0.02, 50], [0.01, 100], [0, 30], down]), 'gcd-rate', { ...FORM, rest: true }); assert.ok(!said(r, /recorded current changes/)); near(col(r, 'Results at each current', 'Cell capacitance')[0], 2, 1e-3); near(col(r, 'Results at each current', 'Coulombic')[0], 100, 1e-3); near(val(r, 'ESR from the IR drop at all currents') ?? col(r, 'Results at each current', 'ESR')[0], 1, 1e-3);
});
test('a hole in the recording is named with its lines and its share of the charge; no value is changed', async () => {
  const r = await go(record([up, down, up, down], { skip: x => x > 330 && x < 370 })); assert.ok(said(r, /nothing is recorded for 40 s between lines \d+ and \d+ of the discharge.*40 % of the charge/), r.warnings.join('\n')); near(col(r, 'Results at each current', 'Discharge capacity')[0], 2 / 3.6, 1e-6); assert.ok(!said(await go(record([up, down, up, down])), /nothing is recorded/));
});
test('cycles at different currents: no fade, retention with a warning, the current of each cycle in the table; one current as before', async () => {
  const C = [...Array(3)].flatMap(() => [up, down]), slow = [...Array(3)].flatMap(() => [[0.01, 200], [-0.01, 200]]), f = { ...FORM, type: 'bat' };
  const r = await go(record([...C, ...slow]), 'gcd-cycling', f); assert.equal(val(r, 'Capacity fade per cycle'), undefined); assert.ok(said(r, /not discharged at one current \(10 to 20 mA/)); const I = col(r, 'Cycles', 'Mean discharge current'); near(I[0], 20, 1e-6); near(I.at(-1), 10, 1e-6); near(col(r, 'Cycles', 'Coulombic')[4], 100, 1e-6);
  const one = await go(record([...C, ...C]), 'gcd-cycling', f); assert.ok(Math.abs(val(one, 'Capacity fade per cycle')) < 1e-6); assert.ok(!said(one, /one current/));
  const cap = await go(record([up, down, up, ...step, up, down]), 'gcd-cycling', FORM); assert.deepEqual(col(cap, 'Cycles', 'Capacitance').map(x => x === null), [false, true, false]); assert.deepEqual(col(cap, 'Cycles', 'Retention').map(x => x === null), [false, true, false]);
  const first = await go(record([up, ...step, up, down, up, down]), 'gcd-cycling', FORM); assert.deepEqual(col(first, 'Cycles', 'Retention'), [null, null, null], 'cycle 2 does not become the reference in silence');
  const flow = await go(record([...C, ...slow], { unit: 'mA/cm2' }), 'rfb-cycling', { area: '5', rest: false }, {}, 'rfb'); assert.ok(said(flow, /not discharged at one current \(50 to 100 mA/), flow.warnings.join('\n')); near(col(flow, 'Cycles', 'Mean discharge current')[0], 100, 1e-6); assert.equal(val(flow, 'Utilization, first cycle'), null, 'no n is assumed');
});
test('without a current column a curved discharge gets no advice on the type of cell', async () => {
  const t = [], V = []; let T = 0; for (let c = 0; c < 2; c++) for (const d of [1, -1]) { for (let k = 0; k <= 50; k++) { t.push(T + 2 * k); V.push((d > 0 ? k / 50 : 1 - k / 50) ** 3); } T += 100; }
  const r = await go(csv(['time (s)', 'V (V)'], t, V), 'gcd-rate', FORM, { current: '20', currentUnit: 'mA' }); assert.ok(said(r, /not a straight line.*cannot be excluded, and no other type of cell is suggested/), r.warnings.join('\n')); assert.ok(!said(r, /Consider "battery"/));
});
