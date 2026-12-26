// Piezoionic simulation in the host: exact solutions, limiting cases, recovery of known parameters, refusals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, csv } from './suite_util.mjs';
import { formOfCase, terzaghi, demoSim, toCase, SIM } from '../src/suite/simulation.mjs';
import { simulate, caseParams, CASES } from '../lib/kpa_pzsim.mjs';

const ok = r => { assert.equal(r.errors, undefined, String(r.errors)); return r; }, near = (a, b, rel, m) => assert.ok(Math.abs(a / b - 1) <= rel, `${m || ''} ${a} vs ${b}`), P = 'Largest voltage';
const curve = (r, i = 0) => r.figures[0].panels[i].series.at(-1);

test('the benchmark of the tool: the analytic voltage of a resolved double layer', async () => {
  const p = newProject(), r = ok(await run(p, 'sim-run', { ...formOfCase('bench'), nz: '256', check: true })), F = 96485.33212, ana = 20e-6 * 1e7 / (2 * F) * (1 - 2 / 10.3) * 1e3;
  near(val(r, 'Voltage at the end of the first hold'), ana, 0.02, 'end of hold'); assert.ok(val(r, 'Largest change with the finer mesh') < 1); assert.equal(SIM[0].simulated, true);
  assert.ok(r.figures.every(f => f.panels.every(q => q.series.every(s => s.kind === 'simulated')))); assert.ok(r.methods.some(m => /not that they describe your gel/.test(m)));
});
test('every example gives exactly the numbers of the tool, in 1D, 2D and 3D', async () => {
  for (const c of Object.keys(CASES)) { const over = c === 'plane' ? { nx: 16, ny: 3, nzp: 2 } : {}, a = simulate(caseParams(c, over)), q = toCase({ ...Object.fromEntries(Object.entries(formOfCase(c)).map(([k, v]) => [k, typeof v === 'string' && v.trim() !== '' && !Number.isNaN(+v) && !['zf'].includes(k) ? +v : v])), levels: caseParams(c).levels.split(/[, ]+/).map(Number), ...over }), b = simulate(q); assert.ok(a.ok && b.ok, c); assert.deepEqual(b.V, a.V, c); }
});
test('limiting cases: identical ions give no voltage, a centred press gives none on a strip, twice the small load gives twice the voltage', async () => {
  const p = newProject(), same = { dp: '15', dm: '15', op: '150', om: '150', hp: '1', hm: '1', nr: '12', nz: '6' }, max = r => Math.max(...curve(r).y.map(Math.abs));
  assert.ok(max(ok(await run(p, 'sim-run', { ...formOfCase('neutral'), ...same }))) < 1e-6);
  const s = { ...formOfCase('plane'), nx: '20', ny: '3', nzp: '2', levels: '10', hold: '5', rest: '5' }, off = max(ok(await run(newProject(), 'sim-run', { ...s, xp: '7' }))), mid = max(ok(await run(newProject(), 'sim-run', { ...s, xp: '10' }))); assert.ok(off > 1e-2 && mid < 1e-3 * off, `${off} ${mid}`);
  const l = { ...formOfCase('neutral'), nr: '12', nz: '6', hold: '5', rest: '5' }, v = async q => val(ok(await run(newProject(), 'sim-run', { ...l, levels: q })), 'Voltage at the end of the first ramp'); near(await v('0.2'), 2 * await v('0.1'), 0.01);
});
test('E and permeability come back from the exact consolidation curve; what cannot be determined is refused', async () => {
  const p = newProject(), [d] = demoSim(); await add(p, 'sim', 'disp', d.name, d.text);
  const form = { geo: '1d', d_top: true, d_side: false, E: '100', kap: '1e-16', eta: '0.05', nu: '0.3', L: '1', nz: '40' }, r = ok(await run(p, 'sim-mech', form)); near(val(r, 'Young’s modulus E (drained)'), 150, 0.02); near(val(r, 'Permeability κ'), 3e-16, 0.04); assert.ok(!SIM[1].simulated);
  assert.match((await run(p, 'sim-mech', { ...form, d_top: false })).errors.join(), /liquid cannot leave/);
  const z = terzaghi(), q = newProject(); await add(q, 'sim', 'disp', 'flat.csv', csv(['time (s)', 'pressure (kPa)', 'displacement (um)'], z.t, z.q.map(v => v / 1e3), z.u.map(() => 0))); assert.match((await run(q, 'sim-mech', form)).errors.join(), /no displacement response/i);
  const f = newProject(); await add(f, 'sim', 'disp', 'force.csv', csv(['time (s)', 'force (N)', 'displacement (um)'], z.t, z.q.map(v => v * 1e-4), z.u.map(v => v * 1e6))); assert.match((await run(f, 'sim-mech', form)).errors.join(), /area/); near(val(ok(await run(f, 'sim-mech', { ...form, Aload: '1' })), 'Young’s modulus E (drained)'), 150, 0.02);
});
test('a voltage fit gives known parameters back and names what the voltage cannot tell', async () => {
  const T = simulate(caseParams('bench', { nz: 48 })), p = newProject(); await add(p, 'sim', 'timeE', 'b.csv', csv(['time (s)', 'V (V)'], T.t, T.V.map((v, i) => v + 2e-7 * Math.sin(37 * i) + 0.001)));
  const form = { ...formOfCase('bench'), nz: '48', dp: '60', op: '45', fit_dp: true, fit_op: true }, r = ok(await run(p, 'sim-volt', form)); near(val(r, 'Cation diffusion D₊'), 100, 0.02); near(val(r, 'Cation molar volume Ω₊'), 30, 0.02); assert.equal(p.forms.sim.dp, '60'); assert.ok(r.warnings.some(w => /does not prove/.test(w)));
  const both = ok(await run(p, 'sim-volt', { ...form, fit_dp: false, fit_op: true, fit_om: true })); assert.ok(both.warnings.some(w => /cannot be separated/.test(w)), both.warnings.join(' | '));
  assert.match((await run(p, 'sim-volt', { ...form, fit_op: false, fit_dp: false, fit_om: false })).errors.join(), /one to five/); assert.match((await run(p, 'sim-volt', { ...form, mshift: '10' })).errors.join(), /hardly overlap/);
});
test('a measured load drives the model; inputs outside their range are refused by name; progress is reported', async () => {
  const p = newProject(), t = Array.from({ length: 121 }, (_, i) => i * 0.5); await add(p, 'sim', 'load', 'l.csv', csv(['time (s)', 'pressure (kPa)'], t, t.map(x => Math.min(8, Math.max(0, (x - 5) * 8)))));
  const base = { ...formOfCase('neutral'), nr: '12', nz: '6' }, r = ok(await run(p, 'sim-run', { ...base, lkind: 'profile', loadData: p.datasets[0].id })); near(Math.max(...curve(r, 1).y), 8, 0.01); assert.equal(r.prepared.inputs.datasets.length, 1);
  for (const [over, re] of [[{ nu: '0.5' }, /Poisson/], [{ kap: '0' }, /Permeability/], [{ L: '' }, /thickness/], [{ hp: '1.2' }, /carried/], [{ nz: '6.5' }, /thickness/], [{ zf: '-1', cf: '' }, /Fixed charge/], [{ geo: '3d', padl: '11' }, /overlap/], [{ tf: '9999' }, /ends at/]]) assert.match((await run(newProject(), 'sim-run', { ...base, hold: '2', rest: '2', ...over })).errors.join(), re, JSON.stringify(over));
  const seen = []; await SIM[0].run({ data: [], extra: {}, progress: f => seen.push(f) }, { ...Object.fromEntries(Object.entries(caseParams('bench')).filter(([, v]) => typeof v === 'number')), geo: '1d', levels: [10000], lkind: 'gradient', zf: '0', model: 'pnp', iface: 'leak', c_baro: true, tf: [], check: false }, { value() { return this; }, table() {}, figure() {}, warn() {}, method() {} }); assert.equal(seen.at(-1), 1);
});
