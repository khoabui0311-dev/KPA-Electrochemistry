import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, add, run, val, col, csv } from './suite_util.mjs';
const near = (a, b, tol, m) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), `${m || ''} ${a} vs ${b}`);
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1))), F = 96485.33212;
/* pure Tafel line for HER: b = 0.04 V, j0 = 0.01 mA/cm², recorded against sat. Ag/AgCl at pH 14 with 5 Ω, 0.196 cm² */
const B = 0.04, J0 = 0.01, AREA = 0.196, OFF = 0.197 + 0.0591 * 14, lj = seq(200, u => -1.9 + 4.2 * u), eta = lj.map(l => B * (l + 2)), I = lj.map(l => -(10 ** l) * AREA / 1e3);
const file = ({ comp = 0, off = OFF, per = false } = {}) => csv(['E (V)', per ? 'j (mA/cm2)' : 'I (mA)'], eta.map((h, k) => -h - off + I[k] * 5 * (1 - comp)), I.map(i => (per ? i * 1e3 / AREA : i * 1e3)));
const META = { ref: 'agcl_sat', pH: '14', area: '0.196', Ru: '5', comp: '0', load: '0.5', rf: '50', sites: '10' }, FORM = { rxn: 'HER', prod: 'H2', ir: 'take', lo: '1', hi: '100', targets: '10 100', eta: '120' };
const lsv = async (text, meta, form) => { const p = newProject(); await add(p, 'cat', 'iv', 'a.csv', text, { ...META, ...meta }); return run(p, 'cat-lsv', { ...FORM, ...form }); };

