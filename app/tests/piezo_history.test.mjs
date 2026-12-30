// Every press, raw OCV fit and virtual experiment: against closed forms written here and the raw runs of the engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
import { formOfCase } from '../src/suite/simulation.mjs';
import { changeOf } from '../src/suite/simulation_virtual.mjs';
import { isScene } from '../src/suite/scene.mjs';
import { simulate, caseParams } from '../lib/kpa_pzsim.mjs';
const near = (a, b, tol, m) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol, `${m || ''} ${a} vs ${b}`), ok = r => { assert.equal(r.errors, undefined, String(r.errors)); return r; }, table = (r, t) => r.tables.find(q => q.title === t), answer = (r, re) => table(r, 'What the comparison shows (exploratory)').rows.find(x => re.test(x[0]))[1];
/* ramp of a load from 0 to 1 in R seconds, passed through dz/dt = dx/dt − z/τ */
const R = 0.5, z = (u, tau) => (u <= 0 ? 0 : u < R ? tau / R * (1 - Math.exp(-u / tau)) : tau / R * (Math.exp(-(u - R) / tau) - Math.exp(-u / tau))), x = u => Math.min(1, Math.max(0, u / R));
const T = Array.from({ length: 4001 }, (_, i) => +(i * 0.1).toFixed(3)), P = [40, 110, 180, 250, 320], HOLD = 30, noise = i => 2e-3 * Math.sin(i * 12.9898) * Math.cos(i * 78.233);
/* mV: rest value 1, jump and relaxation A, new rest value K; a release is `back` times the reverse of a press */
const volt = (t, { A = 3, K = 0.8, tau = 12, back = 1 } = {}) => 1 + P.reduce((s, p) => s + (A - K) * z(t - p, tau) + K * x(t - p) - back * ((A - K) * z(t - p - HOLD, tau) + K * x(t - p - HOLD)), 0), load = t => 10 * P.reduce((s, p) => s + x(t - p) - x(t - p - HOLD), 0);
const rec = async (o, withLoad = true) => { const p = newProject(); await add(p, 'piezo', 'piezo', 'r.csv', csv(['time (s)', 'voltage (mV)', ...(withLoad ? ['stress (kPa)'] : [])], T, T.map((t, i) => volt(t, o) + noise(i)), ...(withLoad ? [T.map(load)] : []))); return p; };

