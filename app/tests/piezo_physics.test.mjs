// Raw OCV fits and synchronized recordings: what a fit is allowed to see, curves that no fit can tell apart, uneven and missing
// points, and files. All data are calculated here from closed forms; they test the arithmetic and say nothing about a material.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
import { fitRaw, before, sharesOf, pressesOf, LADDER } from '../src/suite/piezo_history.mjs';
const near = (a, b, tol, m) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol, `${m || ''} ${a} vs ${b}`), ok = r => { assert.equal(r.errors, undefined, String(r.errors)); return r; }, table = (r, t) => r.tables.find(q => q.title === t);
const COMPARE = 'Comparison of the models (exploratory)';
/* a ramp from 0 to 1 in R seconds, passed through dz/dt = dx/dt − z/τ */
const z = (u, tau, R) => (u <= 0 ? 0 : u < R ? tau / R * (1 - Math.exp(-u / tau)) : tau / R * (Math.exp(-(u - R) / tau) - Math.exp(-u / tau))), x = (u, R) => Math.min(1, Math.max(0, u / R));
/* presses [[start, hold], …]; V in mV: rest value 1, A·z + K·x */
const wave = (t, P, { A = 3, K = 0.8, tau = 6, R = 2 } = {}) => P.reduce((s, [a, h]) => s + A * (z(t - a, tau, R) - z(t - a - h, tau, R)) + K * (x(t - a, R) - x(t - a - h, R)), 1), force = (t, P, R = 2) => P.reduce((s, [a, h]) => s + x(t - a, R) - x(t - a - h, R), 0);
const grid = (end, dt = 0.1) => Array.from({ length: Math.round(end / dt) + 1 }, (_, i) => +(i * dt).toFixed(4)), noise = i => 1e-3 * Math.sin(i * 12.9898) * Math.cos(i * 78.233);
const typed = P => ({ from: 'manual', loadFrom: 'none', manual: P.flatMap(([a, h]) => [{ ts: String(a), type: 'press' }, { ts: String(+(a + h).toFixed(4)), type: 'release' }]) });

