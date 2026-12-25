import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
const near = (a, b, tol, m) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol * Math.abs(b), `${m || ''} ${a} vs ${b}`), seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
/* closed form, written here and not taken from the tool: response to load ramps of duration R; a in V per load unit */
const A = 0.002, TR = 0.5, TD = 8, ramp = (u, tau, R) => (u <= 0 ? 0 : u < R ? tau / R * (1 - Math.exp(-u / tau)) : tau / R * (Math.exp(-(u - R) / tau) - Math.exp(-u / tau)));
const EV = [[20, 10], [80, -10], [140, 20], [200, -20]], R = 0.4, volt = (t, ev = EV) => ev.reduce((s, [t0, dx]) => s + A * dx * (ramp(t - t0, TD, R) - ramp(t - t0, TR, R)), 0), load = (t, ev = EV) => ev.reduce((s, [t0, dx]) => s + dx * Math.min(1, Math.max(0, (t - t0) / R)), 0);
const T = seq(2601, i => i * 0.1 + (i % 2) * 0.02);                         // uneven sampling
const steps = async (head, V = T.map(t => volt(t) * 1e3 + 5), M = T.map(t => load(t)), t = T) => { const p = newProject(); await add(p, 'piezo', 'piezo', 's.csv', csv(head, t, V, ...(M ? [M] : []))); return p; };
const H = ['time (s)', 'voltage (mV)', 'stress (kPa)'], ok = r => { assert.equal(r.errors, undefined, r.errors); return r; };
/* the tool reads the peak from a short moving average, so the true peak is reached within 1 % */
const S0 = (() => { let m = 0; for (let u = 0; u < 20; u += 0.002) m = Math.max(m, A * (ramp(u, TD, R) - ramp(u, TR, R))); return m * 1e3; })();