test('presses: start, rest, hold, voltage before, peak and end of the hold of a closed form; tests that follow from it', async () => {
  const r = ok(await run(await rec(), 'pz-press')), c = n => col(r, 'Presses', n); assert.equal(val(r, 'Presses'), 5); c('Start').forEach((t, i) => near(t, P[i], 0.15)); c('Hold').forEach(t => near(t, HOLD, 0.2)); c('Rest before').slice(1).forEach(t => near(t, 40, 0.2));
  // the peak of a closed form is at the end of the ramp
  P.forEach((p, i) => { const before = volt(p - 5.25), top = volt(p + R); near(c('OCV before')[i], before, 0.03, 'before'); near(c('Peak above')[i], top - before, 0.04, 'peak'); near(c('End of hold')[i], volt(p + HOLD - 0.5) - before, 0.04, 'end'); });
  const todo = table(r, 'What to test next').rows.map(q => q[0]).join(' '); assert.match(todo, /remember the press before/); assert.match(todo, /settle at a new value/); assert.doesNotMatch(todo, /equally hard|push equally/);
  const n = ok(await run(await rec({}, false), 'pz-press', { first: '1' })); assert.match(table(n, 'What to test next').rows.map(q => q[0]).join(' '), /push equally hard/);
});
test('presses: a voltage that has not come back is named, and a false event is refused with both times', async () => {
  const r = ok(await run(await rec({ tau: 60, back: 0.3 }), 'pz-press')); assert.match(r.warnings.join(' '), /did not start from the voltage of the first one/); assert.ok(col(r, 'Presses', 'Steady before').slice(1).includes('no')); assert.equal(col(r, 'Presses', 'Steady before')[0], 'yes');
  const bad = await run(await rec(), 'pz-press', { from: 'manual', manual: [{ ts: '40', type: 'press' }, { ts: '70', type: 'press' }] }); assert.match(bad.errors.join(' '), /40 s and 70 s are both a press/);
});
test('raw OCV: the τ of the chosen model is found and later presses are predicted to the noise; the ranking does not choose', async () => {
  const p = await rec(); assert.match((await run(p, 'pz-raw')).errors.join(' '), /Choose: Model of the voltage/); const r = ok(await run(p, 'pz-raw', { rmodel: 'M1' })), t = table(r, 'Comparison of the models (exploratory)'), row = t.rows.find(q => q[0] === 'M1'); assert.equal(val(r, 'Model chosen by you'), 'M1'); near(val(r, 'Relaxation time'), 12, 0.1); near(row[5], 12, 0.1); assert.equal(row[9], 'yes'); assert.equal(row[10], 'yes'); assert.ok(row[4] < 0.02, `${row[4]}`); assert.ok(val(r, 'Error on the holdout (rms)') < 0.02);
  assert.match(answer(r, /any model/), /as good as the noise/); assert.match(answer(r, /rest value/), /^It looks so/); assert.match(answer(r, /second relaxation/), /^Not shown/); assert.match(answer(r, /mechanism/), /cannot tell/); assert.match(r.warnings.join(' '), /order of the models is exploratory/);
  // a model that is worse stays the chosen one
  const m0 = ok(await run(p, 'pz-raw', { rmodel: 'M0' })); assert.equal(val(m0, 'Model chosen by you'), 'M0'); assert.ok(val(m0, 'Error on the holdout (rms)') > 5 * val(r, 'Error on the holdout (rms)')); assert.deepEqual(table(m0, 'Comparison of the models (exploratory)').rows.map(q => q.slice(0, 10)), t.rows.map(q => q.slice(0, 10)));
  assert.match(answer(ok(await run(await rec({ K: 0 }), 'pz-raw', { rmodel: 'M0' })), /rest value/), /^Not decided/);
});
test('raw OCV without a load: a release unlike a press is found; the number of presses is checked', async () => {
  const p = await rec({ back: 0.4 }, false), r = ok(await run(p, 'pz-raw', { first: '1', rmodel: 'M1', rsplit: 'apart' })); assert.match(answer(r, /reverse/), /^It does not look so/); near(val(r, 'Relaxation time'), 12, 0.5); assert.match(r.warnings.join(' '), /equally strong/); assert.match(r.warnings.join(' '), /Nothing here says how large the force was/);
  assert.match((await run(p, 'pz-raw', { train: '5' })).errors.join(' '), /at most 4/); assert.match((await run(p, 'pz-raw', { train: '3', apart: '2' })).errors.join(' '), /too few/);
});
const FAST = { ...formOfCase('neutral'), nr: '10', nz: '4', hold: '10', levels: '10' };
test('virtual experiment: every run is the engine with one input changed, and its state is carried from press to press', async () => {
  const r = ok(await run(newProject(), 'sim-virtual', { ...FAST, vary: 'rest', v_x_rest: '5 300', vn: '3' })), pk = col(r, 'Runs', 'First peak'), left = col(r, 'Runs', 'OCV before the last');
  [5, 300].forEach((rest, i) => { const s = simulate(caseParams('neutral', { nr: 10, nz: 4, hold: 10, rest, levels: '10, 10, 10' })), at = t => s.V[s.t.findIndex(q => q >= t - 1e-9)] * 1e3, q = caseParams('neutral'), a = q.rest0; near(pk[i], Math.max(...Array.from(s.t, (t, j) => (t > a && t <= a + q.ramp + 10 + 1e-9 ? s.V[j] * 1e3 : -Infinity))) - at(a), 1e-9); near(left[i], at(a + 2 * (2 * q.ramp + 10 + rest)), 1e-9); });
  assert.ok(Math.abs(left[0]) > 3 * Math.abs(left[1])); assert.ok(r.figures.every(f => f.panels.every(q => q.series.every(s => s.kind === 'simulated')))); assert.match(val(r, 'Peak of the first press'), /hardly changes/); assert.ok(table(r, 'What this model cannot show'));
});
test('virtual experiment: a more permeable gel gives more voltage; inputs that are not used and wrong lists are refused', async () => {
  const r = ok(await run(newProject(), 'sim-virtual', { ...FAST, vary: 'kap', v_x_kap: '1e-16 1e-17', vn: '1' })), pk = col(r, 'Runs', 'First peak'); assert.deepEqual(col(r, 'Runs', 'Permeability'), [1e-17, 1e-16]); assert.ok(pk[1] > 3 * pk[0]); assert.match(val(r, 'Peak of the first press'), /grows/); assert.match(r.warnings.join(' '), /changes several at once/);
  for (const [o, re] of [[{ v_x_rest: '5' }, /two different/], [{ vary: 'rp', iface: 'block' }, /interface with a leak/], [{ lkind: 'gradient' }, /press and release/], [{ v_x_rest: '1 2 3 4 5 6 7 8 9' }, /at most 8/]]) assert.match((await run(newProject(), 'sim-virtual', { ...FAST, vary: 'rest', ...o })).errors.join(' '), re);
  assert.equal(changeOf([1, 2, 4], 0), 'grows, 4 times'); assert.equal(changeOf([4, 1, 2], 0), 'changes by 4 times, not in one direction'); assert.equal(changeOf([-1, 1], 0.1), 'changes its sign'); assert.match(changeOf([0, 0], 0.1), /about zero/);
});
test('press a gel: the picture holds the cells of the solver, and the sentences the numbers of the run', async () => {
  const f = { ...FAST, vary: 'none', rest: '20', levels: '10 40' }, r = ok(await run(newProject(), 'sim-virtual', f)), [c] = r.scenes, s = simulate(caseParams('neutral', { nr: 10, nz: 4, hold: 10, rest: 20, levels: '10' })), a = caseParams('neutral').rest0;
  assert.equal(r.scenes.length, 1); assert.ok(isScene(c) && isScene(JSON.parse(JSON.stringify(c)))); assert.deepEqual([...new Set(c.frames.map(q => q.phase))], ['before', 'press', 'hold', 'release', 'rest']);
  const V = t => s.V[s.t.findIndex(q => q >= t - 1e-9)] * 1e3, V0 = V(a); near(val(r, 'Voltage when you press'), Math.max(...c.V), 1e-4); for (const q of c.frames) near(q.V, V(q.t + a) - V0, 0.02 * Math.max(...c.V), `${q.phase} ${q.t}`);
  const top = c.frames.filter(q => q.phase === 'press').at(-1); assert.ok(top.down > 0, 'the press moves down'); assert.ok(top.flow[4] > 0, 'liquid leaves the pressed part'); assert.ok(Math.max(...top.p) > 5 && Math.max(...top.p) < 15);
  assert.match(top.says, /not pushed equally/); assert.match(c.frames.filter(q => q.phase === 'hold').at(-1).says, /% of the voltage is left/); for (const bad of [{ frames: [] }, { V: [1] }, { frames: [{ ...top, p: [1] }] }, { frames: [{ ...top, phase: 'x' }] }]) assert.equal(isScene({ ...c, ...bad }), false);
});
test('press a gel: the reason follows the inputs; a sweep shows its first and last value; a strip has no picture', async () => {
  const says = async o => ok(await run(newProject(), 'sim-virtual', { ...FAST, vary: 'none', rest: '10', ...o })).scenes[0].frames.find(q => q.phase === 'press').says;
  assert.match(await says({ zf: '-1', cf: '0.1' }), /more ions of one sign/); assert.match(await says({ kc: '0.1' }), /electrode reacts/);
  const r = ok(await run(newProject(), 'sim-virtual', { ...FAST, vary: 'level', v_x_level: '5 10 20', vn: '1', rest: '10' })); assert.equal(r.scenes.length, 2); assert.match(r.scenes[0].name, /: 5 /); assert.match(r.scenes[1].name, /: 20 /);
  assert.equal(ok(await run(newProject(), 'sim-virtual', { ...FAST, geo: '1d', vary: 'none', rest: '10', nz: '12' })).scenes, undefined);
});
/* presses with different holds and long rests; `back`: size of a release against a press */
const HOLDS = [30, 6, 60, 10, 15], holds = async (back, tau = 12) => {
  const at = HOLDS.map((h, i) => 20 + HOLDS.slice(0, i).reduce((s, v) => s + v + 120, 0)), t = Array.from({ length: 7500 }, (_, i) => +(i * 0.1).toFixed(3)), p = newProject();
  await add(p, 'piezo', 'piezo', 'h.csv', csv(['time (s)', 'voltage (mV)', 'stress (kPa)'], t, t.map((s, i) => 1 + at.reduce((v, a, j) => v + 3 * z(s - a, tau) - 3 * back * z(s - a - HOLDS[j], tau), 0) + noise(i)), t.map(s => at.reduce((v, a, j) => v + 10 * (x(s - a) - x(s - a - HOLDS[j])), 0)))); return ok(await run(p, 'pz-press'));
};
test('hold time: one relaxation gives 1 − exp(−hold/τ) and its τ; a weak release is named; equal holds suggest the test', async () => {
  const r = await holds(1); near(val(r, 'τ from the hold time'), 12, 0.3); const l = table(r, 'Hold time and the release').rows; assert.deepEqual(l.map(q => Math.round(q[1])), [6, 10, 15, 30, 60]); l.forEach(q => near(q[2], 1 - Math.exp(-q[1] / 12), 0.02)); assert.doesNotMatch(r.warnings.join(' '), /does not follow one relaxation/);
  assert.doesNotMatch(table(r, 'What to test next').rows.map(q => q[0]).join(' '), /reverse of a press/); assert.match((await holds(0.2)).warnings.join(' '), /does not follow one relaxation/);
  const same = ok(await run(await rec(), 'pz-press')); assert.equal(table(same, 'Hold time and the release'), undefined); assert.match(table(same, 'What to test next').rows.map(q => q.join(' ')).join(' '), /1 − exp\(−hold\/τ\)/); col(same, 'Presses', 'Negative to').forEach((v, i) => assert.ok(v < 1 - Math.exp(-HOLD / 12), `${i} ${v}`));
});
test('hold time: a voltage that goes negative during the hold is not taken for the effect of the release', async () => {
  const n = ok(await run(await rec({ K: -1, back: 1 }), 'pz-press')); assert.match(n.warnings.join(' '), /while the gel was still held/); col(n, 'Presses', 'Of that').forEach(v => assert.ok(v > 0.1)); assert.equal(table(n, 'Hold time and the release'), undefined);
});
test('a press without a hold is a press and a release', async () => {
  const at = [20, 80, 140, 200], hold = [1, 5, 10, 20], t = Array.from({ length: 2600 }, (_, i) => +(i * 0.1).toFixed(3)), on = s => at.reduce((v, a, j) => v + x(s - a) - x(s - a - hold[j]), 0), p = newProject();
  await add(p, 'piezo', 'piezo', 'p.csv', csv(['time (s)', 'voltage (mV)', 'stress (kPa)'], t, t.map((s, i) => 1 + at.reduce((v, a, j) => v + 3 * z(s - a, 5) - 3 * z(s - a - hold[j], 5), 0) + noise(i)), t.map(s => 10 * on(s)))); const r = ok(await run(p, 'pz-press')); assert.equal(val(r, 'Presses'), 4); col(r, 'Presses', 'Hold').forEach((h, i) => near(h, hold[i], 0.2));
});
/* a press at 5 s and its release at 6 s, typed; press: response while pressed, release: response after it (mV) */
const shortPress = async (dt, { press = 3, release = -10, load = false } = {}) => {
  const t = Array.from({ length: Math.round(30 / dt) + 1 }, (_, i) => +(i * dt).toFixed(4)), v = t.map(s => (s < 5 ? 0 : s < 6 - 1e-9 ? press * Math.min(1, (s - 5) / 0.3) : release * Math.exp(-(s - 6) / 2))), p = newProject();
  await add(p, 'piezo', 'piezo', 's.csv', csv(['time (s)', 'voltage (mV)', ...(load ? ['stress (kPa)'] : [])], t, v, ...(load ? [t.map(s => 10 * (x((s - 5) * 2.5) - x((s - 6) * 2.5)))] : [])));
  return run(p, 'pz-press', load ? {} : { loadFrom: 'none', from: 'manual', manual: [{ ts: '5', type: 'press' }, { ts: '6', type: 'release' }], hpre: '4' });
};
test('short press: the peak lies before the release; the larger answer to the release is given apart, not as the peak', async () => {
  for (const sign of [1, -1]) { const r = ok(await shortPress(0.1, { press: 3 * sign, release: -10 * sign })); near(col(r, 'Presses', 'Peak above')[0], 3 * sign, 1e-9); assert.ok(col(r, 'Presses', 'Time to peak')[0] < 1); near(col(r, 'Presses', 'After the release')[0], -10 * sign, 1e-9); assert.equal(col(r, 'Presses', 'End of hold')[0], null); }
  const l = ok(await shortPress(0.1, { load: true })); near(col(l, 'Presses', 'Peak above')[0], 3, 1e-9); near(col(l, 'Presses', 'After the release')[0], -10, 1e-9);
});
test('short press: with too few points before the release no peak is given', async () => {
  assert.match((await shortPress(0.5)).errors.join(' '), /fewer than 3 points lie between each press and its release/);
});