/* ---------- what the fit may see ---------- */
const P = [[20, 10], [70, 10], [120, 10], [170, 10], [220, 10]];
const fitOf = r => ({ values: r.values.filter(v => /Relaxation|Duration|Error in the fit/.test(v.name)).map(v => v.value), rows: table(r, COMPARE).rows.map(q => [q[0], q[3], q[5], q[6]]) });
const recorded = async (list, form, { scale = () => 1, tail = 0, load = false } = {}) => {
  const p = newProject(), t = grid(280 + tail), cut = list[3][0] - 0.5; await add(p, 'piezo', 'piezo', 'r.csv', csv(['time (s)', 'voltage (mV)', ...(load ? ['stress (kPa)'] : [])], t, t.map((v, i) => (v < cut ? 1 : scale(v)) * wave(v, list) + noise(i)), ...(load ? [t.map(v => 10 * force(v, list) * (v < cut ? 1 : scale(v)))] : []))); return ok(await run(p, 'pz-raw', { rmodel: 'M1', train: '3', apart: '1', ...(load ? {} : typed(list)), ...form }));
};
test('leakage: a later hold of 0.2 s instead of 10 s leaves every fitted number of every model as it was (review of 2.0.1)', async () => {
  const a = await recorded(P), short = P.map((q, i) => (i === 3 ? [q[0], 0.2] : q)), b = await recorded(short); near(val(a, 'Relaxation time'), 6, 0.05); near(val(a, 'Duration of a press'), 2, 0.05); assert.deepEqual(fitOf(b), fitOf(a));
  // and in the holdout
  assert.deepEqual(fitOf(await recorded(P.map((q, i) => (i === 4 ? [q[0], 0.2] : q)))), fitOf(a));
});
test('leakage: size, sign, length and noise of later data do not reach the fit; with a recorded load neither does its largest value', async () => {
  const a = await recorded(P); for (const o of [{ scale: () => 5 }, { scale: () => -1 }, { scale: v => 1 + 0.5 * Math.sin(v) }, { tail: 400 }]) assert.deepEqual(fitOf(await recorded(P, {}, o)), fitOf(a), JSON.stringify(o));
  const l = await recorded(P, { rdrift: '1' }, { load: true }), m = await recorded(P, { rdrift: '1' }, { load: true, scale: () => 4, tail: 100 }); near(val(l, 'Relaxation time'), 6, 0.05); assert.deepEqual(fitOf(m), fitOf(l));
});
test('leakage: the holdout is named, changes only its own error, and its error is given for the chosen model alone', async () => {
  const a = await recorded(P), b = await recorded(P, {}, { scale: v => (v < 219.5 ? 1 : 3) }), H = 'Error on the holdout (rms)'; assert.deepEqual(table(b, COMPARE), table(a, COMPARE)); assert.deepEqual(table(b, 'What the comparison shows (exploratory)'), table(a, 'What the comparison shows (exploratory)')); assert.ok(val(b, H) > 100 * val(a, H)); assert.ok(val(a, H) < 2e-3);
  assert.ok(!table(a, COMPARE).columns.some(c => /holdout/i.test(c))); assert.match(table(a, COMPARE).note, /holdout \(press 5\) is not used here/); assert.match(a.warnings.join(' '), /order of the models is exploratory/); assert.match(a.warnings.join(' '), /independent only until you use it/);
  const none = await recorded(P, { apart: '0' }); assert.equal(val(none, H), null); assert.match(none.warnings.join(' '), /No press was kept apart/);
});
test('the fit is given its own presses only; shares of the presses', () => {
  const t = Float64Array.from(grid(280)), q = { t, V: Float64Array.from(t, v => wave(v, P) / 1e3), X: null }, cut = before(q, 168), l = pressesOf(cut, P.slice(0, 3).flatMap(([a, h]) => [{ ts: a, type: 'press' }, { ts: a + h, type: 'release' }])); assert.equal(cut.t.at(-1), 167.9); assert.equal(cut.V.buffer, q.V.buffer);
  const f = fitRaw(cut, l, { model: 'M1' }); near(f.taus[0], 6, 0.02); assert.deepEqual(sharesOf(5, null, null), { train: 3, compare: 1, apart: 1 }); assert.deepEqual(sharesOf(2, null, null), { train: 1, compare: 1, apart: 0 }); assert.deepEqual(sharesOf(3, null, null), { train: 1, compare: 1, apart: 1 }); assert.deepEqual(sharesOf(3, 2, null), { train: 2, compare: 1, apart: 0 }); assert.deepEqual(sharesOf(10, null, null), { train: 6, compare: 2, apart: 2 });
  for (const a of [[1, null, null], [3, 3, null], [4, 2, 2]]) assert.throws(() => sharesOf(...a));
});
test('times that the user keeps are kept, and said; the other numbers are fitted around them', async () => {
  const a = await recorded(P, { rup: '2', rdown: '2' }); assert.equal(val(a, 'Duration of a press'), 2); near(val(a, 'Relaxation time'), 6, 0.02); assert.match(a.values.find(v => v.name === 'Duration of a press').note, /kept at your value/);
  const b = await recorded(P, { rtau1: '9' }), T = table(b, COMPARE).rows; assert.equal(val(b, 'Relaxation time'), 9); assert.match(T[0][0], /fixed times/); near(T.find(q => q[0] === 'M1')[5], 6, 0.05); assert.ok(val(b, 'Error in the fit (rms)') > 10 * T.find(q => q[0] === 'M1')[3]);
  const p = newProject(), t = grid(280); await add(p, 'piezo', 'piezo', 'r.csv', csv(['time (s)', 'voltage (mV)'], t, t.map(v => wave(v, P)))); assert.match((await run(p, 'pz-raw', { ...typed(P), rmodel: 'M2', rtau1: '5', rtau2: '5.1' })).errors.join(' '), /almost the same value/);
  const c = ok(await run(p, 'pz-raw', { rtau1: '6', rtau2: '40', rup: '2', rdown: '2' })); assert.equal(val(c, 'Relaxation time, fast'), 6); assert.equal(val(c, 'Relaxation time, slow'), 40); assert.match(c.values.find(v => v.name === 'Relaxation time, slow').note, /kept at your value/);
});