test('events: times, load changes, τ, amplitude and sensitivity of a closed-form response on uneven time steps', async () => {
  const r = ok(await run(await steps(H), 'pz-events', { model: 'rd' })); assert.deepEqual(col(r, 'Events', 'Type'), ['press', 'release', 'press', 'release']);
  col(r, 'Events', 'Start').forEach((t, i) => assert.ok(Math.abs(t - EV[i][0]) < 0.12, `${t}`)); col(r, 'Events', 'Load change').forEach((x, i) => near(x, EV[i][1], 1e-3));
  near(val(r, 'Rise time τ_r'), TR, 0.05); near(val(r, 'Decay time τ_d'), TD, 0.01); near(col(r, 'Events', 'A (mV)')[2], 40, 0.01); near(val(r, 'Sensitivity, presses and releases'), S0, 0.01); const L = col(r, 'Events', 'Line')[0]; assert.ok(Math.abs(L - 202) <= 2, `line ${L}`);
});
test('force with area, displacement with thickness, reversed voltage, typed events, no load', async () => {
  const F = await steps(['time (s)', 'voltage (mV)', 'force (N)'], undefined, T.map(t => load(t) * 0.2)), S = 'Sensitivity, presses and releases'; near(val(ok(await run(F, 'pz-events', { model: 'rd', Aload: '2' })), S), S0, 0.01); const n = ok(await run(F, 'pz-events', { model: 'rd', Aload: '' })); near(val(n, S), S0 / 0.2, 0.01); assert.match(n.warnings.join(), /loaded area/i);
  const D = await steps(['time (s)', 'voltage (mV)', 'displacement (mm)'], undefined, T.map(t => load(t) * 0.02)); near(val(ok(await run(D, 'pz-events', { model: 'rd', L: '2' })), S), S0, 0.01);
  const N = await steps(H, T.map(t => -volt(t) * 1e3)); near(val(ok(await run(N, 'pz-events', { model: 'rd' })), S), -S0, 0.01);
  const v = await steps(H.slice(0, 2), undefined, null); assert.match((await run(v, 'pz-events', { model: 'rd', loadFrom: 'own' })).errors[0], /no load column/); assert.match((await run(v, 'pz-events', { model: 'rd', loadFrom: 'none', from: 'load' })).errors[0], /Find events/);
  const m = ok(await run(v, 'pz-events', { model: 'rd', from: 'manual', manual: EV.map(([t, x]) => ({ ts: String(t + 0.2), type: x > 0 ? 'press' : 'release' })) })); assert.equal(val(m, S), undefined); assert.match(m.warnings.join(), /No sensitivity/); near(val(m, 'Decay time τ_d'), TD, 0.01);
  assert.match((await run(v, 'pz-events', { model: 'rd', manual: [{ ts: '900', type: 'press' }] })).errors[0], /outside the recording/); assert.match((await run(await steps(H), 'pz-events', {})).errors[0], /Model/);
});
test('a left-out event is named and not fitted; short windows and time going back are reported', async () => {
  const r = ok(await run(await steps(H), 'pz-events', { model: 'rd', drop: '1 2' })); assert.equal(r.tables.find(t => t.title === 'Events').rows.filter(x => /left out/.test(x[4])).length, 2);
  assert.match(ok(await run(await steps(H), 'pz-events', { model: 'rd', maxWin: '4' })).warnings.join(), /extrapolation/); const t = [...T]; t[50] = 0.3; assert.match((await run(await steps(H, undefined, undefined, t), 'pz-events', { model: 'rd' })).errors[0], /line/);
});
test('whole recording: a, τ, one amplitude per event; the comparison table never changes the chosen model', async () => {
  const p = await steps(H), r = ok(await run(p, 'pz-whole', { wmodel: 'rd' })); near(val(r, 'Amplitude a'), A * 1e3, 0.01); near(val(r, 'Rise time τ_r'), TR, 0.05); near(val(r, 'Decay time τ_d'), TD, 5e-3); assert.deepEqual(col(r, 'Models', 'Taken').filter(Boolean).length, 1); assert.equal(r.tables[0].rows.find(x => x[8] === 'yes')[0], 'rd');
  const e = ok(await run(p, 'pz-whole', { wmodel: 'rd', amp: 'each' })); col(e, 'Amplitude of each event', 'a (').forEach(a => near(a, A * 1e3, 0.02));
});
test('lock-in: amplitude and phase of a known sine pair, band-pass from the analytic transfer function; constant load refused', async () => {
  const p = newProject(), H1 = f => { const w = 2 * Math.PI * f, k = A * (1 / TR - 1 / TD), re = 1 / (TR * TD) - w * w, im = w * (1 / TR + 1 / TD), d = re * re + im * im; return { m: k * w / Math.sqrt(d), ph: Math.PI / 2 - Math.atan2(im, re) }; };
  for (const f of [0.01, 0.05, 0.2, 1]) { const h = H1(f), t = seq(1200, i => i / f / 100); await add(p, 'piezo', 'piezo', `${f}Hz.csv`, csv(H, t, t.map(x => 5 * h.m * 1e3 * Math.sin(2 * Math.PI * f * x + h.ph)), t.map(x => 8 + 5 * Math.sin(2 * Math.PI * f * x)))); }
  const r = ok(await run(p, 'pz-lockin')); [0.01, 0.05, 0.2, 1].forEach((f, i) => { near(col(r, 'Lock-in', '|H|')[i], H1(f).m * 1e3, 1e-3); assert.ok(Math.abs(col(r, 'Lock-in', 'Phase')[i] - H1(f).ph * 180 / Math.PI) < 0.1); }); near(val(r, 'Rise time τ_r'), TR, 5e-3); near(val(r, 'Decay time τ_d'), TD, 5e-3); near(val(r, 'Band-pass amplitude a'), A * 1e3, 5e-3);
  const c = await steps(H, undefined, T.map(() => 10)); assert.match((await run(c, 'pz-lockin')).errors[0], /No recording/);
});
test('load log: a clock 7.3 s off is found, used, and never applied by itself', async () => {
  const ev = [[25, 8], [62, -8], [110, 15], [171, -15]], t = seq(2401, i => i * 0.1), p = newProject(); await add(p, 'piezo', 'piezo', 'v.csv', csv(H.slice(0, 2), t, t.map(x => volt(x, ev) * 1e3))); await add(p, 'piezo', 'load', 'l.csv', csv(['time (s)', 'stress (kPa)'], t, t.map(x => load(x + 7.3, ev)))); const log = p.datasets.find(d => d.kind === 'load').id;
  const r = ok(await run(p, 'pz-align', { log })); assert.ok(Math.abs(val(r, 'Time shift of the log') - 7.3) < 0.05, `${val(r, 'Time shift of the log')}`);
  assert.match((await run(p, 'pz-events', { model: 'rd', loadFrom: 'log', log })).errors[0], /shift/); near(val(ok(await run(p, 'pz-events', { shift: '7.3' })), 'Sensitivity, presses and releases'), S0, 0.01); assert.match((await run(p, 'pz-events', { shift: '900' })).errors[0], /overlap/);
});
test('Butler–Volmer: j₀, α, R of a curve computed here by bisection; a pure resistor gives no j₀', async () => {
  const f = 96485.33212 / 8.314462618 / 298.15, i0 = 2e-4, al = 0.4, Rs = 5, cur = U => { let a = -1, b = 1; for (let k = 0; k < 200; k++) { const i = (a + b) / 2, e = U - i * Rs, g = i0 * 2 * (Math.exp((1 - al) * f * e) - Math.exp(-al * f * e)) - i; if (g > 0) a = i; else b = i; } return (a + b) / 2; };
  const U = seq(61, i => -0.15 + i * 0.005), p = newProject(); await add(p, 'piezo', 'iv', 'p.csv', csv(['E (V)', 'I (mA)'], U, U.map(u => cur(u) * 1e3))); const F = { cfg: 'three', Ae: '2', n: '1' }, r = ok(await run(p, 'pz-bv', F)); near(val(r, 'Exchange current density j₀'), 0.2, 5e-3); near(val(r, 'Transfer coefficient α'), al, 5e-3); near(val(r, 'Series resistance'), Rs, 5e-3);
  const q = newProject(); await add(q, 'piezo', 'iv', 'r.csv', csv(['E (V)', 'I (mA)'], U, U.map(u => u / 5 * 1e3))); const z = ok(await run(q, 'pz-bv', F)); assert.equal(val(z, 'Exchange current density j₀'), null); assert.match(z.warnings.join(), /unresolved|not determined/); near(val(z, 'Series resistance'), 5, 1e-2);
});