test('LSV: RHE, iR and area each applied once; overpotential, Tafel, j0, activities, TOF', async () => {
  const good = r => { assert.equal(r.errors, undefined, r.errors); near(col(r, 'Results', 'η at 10 ')[0], B * 3e3, 1e-3); near(col(r, 'Results', 'η at 100 ')[0], B * 4e3, 1e-3); near(col(r, 'Results', 'Tafel slope')[0], B * 1e3, 1e-3); near(col(r, 'Results', 'j₀')[0], J0, 5e-3); };
  const r = await lsv(file()); good(r); const j = 10 ** (0.12 / B - 2); near(col(r, 'Results', 'j at η')[0], j, 2e-3); near(col(r, 'Results', 'Mass activity')[0], j / 0.5, 2e-3); near(col(r, 'Results', 'Specific')[0], j / 50, 2e-3); near(col(r, 'Results', 'TOF')[0], j * 1e-3 / (2 * F * 1e-8), 2e-3);
  good(await lsv(file({ per: true }))); // already per area: the area is used for i·R only
  const c = await lsv(file({ comp: 0.85 }), { comp: '85' }); good(c); near(col(c, 'Corrections', 'Corrected here')[0], 15, 1e-9);
  const full = await lsv(file({ comp: 1 }), { comp: '100' }); good(full); assert.match(full.warnings.join(), /nothing more is corrected/);
  good(await lsv(file({ off: 0 }), { ref: 'rhe', pH: '' })); // already RHE: nothing added
});
test('LSV refusals: reference, pH, resistance, compensation, area, wrong sign, mixed sweeps', async () => {
  const no = async (re, meta, form, text = file()) => assert.match((await lsv(text, meta, form)).errors?.[0] || 'ran', re);
  await no(/[Rr]eference/, { ref: '' }); await no(/pH/, { pH: '' }); await no(/solution resistance/, { Ru: '' }); await no(/already compensated/, { comp: '' }); await no(/area/, { area: '' });
  await no(/direction/, {}, {}, csv(['E (V)', 'I (mA)'], eta.map(h => -h - OFF), I.map(i => -i * 1e3))); const e = eta.map(h => -h - OFF); await no(/sweeps/, {}, {}, csv(['E (V)', 'I (mA)'], [...e, ...[...e].reverse()], [...I, ...[...I].reverse()].map(i => i * 1e3)));
  assert.match((await lsv(file(), {}, { T: '60' })).warnings.join(), /25 °C/); assert.match((await lsv(file(), {}, { lo: '5', hi: '20' })).warnings.join(), /less than one decade/);
});
test('C_dl of 2 mF/cm², roughness and ECSA; different areas and a potential outside the scans are refused', async () => {
  const cv = async (areas, form) => { const p = newProject(); for (const [i, v] of [10, 20, 50].entries()) { const E = [...seq(41, u => 0.1 + 0.1 * u), ...seq(41, u => 0.2 - 0.1 * u)]; await add(p, 'cat', 'cv', `${v}.csv`, csv(['E (V)', 'I (mA)'], E, E.map((_, k) => 0.2 * (0.05 + (k < 41 ? 1 : -1) * 2 * v / 1e3))), { rate: String(v), area: areas[i] }); } return run(p, 'cat-cdl', { Em: '0.15', cs: '40', ...form }); };
  const r = await cv(['0.2', '0.2', '0.2']); assert.equal(r.errors, undefined, r.errors); near(val(r, 'Double-layer capacitance C_dl'), 2, 1e-6); near(val(r, 'Roughness factor'), 50, 1e-6); near(val(r, 'Electrochemically active area (ECSA)'), 10, 1e-6);
  assert.match((await cv(['0.2', '0.2', '0.3'])).errors[0], /different electrode areas/); assert.match((await cv(['0.2', '0.2', '0.2'], { Em: '0.5' })).errors[0], /outside the common range/); assert.match((await cv(['0.2', '0.2', '0.2'], { cs: '' })).errors[0], /C_s/);
});
test('drift and faradaic efficiency', async () => {
  const t = seq(100, u => 10 * u); let p = newProject(); await add(p, 'cat', 'timeE', 's.csv', csv(['time (h)', 'E (V)'], t, t.map(h => 1.5 + 0.002 * h))); near(col(await run(p, 'cat-stab'), 'Drift', 'Drift (mV/h)')[0], 2, 1e-9);
  p = newProject(); await add(p, 'cat', 'timeI', 's.csv', csv(['time (h)', 'I (mA)'], t, t.map(h => 10 - 0.1 * h))); near(col(await run(p, 'cat-stab'), 'Drift', 'Drift (mA/h)')[0], -0.1, 1e-9); assert.match((await run(p, 'cat-stab', { from: '9.5' })).errors[0], /90 %/);
  const f = await run(p, 'cat-fe', { rows: [{ prod: 'CO', n: '2', amt: '40', q: '10' }, { prod: 'CH4', n: '8', amt: '1', q: '10' }] }); near(val(f, 'Sum of the products'), 100 * F * 88e-6 / 10, 1e-6);
  assert.match((await run(p, 'cat-fe', { rows: [{ prod: 'CO', n: '2', amt: '40', q: '10' }, { prod: 'H2', n: '2', amt: '1', q: '9' }] })).warnings.join(), /no sum/); assert.ok((await run(p, 'cat-fe', { rows: [{ prod: 'CO', n: '2', amt: '40', q: '0' }] })).errors);
});
test('electrolyzer: losses, energy per kg, efficiency, production, total current, saving, conversion, durability', async () => {
  const j = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2], U = (E0, b, j0, h) => j.map(x => E0 + b * Math.log10(x / j0) + h * x), W = { type: 'water', catP: 'H2', anP: 'O2', T: '25', feC: '98', feA: '100', jT: '1' };
  const p = newProject(); await add(p, 'ely', 'iv', 'w.csv', csv(['j (A/cm2)', 'U (V)'], j, U(1.229, 0.06, 1e-6, 0.1)), { hfr: '0.1' });
  const r = await run(p, 'ely-cell', W), T = 'At the chosen currents', u = 1.229 + 0.36 + 0.1; assert.equal(r.errors, undefined, r.errors);
  near(val(r, 'Reversible voltage E_rev'), 1.229, 1e-6); near(col(r, T, 'Kinetic')[0], 0.36, 1e-6); near(col(r, T, 'Ohmic')[0], 0.1, 1e-9); near(col(r, T, 'Energy (kWh')[0], 2 * F * u / (2.016 * 0.98) / 3600, 1e-5); near(col(r, T, 'Energy efficiency, E_tn')[0], 148.1 * 0.98 / u, 1e-5); near(col(r, T, 'H₂ (mmol')[0], 0.98 * 3.6e6 / (2 * F), 1e-5);
  const q = newProject(); await add(q, 'ely', 'iv', 'w.csv', csv(['I (A)', 'U (V)'], j.map(x => x * 5), U(1.229, 0.06, 1e-6, 0.1)), { hfr: '0.1' }); near(col(await run(q, 'ely-cell', { ...W, area: '5' }), T, 'U (V)')[0], u, 1e-9); assert.match((await run(q, 'ely-cell', { ...W, area: '' })).errors[0], /active area/); assert.match((await run(q, 'ely-cell', { ...W, feC: '' })).errors[0], /Faradaic/);
  const a = newProject(); await add(a, 'ely', 'iv', 'nh3.csv', csv(['j (A/cm2)', 'U (V)'], j, U(0.06, 0.06, 1e-6, 0.1)), { hfr: '0.1' }); const c = await run(a, 'ely-cell', { type: 'ammonia', catP: 'H2', anP: 'N2', T: '25', feC: '100', feA: '100', jT: '0.1', area: '5', flowA: '2', concA: '1', refK: 'const', Uref: '1.8' }); assert.equal(c.errors, undefined, c.errors);
  near(col(c, T, 'Saving')[0], 100 * (1 - 0.37 / 1.8), 1e-6); near(col(c, T, 'Conversion of NH₃')[0], 100 * (0.5 / (6 * F)) * 2 / (2e-3 / 60), 1e-5);
  const d = newProject(), t = seq(200, x => 100 * x); await add(d, 'ely', 'timeE', 'd.csv', csv(['time (h)', 'U (V)'], t, t.map(h => 1.8 + 5e-5 * h))); near(col(await run(d, 'ely-dur', W), 'Durability', 'Rise')[0], 50, 1e-6);
});