/* ---------- different descriptions, one curve ---------- */
test('equivalent responses: the two times of M2 can change places; they are always written from fast to slow with the same curve', () => {
  const t = Float64Array.from(grid(400, 0.2)), l = [[20, 40], [140, 40], [260, 40]].map(([a, h]) => ({ press: { ts: a }, release: { ts: a + h } })), X = Float64Array.from(t, v => force(v, [[20, 40], [140, 40], [260, 40]])), zz = (v, tau) => l.reduce((s, e) => s + z(v - e.press.ts, tau, 2) - z(v - e.release.ts, tau, 2), 0);
  // K·(x − z₁) + P·(z₂ − z₁) with (τ₁, τ₂, K, P) is the same function as with (τ₂, τ₁, K, −K − P)
  const one = (a, b, K, Q) => Float64Array.from(t, (v, i) => 1e-3 * (K * (X[i] - zz(v, a)) + Q * (zz(v, b) - zz(v, a)))), A = one(3, 30, 0.5, 2), B = one(30, 3, 0.5, -2.5); A.forEach((v, i) => near(v, B[i], 1e-15));
  const [f, g] = [A, B].map(V => fitRaw({ t, V, X }, l, { model: 'M2' })); near(f.taus[0], 3, 0.05); near(f.taus[1], 30, 0.3); assert.deepEqual(f.taus, [...f.taus].sort((a, b) => a - b)); g.taus.forEach((v, i) => near(v, f.taus[i], 1e-3 * v)); const V = f.run({ t, V: A, X }, l); V.forEach((v, i) => near(v, A[i], 2e-6));
  // either time may be the one that is kept
  for (const taus of [[3, null], [30, null], [null, 3]]) { const h = fitRaw({ t, V: A, X }, l, { model: 'M2', fix: { taus } }); near(h.taus[0], 3, 0.05); near(h.taus[1], 30, 0.3); assert.equal(h.fixed.filter(Boolean).length, 1); assert.equal(h.fixed[h.taus.indexOf(taus.find(Boolean))], true); }
});
test('equivalent responses: a gel that relaxes and an electrode that leaks give one curve, and the result names neither', async () => {
  // L²/D of a gel and R·C of an electrode, both 8 s: the same numbers in the file, so the same answer
  const gel = (2e-3) ** 2 / 5e-7, electrode = 1e5 * 8e-5, make = async tau => { const p = newProject(), t = grid(280); await add(p, 'piezo', 'piezo', 'k.csv', csv(['time (s)', 'voltage (mV)', 'stress (kPa)'], t, t.map((v, i) => +(wave(v, P, { K: 0, tau }) + noise(i)).toFixed(9)), t.map(v => 10 * force(v, P)))); return ok(await run(p, 'pz-raw', { rmodel: 'M0' })); };
  near(gel, electrode, 1e-9); const a = await make(gel), b = await make(electrode); assert.deepEqual(a.values, b.values); near(val(a, 'Relaxation time'), 8, 0.05); assert.match(table(a, 'What the comparison shows (exploratory)').rows.find(q => /mechanism/.test(q[0]))[1], /cannot tell/);
  // M0 is M1 with K = 0: the larger model describes the same curve too, and both are named
  assert.match(table(a, 'What the comparison shows (exploratory)').rows[0][1], /M0.*M1.*within the noise/); for (const [, says] of Object.values(LADDER)) assert.doesNotMatch(says, /liquid|ion|electrode|diffusion|pressure/i);
});

/* ---------- uneven and missing points ---------- */
test('uneven sampling and rows without a value: the same τ; the rows stay in the file and are counted', async () => {
  const t = []; for (let v = 0, i = 0; v < 280; i++) { t.push(+v.toFixed(4)); v += P.some(([a, h]) => (v > a - 1 && v < a + 5) || (v > a + h - 1 && v < a + h + 5)) ? 0.05 + 0.03 * (i % 3) : 0.3 + 0.4 * ((i * 7) % 5) / 5; }
  const p = newProject(), hole = v => v > 95 && v < 108, bad = i => i % 97 === 5; await add(p, 'piezo', 'piezo', 'u.csv', csv(['time (s)', 'voltage (mV)', 'stress (kPa)'], ...[v => v, (v, i) => (bad(i) ? '' : wave(v, P) + noise(i)), v => 10 * force(v, P)].map(f => t.map(f).filter((_, i) => !hole(t[i])))));
  const r = ok(await run(p, 'pz-raw', { rmodel: 'M1' })); near(val(r, 'Relaxation time'), 6, 0.06); assert.ok(val(r, 'Error on the holdout (rms)') < 5e-3); assert.match(r.warnings.join(' '), /unusable rows? of the file left out/);
});

