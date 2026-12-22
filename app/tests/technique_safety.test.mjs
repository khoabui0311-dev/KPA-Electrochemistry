// The defects D1–D10 of the technique review of #29: the reported inputs, their neighbours, and controls that must not change.
// All data are synthetic; expected values come from closed forms or from the small simulator below, not from the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../src/project.mjs';
import { addDatasets } from '../src/suite/datasets.mjs';
import { suggestMapping } from '../src/suite/columns.mjs';
import { prepareRun, execute, formKey, storeResult, isStale } from '../src/suite/workflow.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { resultCsv, resultRowsOf } from '../src/suite/output.mjs';

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1), i)), csv = (h, ...c) => `${h}\n${c[0].map((_, i) => c.map(x => x[i]).join()).join('\n')}\n`;
const near = (a, b, rel, what) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${what}: ${a}, expected ${b}`);
const add = (p, tech, kind, name, text, meta = {}) => addDatasets(p, { name, bytes: new TextEncoder().encode(text), source: 'file', mapping: suggestMapping(text, kind), tech, meta });
async function run(p, id, form) { const w = workflow(id); p.forms[formKey(w)] = form; const q = prepareRun(p, w); assert.equal(q.errors, undefined, q.errors?.join()); return execute(w, structuredClone(q.job)); }
const val = (r, n) => r.values.find(x => x.name === n), col = (r, c) => { for (const t of r.tables) { const k = t.columns.findIndex(x => x.startsWith(c)); if (k >= 0) return t.rows.map(x => x[k]); } assert.fail(`no column ${c}`); };
const warned = (r, re) => r.warnings.some(w => re.test(w));
const cvText = f => { const u = seq(201, x => x), E = [...u, ...u.slice(0, -1).reverse(), ...u.slice(1)]; return csv('E (V),I (mA)', E, E.map((e, k) => f(e, k <= 200 || k > 400 ? 1 : -1))); };

test('D1 Dunn is confirmed only when the chosen rates pass the R² limit', async () => {
  const series = async shift => { const p = newProject(); for (const x of [2, 5, 10, 20, 50, 100]) { const w = x / 1e3, s = shift * Math.log10(x / 2); await add(p, 'cv', 'cv', `s${x}.csv`, cvText((e, d) => d * (0.3 * Math.sqrt(w) * Math.exp(-(((e - 0.5 - d * s) / 0.06) ** 2)) + 0.002 * w)), { rate: String(x) }); } return p; };
  const bad = await run(await series(0.03), 'cv-dunn', {}); assert.equal(val(bad, 'Confirmed').value, 'no'); assert.ok(warned(bad, /median R² is 0\.947/)); assert.ok(warned(bad, /not confirmed/));
  const good = await run(await series(0), 'cv-dunn', {}); assert.equal(val(good, 'Confirmed').value, 'yes'); assert.deepEqual(good.warnings, []);
  assert.equal(val(await run(await series(0.03), 'cv-dunn', { r2: '0.9' }), 'Confirmed').value, 'yes', 'the limit is the user\'s');
});

test('D2 a density in the file needs the electrode it belongs to', async () => {
  const p = newProject(); await add(p, 'cv', 'cv', 'g.csv', cvText((e, d) => d).replace('I (mA)', 'I (A/g)'), { rate: '20' });
  await assert.rejects(run(p, 'cv-storage', { setup: '2E', per: 'none' }), /both electrodes together or of one/);
  near(col(await run(p, 'cv-storage', { setup: '2E', per: 'none', scope: 'both' }), 'Capacitance of one')[0], 200, 1e-9, 'both'); near(col(await run(p, 'cv-storage', { setup: '2E', per: 'none', scope: 'one' }), 'Capacitance of one')[0], 100, 1e-9, 'one');
  await run(p, 'cv-storage', { setup: '3E', per: 'none' });
  const q = newProject(); await add(q, 'cv', 'cv', 'a.csv', cvText((e, d) => d), { rate: '20' }); await run(q, 'cv-storage', { setup: '2E', per: 'none' });
});

/* 1 F, 1 Ω, 20 mA; one sample per time, or both sides of each switch */
function capacitor({ N, both = false, rest = 0, up = 20, sign = 1, noise = 0 }) {
  const t = [], V = [], I = []; let T = 0, q = 0, k = 0; const put = i => { t.push(+T.toFixed(6)); V.push(+(q + i / 1e3 + noise * Math.sin(12.9898 * ++k)).toFixed(8)); I.push(i * sign); };
  const step = (i, D, n) => { if (both) put(i); for (let j = 0; j < n; j++) { T += D / n; q += i / 1e3 * D / n; put(i); } };
  for (let c = 0; c < 3; c++) { step(up, 960 / up, Math.round(N * 20 / up)); if (rest) step(0, rest, 8); step(-20, 48, N); if (rest) step(0, rest, 8); }
  return csv('time (s),V (V),I (mA)', t, V, I);
}
test('D3 no charge is lost where the current switches between two samples', async () => {
  const go = async (o, form = {}, id = 'gcd-rate', tech = 'gcd') => { const p = newProject(); await add(p, tech, 'gcd', 'c.csv', capacitor(o)); return run(p, id, { type: 'cap', setup: '2E', per: 'none', ...form }); };
  for (const o of [{ N: 20 }, { N: 50 }, { N: 400 }, { N: 20, both: true }, { N: 20, up: 40 }, { N: 50, rest: 5 }, { N: 20, sign: -1 }]) {
    const r = await go(o, { sign: o.sign === -1 ? 'neg' : 'pos', rest: !!o.rest }), s = JSON.stringify(o);
    near(col(r, 'Discharge capacity')[0], 0.96 / 3.6, 1e-6, `Q ${s}`); near(col(r, 'Charge capacity')[0], 0.96 / 3.6, 1e-6, `Q charge ${s}`); near(col(r, 'Cell capacitance')[0], 1, 1e-5, `C ${s}`); near(col(r, 'ESR')[0], 1, 1e-5, `ESR ${s}`);
    // ∫U·I dt with U = q ± I·R from 0 to 0.96 V
    near(col(r, 'Energy efficiency')[0], 100 * (0.48 - 0.02) / (0.48 + (o.up || 20) / 1e3), 5e-3, `EE ${s}`);
    // measured points only: no figure shows an added point
    if (o.N > 100) continue;   // longer curves are thinned
    const f = r.figures.find(x => x.title === 'Voltage against time').panels[0].series[0]; assert.equal(f.x.length, capacitor(o).trim().split('\n').length - 1);
  }
  near(col(await go({ N: 20, noise: 1e-4 }), 'Discharge capacity')[0], 0.96 / 3.6, 1e-6, 'with noise');
  const cyc = await go({ N: 40 }, {}, 'gcd-cycling'); for (const x of col(cyc, 'Discharge capacity')) near(x, 0.96 / 3.6, 1e-6, 'cycling');
  const flow = await go({ N: 40 }, { area: '5', Qth: '1' }, 'rfb-cycling', 'rfb'); for (const x of col(flow, 'Discharge capacity')) near(x, 0.96 / 3.6, 1e-6, 'flow battery');
});
test('a small IR drop is given, or said to be unknown, never read as zero', async () => {
  const go = async (files, stated) => { const p = newProject(); for (const [i, o] of files.entries()) await add(p, 'gcd', 'gcd', `c${i}.csv`, o, stated ? { current: '20', currentUnit: 'mA' } : {}); return run(p, 'gcd-rate', { type: 'cap', setup: '2E', per: 'none', rest: false }); };
  /* q from 0 to 0.96 V, voltage q + b·q² ± I·R */
  const make = ({ N, R = 1, b = 0, noise = 0, I = 20, col3 = true }) => { const t = [], V = [], A = []; let T = 0, q = 0, k = 0; for (let c = 0; c < 3; c++) for (const s of [I, -I]) for (let j = 0; j < N; j++) { T += 960 / I / N; q += Math.sign(s) * 0.96 / N; t.push(T.toFixed(6)); V.push((q + b * q * q + s / 1e3 * R + noise * Math.sin(12.9898 * ++k * k)).toFixed(8)); A.push(s); } return col3 ? csv('time (s),V (V),I (mA)', t, V, A) : csv('time (s),V (V)', t, V); };
  for (const N of [10, 20]) for (const R of [0.05, 0.2, 0.5]) for (const col3 of [true, false]) { const r = await go([make({ N, R, col3 })], !col3), s = `${N} points, ${R} Ω`; near(col(r, 'ESR')[0], R, 1e-3, s); near(col(r, 'IR drop')[0], 0.04 * R, 1e-3, s); near(col(r, 'Cell capacitance')[0], 1, 1e-4, s); assert.ok(warned(r, /smaller than half the voltage step/), s); }
  for (const o of [{ N: 20, R: 0 }, { N: 20, R: 0.05, noise: 0.004 }, { N: 20, R: 0, b: 0.1 }]) { const r = await go([make(o)]); assert.equal(col(r, 'ESR')[0], null, JSON.stringify(o)); assert.equal(col(r, 'IR drop')[0], null); assert.ok(warned(r, /no ESR is given.*too low/)); }
  // a drop above the limit of the tool is read as before, without a remark
  const big = await go([make({ N: 50, R: 1 })]); near(col(big, 'ESR')[0], 1, 1e-6, 'large drop'); assert.deepEqual(big.warnings, []);
  // the common ESR leaves out a current whose drop is unknown
  const three = await go([make({ N: 20, R: 1, I: 5, noise: 0.004 }), make({ N: 50, R: 1, I: 20 }), make({ N: 50, R: 1, I: 40 })]); assert.equal(col(three, 'ESR')[0], null); near(val(three, 'ESR from the IR drop at all currents').value, 1, 1e-6, 'common ESR');
});
test('D3 a constant-voltage tail keeps its charge', async () => {
  // 0.02 A for 40 s, then the current falls exponentially to 5 % (τ 10 s), then discharge
  const t = [0], V = [0.02], I = [20]; let T = 0; const tail = 10 * Math.log(20), Q = 0.8 + 0.2 * 0.95; for (let c = 0; c < 2; c++) { for (let k = 1; k <= 40; k++) { t.push(T + k); V.push(0.02 + 0.02 * k); I.push(20); } T += 40; for (let k = 1; k <= 200; k++) { t.push(+(T + tail * k / 200).toFixed(6)); V.push(0.82 + 1e-6 * k); I.push(20 * Math.exp(-tail * k / 200 / 10)); } T += tail; for (let k = 1; k <= 50; k++) { t.push(+(T + Q / 0.02 * k / 50).toFixed(6)); V.push(0.8 - 0.8 * k / 50); I.push(-20); } T += Q / 0.02; }
  const p = newProject(); await add(p, 'gcd', 'gcd', 'cccv.csv', csv('time (s),V (V),I (mA)', t, V, I)); const r = await run(p, 'gcd-rate', { type: 'bat', setup: '2E', per: 'none' });
  near(col(r, 'Discharge capacity')[0], Q / 3.6, 1e-6, 'discharge'); near(col(r, 'Charge capacity')[0], Q / 3.6, 1e-3, 'charge'); near(col(r, 'Coulombic efficiency')[0], 100, 1e-3, 'CE');
});

test('D4 a sharp piezoionic peak is not averaged away; a broad one is read as before', async () => {
  const make = async (tr, td, dt, hold, noise = 0) => { const G = t => (t <= 0 ? 0 : 5e-3 * (td * (1 - Math.exp(-t / td)) - tr * (1 - Math.exp(-t / tr)))), st = [[20, 10], [20 + hold, -10]], t = seq(Math.round((20 + 2 * hold) / dt) + 1, (_, i) => +(i * dt).toFixed(4)), f = (x, g) => st.reduce((a, [q, l]) => a + l * g(x - q), 0), V = t.map((x, i) => 1e3 * f(x, y => (G(y) - G(y - 0.05)) / 0.05) + noise * Math.sin(12.9898 * i * i)); const p = newProject(); await add(p, 'piezo', 'piezo', 'v.csv', csv('time (s),voltage (mV),stress (kPa)', t, V, t.map(x => f(x, y => Math.min(1, Math.max(0, y / 0.05)))))); return { r: await run(p, 'pz-events', { model: 'rd' }), top: Math.max(...V) }; };
  for (const [dt, hold] of [[0.01, 60], [0.02, 60]]) { const { r, top } = await make(0.05, 0.3, dt, hold); near(col(r, 'Peak (mV)')[0], top, 0.01, `peak at ${dt} s`); near(Math.abs(val(r, 'Sensitivity, presses and releases').value), top / 10, 0.015, 'sensitivity'); if (dt === 0.01) assert.ok(warned(r, /sharp peaks.*21 points/)); }
  const { r } = await make(0.5, 6, 0.01, 60, 0.05); assert.ok(!warned(r, /sharp/)); assert.deepEqual(col(r, 'Points averaged'), [21, 21]);
});

const J = [0.02, 0.05, 0.1, 0.2, 0.5, 1];
async function cell(form, j = J, meta = { hfr: '.1' }) { const p = newProject(); await add(p, 'ely', 'iv', 'u.csv', csv('j (A/cm2),U (V)', j, j.map(x => 1.4 + 0.3 * Math.abs(x))), meta); return run(p, 'ely-cell', { type: 'water', catP: 'H2', anP: 'O2', T: '25', jT: '1', feC: '100', feA: '100', refK: 'none', ...form }); }
test('D5 electrolyzer voltages only where they are known', async () => {
  await assert.rejects(cell({ T: '800' }), /up to 100 °C/); await assert.rejects(cell({ T: '101' }), /up to 100 °C/);
  const w = await cell({ T: '80' }); near(val(w, 'Reversible voltage E_rev').value, 1.229 - 0.252 * 55 / 298.15, 1e-3, 'water, 80 °C'); assert.equal(val(w, 'Reversible voltage E_rev').note, 'at 80 °C');
  const u = await cell({ type: 'urea', anP: 'N2', T: '80' }); assert.match(val(u, 'Reversible voltage E_rev').note, /25 °C, not corrected to 80/); assert.ok(warned(u, /known at 25 °C only/));
  assert.ok(!warned(await cell({ type: 'urea', anP: 'N2', T: '25' }), /known at 25 °C only/));
  const own = await cell({ type: 'custom', catR: 'HER', catP: 'custom', anR: 'OER', anP: 'O2', T: '800', Erev: '0.977', n: '2', M: '2.016' }); assert.equal(val(own, 'Reversible voltage E_rev').value, 0.977); assert.equal(val(own, 'Thermoneutral voltage E_tn').value, null);
});
test('D10 one electrolyzer curve has one sign', async () => {
  await assert.rejects(cell({}, [-0.05, 0.1, -0.2, 0.4, 0.8, 1]), /both signs.*lines 2, 4/);
  assert.deepEqual(col(await cell({}, J.map(x => -x)), 'U (V)'), col(await cell({}), 'U (V)'), 'a whole curve with negative currents is read as before'); await cell({}, [0, ...J]);
});

test('D6 typed numbers stay numbers in the CSV', () => {
  const r = { title: '', warnings: [], methods: [], values: [], tables: [], names: {}, inputs: { datasets: [], params: { a: '-37.4', b: -37.4, c: '1,5', d: '-5 3', e: '=1+1', f: '-cmd', g: '', h: '1,234' } } };
  const at = Object.fromEntries(resultRowsOf(r)); assert.equal(at.a, -37.4); assert.equal(at.b, -37.4); assert.equal(at.c, 1.5); assert.equal(at.d, '-5 3'); assert.equal(at.e, "'=1+1"); assert.equal(at.f, "'-cmd"); assert.equal(at.g, 'not given'); assert.equal(at.h, '1,234'); assert.match(resultCsv(r), /^a,-37\.4\r?$/m);
});

test('D7 a coulombic efficiency above 100 % is flagged everywhere', async () => {
  for (const [T, bad] of [[95, true], [100, false]]) { const t = [], V = [], I = []; let a = 0; for (let c = 0; c < 3; c++) for (const [s, d] of [[1, T], [-1, 100]]) { for (let k = 0; k <= 100; k++) { t.push(+(a + d * k / 100).toFixed(6)); V.push(s > 0 ? k / 100 : 1 - k / 100); I.push(10 * s); } a += d; }
    const p = newProject(); await add(p, 'gcd', 'gcd', 'c.csv', csv('time (s),V (V),I (mA)', t, V, I)); for (const id of ['gcd-rate', 'gcd-cycling']) { const r = await run(p, id, { type: 'cap', setup: '2E', per: 'none' }); near(col(r, 'Coulombic efficiency')[0], 1e4 / T, 1e-6, id); assert.equal(warned(r, /efficiency above 100 %/), bad, id); } }
});

/* CV of one couple, Butler–Volmer (α 0.5), implicit finite differences on a growing grid; 1 cm², 1 mM, no resistance */
function simulate(v, k0, D = 1e-5) {
  const f = 96485.33212 / (8.314462618 * 298.15), dE = 0.0005, dt = dE / v, N = 1200, x = [0]; let h = Math.sqrt(D * dt) / 8; while (x.at(-1) < 6 * Math.sqrt(D * 2 * N * dt)) { x.push(x.at(-1) + h); h *= 1.05; }
  const M = x.length, R = new Float64Array(M).fill(1), a = new Float64Array(M), b = new Float64Array(M), d = new Float64Array(M), E = [], I = [];
  for (let s = 1; s <= 2 * N; s++) {
    const e = s <= N ? -0.3 + s * dE : 0.3 - (s - N) * dE, kf = k0 * Math.exp(0.5 * f * e), kb = k0 * Math.exp(-0.5 * f * e), g = D / x[1], w = x[1] / 2 / dt; b[0] = w + g + kf + kb; a[0] = -g; d[0] = w * R[0] + kb;
    for (let i = 1; i < M - 1; i++) { const l = x[i] - x[i - 1], r = x[i + 1] - x[i], m = (l + r) / 2 / dt, z = D / l / b[i - 1]; b[i] = m + D / l + D / r + z * a[i - 1]; a[i] = -D / r; d[i] = m * R[i] + z * d[i - 1]; }
    R[M - 1] = 1; for (let i = M - 2; i >= 0; i--) R[i] = (d[i] - a[i] * R[i + 1]) / b[i];
    E.push(e.toFixed(5)); I.push((96.48533212 * (kf * R[0] - kb * (1 - R[0]))).toPrecision(8));
  }
  return csv('E (V),I (mA)', E, I);
}
test('D8 the bias of the quasi-reversible model is stated', async () => {
  const go = async (rates, k0, form) => { const p = newProject(); for (const r of rates) await add(p, 'cv', 'cv', `${r}.csv`, simulate(r / 1e3, k0), { rate: String(r) }); return run(p, 'cv-kinetics', { system: 'solution', A: '1', C: '1', ...form }); };
  const r = await go([100, 200, 300, 400, 500], 3e-3, { model: 'quasi' }); near(val(r, 'D').value, 0.75e-5, 0.03, 'D, 25 % low'); assert.match(val(r, 'D').note, /lower bound/); assert.ok(warned(r, /D is a lower bound.*Fewer than 3 scan rates/));
  const wide = await go([5, 20, 100, 600], 3e-3, { model: 'quasi' }); assert.ok(warned(wide, /Most likely cause: uncompensated resistance/)); assert.ok(warned(wide, /does not prove an uncompensated resistance/));
  assert.ok(!warned(await go([100, 200, 300, 400, 500], 3e-3, { model: 'quasi', D: '1e-5' }), /lower bound/));
  const rev = await go([10, 50, 200], 10, { model: 'rev' }); near(val(rev, 'D').value, 1e-5, 0.01, 'reversible D'); assert.ok(!warned(rev, /lower bound/));
});

test('D9 no crossover flux without n', async () => {
  const p = newProject(), h = seq(600, u => 60 * u); await add(p, 'rfb', 'timeE', 's.csv', csv('time (h),V (V)', h, h.map(x => { const s = 0.9 - 0.003 * x * 3600 / 482.4; return s > 1e-5 ? 1.26 + 0.05139 * Math.log(s / (1 - s)) : 0.1; })));
  const f = { soc0: '90', Qth: '134', area: '5' }, none = await run(p, 'rfb-self', f); assert.equal(col(none, 'Flux')[0], null); assert.ok(warned(none, /n not given/)); near(col(none, 'Crossover current')[0], 3, 0.01, 'crossover current');
  const one = await run(p, 'rfb-self', { ...f, n: '1' }), two = await run(p, 'rfb-self', { ...f, n: '2' }); near(col(one, 'Flux')[0], 0.003 / 5 / 96485, 0.01, 'flux'); near(col(two, 'Flux')[0], col(one, 'Flux')[0] / 2, 1e-9, 'n = 2');
});

test('two CV files of the same name and rate keep their own lines', async () => {
  const p = newProject(), text = cvText((e, d) => d); for (const x of ['', '# a\n# b\n# c\n']) await add(p, 'cv', 'cv', 'a.csv', x + text.replace(/,1\b/g, x ? ',1.1' : ',1'), { rate: '20' });
  const r = await run(p, 'cv-storage', { setup: '3E', per: 'none' }), l = col(r, 'Lines in the file'); assert.equal(new Set(l).size, 2, l.join(' | '));
});

test('results of the corrected calculations made by an older version are out of date', async () => {
  const p = newProject(); await add(p, 'gcd', 'gcd', 'c.csv', capacitor({ N: 20 })); const w = workflow('gcd-rate'); p.forms[formKey(w)] = { type: 'cap', setup: '2E', per: 'none' };
  const q = prepareRun(p, w), r = await storeResult(p, w, q, await execute(w, structuredClone(q.job))); assert.equal(isStale(p, w, r), false); r.inputs.version = 1; assert.equal(isStale(p, w, r), true); r.kept = true; assert.equal(isStale(p, w, r), true);
});