/* ---------- force, displacement and voltage on one clock ---------- */
import { suggestMapping } from '../src/suite/columns.mjs';
import { prepareRun, execute, storeResult, isStale } from '../src/suite/workflow.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { resultCsv, resultRecord } from '../src/suite/output.mjs';
const Q = [[30, 20], [100, 20], [170, 20]], RAMP = 0.5, N0 = 0.3, U0 = 0.05;
/* force: 4 N that relaxes to 3 N in the hold; displacement: 0.2 mm that creeps by 0.04 mm, 0.01 mm stay after each press */
const newton = t => N0 + Q.reduce((s, [a, h]) => s + (t >= a && t < a + h ? x(t - a, RAMP) * (4 - (t > a + RAMP ? 1 - Math.exp(-(t - a - RAMP) / 4) : 0)) : t >= a + h && t < a + h + RAMP ? (3 + Math.exp(-(h - RAMP) / 4)) * (1 - x(t - a - h, RAMP)) : 0), 0);
const millimetre = t => U0 + Q.reduce((s, [a, h]) => s + (t < a ? 0 : t < a + h ? x(t - a, RAMP) * 0.2 + 0.04 * (t - a) / h : 0.01 + 0.23 * (1 - x(t - a - h, RAMP))), 0), milli = t => wave(t, Q, { A: 3, K: 0, tau: 5, R: RAMP });
const H3 = ['time (s)', 'voltage (mV)', 'force (N)', 'displacement (mm)'], own = async (dt = 0.1, keep = () => true) => { const p = newProject(), t = grid(240, dt).filter(keep); await add(p, 'piezo', 'piezo', 'test.csv', csv(H3, t, t.map(milli), t.map(newton), t.map(millimetre))); return p; };
const rest = async (p, amp = 0.05, end = 400, head = ['time (s)', 'voltage (mV)'], more = []) => { const t = grid(end); return (await add(p, 'piezo', 'piezo', 'control.csv', csv(head, t, t.map((v, i) => 2 + 0.001 * v + amp * Math.sin(v / 3) + noise(i)), ...more.map(f => t.map(f)))))[0]; };
const only = (p, d) => { for (const y of p.datasets) y.techs.piezo = y === d; };

test('columns: force and displacement get a role each; one of them alone is the load, as before', () => {
  const m = suggestMapping(csv(H3, [0, 1], [0, 1], [0, 1], [0, 1]), 'piezo'); assert.deepEqual([m.cols.M, m.cols.u], [{ col: 2, unit: 'N' }, { col: 3, unit: 'mm' }]);
  const o = suggestMapping(csv(['time (s)', 'voltage (mV)', 'displacement (mm)'], [0, 1], [0, 1], [0, 1]), 'piezo'); assert.deepEqual([o.cols.M, o.cols.u], [{ col: 2, unit: 'mm' }, { col: null, unit: null }]);
});
test('synchronized: press, hold, release and recovery of force, displacement and voltage against their closed forms, with units and columns', async () => {
  const r = ok(await run(await own(), 'pz-sync')), F = n => col(r, 'Force, press by press', n), U = n => col(r, 'Displacement, press by press', n), V = n => col(r, 'Voltage, press by press', n);
  F('Before').forEach(v => near(v, N0, 1e-6)); F('Peak').forEach(v => near(v, 4, 0.05)); F('End of hold').forEach(v => near(v, newton(49) - N0, 0.02)); F('Change during the hold (N)').forEach((v, i) => near(v, F('End')[i] - F('Peak')[i], 1e-9)); F('Left at').forEach(v => near(v, 0, 1e-9)); F('Back within').forEach(v => near(v, 0.45, 0.15));
  U('Peak').forEach(v => near(v, 240, 1)); U('Change during the hold (µm)').forEach(v => near(v, -3, 2)); U('Left at').forEach(v => near(v, 10, 1e-6));
  V('Peak').forEach((v, i) => near(v, milli(Q[i][0] + RAMP) - milli(Q[i][0] - 1), 0.05)); V('Hold').forEach(v => near(v, 20, 0.1)); V('Back within').forEach(v => near(v, 5 * Math.log(10), 1.5));
  const ch = table(r, 'Channels').rows; assert.deepEqual(ch.map(q => q.slice(0, 5)), [['Voltage', 'test.csv', 'voltage (mV)', 'mV', 'mV'], ['Force', 'test.csv', 'force (N)', 'N', 'N'], ['Displacement', 'test.csv', 'displacement (mm)', 'mm', 'µm']]); assert.equal(r.figures[0].panels.length, 3); assert.match(r.warnings.join(' '), /No unloaded control/); assert.ok(!r.values.some(v => /sensitivity|modulus|mechanism/i.test(v.name)));
});
test('two instruments: each channel keeps its own points, only the clock of the log is moved', async () => {
  const p = newProject(), t = grid(240, 0.1), tm = grid(200, 0.37).map(v => +(v + 11).toFixed(4)); await add(p, 'piezo', 'piezo', 'ocv.csv', csv(H3.slice(0, 2), t, t.map(milli))); await add(p, 'piezo', 'disp', 'tester.csv', csv(['time (s)', 'force (N)', 'displacement (mm)'], tm, tm.map(v => newton(v + 7)), tm.map(v => millimetre(v + 7)))); const log = p.datasets.find(d => d.kind === 'disp').id;
  assert.match((await run(p, 'pz-sync', { loadFrom: 'log', log })).errors.join(' '), /Time shift/); const r = ok(await run(p, 'pz-sync', { shift: '7', spoints: true })), ch = table(r, 'Channels').rows; assert.deepEqual(ch.map(q => q[5]), [t.length, tm.length, tm.length]); assert.deepEqual(ch.map(q => q[8]), [0, 7, 7]); col(r, 'Force, press by press', 'Peak').forEach(v => near(v, 4, 0.12));
  const raw = table(r, 'Raw points').rows.filter(q => q[0] === 'Displacement'); assert.equal(raw.length, tm.length); raw.forEach((q, i) => { assert.equal(q[2], i + 2); near(q[3], tm[i], 1e-9); near(q[4], tm[i] + 7, 1e-9); near(q[5], millimetre(tm[i] + 7) * 1e3, 1e-3); }); assert.match(r.warnings.join(' '), /two instruments/);
});
test('without a force nothing is said about the force; a short press gives no peak from its release', async () => {
  const p = newProject(), t = grid(240); await add(p, 'piezo', 'piezo', 'v.csv', csv(H3.slice(0, 2), t, t.map(milli))); const r = ok(await run(p, 'pz-sync', { first: '1' })); assert.match(r.warnings.join(' '), /does not work out a force from the voltage/); assert.equal(JSON.stringify([r.values, r.tables.map(q => q.title), r.figures.map(f => f.title)]).match(/force|kPa|displacement/i), null);
  const s = [[30, 1], [100, 1]], o = newProject(); await add(o, 'piezo', 'piezo', 's.csv', csv(H3.slice(0, 2), t, t.map(v => s.reduce((m, [a, h]) => m + (v >= a && v < a + h ? 3 : v >= a + h && v < a + h + 2 ? -10 : 0), 0)))); const q = ok(await run(o, 'pz-sync', typed(s))); col(q, 'Voltage, press by press', 'Peak').forEach(v => near(v, 3, 1e-9)); col(q, 'Voltage, press by press', 'After').forEach(v => near(v, -10, 1e-9)); col(q, 'Voltage, press by press', 'End of hold').forEach(v => assert.equal(v, null));
});
test('missing points: a part without enough points gives no value and its reason; a gap is reported, and left out where the user says so', async () => {
  const hole = t => !(t > 102 && t < 114), p = await own(0.1, hole), form = typed(Q), a = ok(await run(p, 'pz-sync', { ...form, loadFrom: 'own' })); assert.match(a.warnings.join(' '), /Long times without a point: Voltage, press 2/); near(col(a, 'Points behind each press', 'Longest')[3], 12, 0.2); assert.ok(col(a, 'Force, press by press', 'Peak').every(v => v !== null));
  const b = ok(await run(p, 'pz-sync', { sgap: '5' })), pk = col(b, 'Voltage, press by press', 'Peak'); assert.equal(pk[1], null); assert.ok(pk[0] > 2 && pk[2] > 2); assert.match(col(b, 'Points behind each press', 'Not given')[3], /press and hold: 12 s without a point/); assert.match(b.warnings.join(' '), /Values are missing for lack of points/);
  const c = ok(await run(await own(0.1, t => !(t > 100.05 && t < 120)), 'pz-sync', { ...form, loadFrom: 'own', sgap: '' })); assert.equal(col(c, 'Force, press by press', 'Peak')[1], null); assert.match(col(c, 'Points behind each press', 'Not given')[4], /press and hold: 1 point$/);
});
test('unloaded control: windows as long as a press, compared and never subtracted; a loaded or the same recording is refused', async () => {
  const p = await own(), d = p.datasets[0], plain = ok(await run(p, 'pz-sync')), c = await rest(p); only(p, d); const r = ok(await run(p, 'pz-sync', { ctl: c.id })), T = 'Presses against the unloaded control';
  for (const t of plain.tables) assert.deepEqual(table(r, t.title), t, t.title); assert.deepEqual(col(r, T, 'Windows'), [13, 13, 13]); assert.deepEqual(col(r, T, 'Larger'), ['yes', 'yes', 'yes']); const top = val(r, 'Largest change of the unloaded control'); assert.ok(top > 0.05 && top < 0.15, `${top}`); near(val(r, 'Drift of the unloaded control'), 0.06, 0.01); assert.match(r.warnings.join(' '), /is your statement/);
  const loud = await rest(p, 5); only(p, d); const l = ok(await run(p, 'pz-sync', { ctl: loud.id })); assert.deepEqual(col(l, T, 'Larger'), ['no', 'no', 'no']); assert.match(l.warnings.join(' '), /not shown to come from the press/);
  const short = await rest(p, 0.05, 12); only(p, d); const s = ok(await run(p, 'pz-sync', { ctl: short.id })); assert.equal(val(s, 'Largest change of the unloaded control'), null); assert.match(s.warnings.join(' '), /too short/);
  assert.match((await run(p, 'pz-sync', { ctl: d.id })).errors.join(' '), /recording of its own/); const w = await rest(p, 0.05, 400, H3.slice(0, 3), [v => newton(v)]); only(p, d); assert.match((await run(p, 'pz-sync', { ctl: w.id })).errors.join(' '), /is not unloaded/);
  const still = await rest(p, 0.05, 400, H3.slice(0, 3), [() => 0.3]); only(p, d); assert.doesNotMatch(ok(await run(p, 'pz-sync', { ctl: still.id })).warnings.join(' '), /is your statement/);
});

/* ---------- saved, opened again, exported ---------- */
test('save, open and export: raw fit and synchronized reading come back unchanged and current; files hold units, columns, warnings and kind', async () => {
  const p = await own(), d = p.datasets[0], c = await rest(p); only(p, d); p.forms.pz = { rmodel: 'M1', rtau1: '5', ctl: c.id, spoints: true }; const bytes = p.files.map(f => Buffer.from(f.bytes).toString('base64'));
  for (const id of ['pz-raw', 'pz-sync']) { const wf = workflow(id), q = prepareRun(p, wf); assert.equal(q.errors, undefined, String(q.errors)); await storeResult(p, wf, q, await execute(wf, structuredClone(q.job))); }
  const { project: o, notes } = await openProject(saveProject(p)); assert.deepEqual(o.results, JSON.parse(JSON.stringify(p.results))); assert.deepEqual(o.forms, p.forms); assert.deepEqual(o.files.map(f => Buffer.from(f.bytes).toString('base64')), bytes); assert.ok(!notes.some(n => /result/i.test(n)), String(notes));
  for (const r of o.results) { const wf = workflow(r.workflow); assert.equal(isStale(o, wf, r), false); const again = await execute(wf, structuredClone(prepareRun(o, wf).job)); assert.deepEqual(again.values, r.values); assert.deepEqual(again.tables, r.tables); }
  const [raw, sync] = o.results, a = resultCsv(raw, false), b = resultCsv(sync, false); assert.match(a, /Comparison of the models \(exploratory\)/); assert.match(a, /order of the models is exploratory/); assert.match(a, /kept at your value/); assert.match(a, /Keep a relaxation time at|rtau1/); assert.match(b, /Displacement,test\.csv,displacement \(mm\),mm,µm/); assert.match(b, /\nRaw points\r\n/); for (const f of p.files) assert.ok(b.includes(f.sha256)); assert.equal(JSON.parse(resultRecord(raw, false)).workflow, 'pz-raw');
  assert.equal(b.split('\n').filter(l => /^Voltage,test\.csv,\d/.test(l)).length, 2401);
  o.forms.pz.rmodel = 'M0'; assert.equal(isStale(o, workflow('pz-raw'), raw), true); assert.equal(isStale(o, workflow('pz-sync'), sync), false);
});

/* ---------- toy, recording, simulation ---------- */
import { NATURE, natureOf } from '../src/suite/nature.mjs';
import { workflows } from '../src/suite/registry.mjs';
import { formOfCase } from '../src/suite/simulation.mjs';
test('kinds: every calculation of the two piezoionic techniques says what it is; a file says it once more', async () => {
  const of = Object.fromEntries(workflows.map(w => [w.id, natureOf(w)])); for (const w of workflows) { if (w.tech === 'piezo') assert.equal(of[w.id], 'recording', w.id); else if (w.tech === 'sim') { assert.ok(['simulation', 'fit', 'both'].includes(of[w.id]), w.id); assert.equal(!!w.simulated, of[w.id] !== 'fit', w.id); } else assert.equal(of[w.id], null, w.id); }
  assert.equal(of['sim-score'], 'both'); assert.match(NATURE.toy[1], /no physics engine/); const store = async (p, id) => { const wf = workflow(id), q = prepareRun(p, wf); assert.equal(q.errors, undefined, String(q.errors)); return storeResult(p, wf, q, await execute(wf, structuredClone(q.job))); };
  assert.match(resultCsv(await store(await own(), 'pz-sync'), false), /Kind of result,"?recording analysis: .*does not show which process makes it/); const p = newProject(); p.forms.sim = { ...formOfCase('neutral'), geo: '1d', nz: '12', d_top: true, levels: '10', hold: '5', rest: '5' }; const s = resultCsv(await store(p, 'sim-run'), false); assert.match(s, /Kind of result,"?physical simulation: /); assert.match(s, /SIMULATED/);
});
test('kinds: 2D voltages stay exploratory and an unresolved electrode voltage stays marked, with the same numbers in every file', async () => {
  const p = newProject(), r = ok(await run(p, 'sim-run', { ...formOfCase('neutral'), nr: '6', nz: '6', levels: '10', hold: '5', rest: '5' })); assert.match(r.warnings.join(' '), /Do not use their absolute values/); const e = ok(await run(newProject(), 'sim-run', { ...formOfCase('eutecto'), geo: '1d', nz: '12', d_top: true, levels: '10', hold: '5', rest: '2' })); assert.match(e.limit, /^Voltage not resolved/); assert.ok(e.values.filter(v => v.unit === 'mV').every(v => /voltage not resolved/.test(v.note)));
});
test('events: comparing the models chooses none of them; a project that asked for the old automatic choice has to choose', async () => {
  const p = await own(), c = ok(await run(p, 'pz-events', { model: 'cmp' })); assert.equal(new Set(col(c, 'Model comparison (exploratory)', 'Model')).size, 4); assert.deepEqual(c.values.map(v => v.name), ['Events compared']); assert.match(c.warnings.join(' '), /no model was chosen/);
  assert.match((await run(p, 'pz-events', { model: 'auto' })).errors.join(' '), /Choose: Model/); assert.match((await run(p, 'pz-whole', { wmodel: 'auto' })).errors.join(' '), /Choose: Model/);
});
