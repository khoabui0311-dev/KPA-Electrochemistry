// The defects D1–D10 of the technique review of #29: the reported inputs, their neighbours, and controls that must not change.
// All data are synthetic; expected values come from closed forms or from the small simulator below, not from the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../src/project.mjs';
import { addDatasets } from '../src/suite/datasets.mjs';
import { suggestMapping } from '../src/suite/columns.mjs';
import { prepareRun, execute, formKey, storeResult, isStale } from '../src/suite/workflow.mjs';
import { readFileSync } from 'node:fs';
import { openProject } from '../src/project_file.mjs';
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
/* lowest and highest value of a quantity in every row, and the check that the main table leaves it empty and the limits hold the true value */
const limits = (r, c) => { const t = r.tables.find(x => /^Limits/.test(x.title)), at = e => t.columns.findIndex(x => x.startsWith(c) && x.endsWith(e)); return t.rows.map(x => [x[at(', lowest')], x[at(', highest')]]); };
const holds = (r, c, want, s) => { assert.ok(col(r, c).every(x => x === null), `${c} is not given as one number ${s}`); for (const [lo, hi] of limits(r, c)) assert.ok(lo <= want + 1e-7 && hi >= want - 1e-7 && hi > lo, `${c} ${s}: ${lo} to ${hi}, true ${want}`); };
const gcd = async (text, form = {}, id = 'gcd-rate', tech = 'gcd', meta = {}) => { const p = newProject(); await add(p, tech, 'gcd', 'c.csv', text, meta); return run(p, id, { type: 'cap', setup: '2E', per: 'none', ...form }); };

test('D3 known switches (a line on both sides) give exact values without a remark', async () => {
  for (const o of [{ N: 20 }, { N: 20, up: 40 }, { N: 50, rest: 5 }, { N: 20, sign: -1 }]) {
    const text = capacitor({ ...o, both: true }), r = await gcd(text, { sign: o.sign === -1 ? 'neg' : 'pos', rest: !!o.rest }), s = JSON.stringify(o); assert.deepEqual(r.warnings, [], s); assert.ok(!r.tables.some(t => /^Limits/.test(t.title)));
    near(col(r, 'Discharge capacity')[0], 0.96 / 3.6, 1e-6, `Q ${s}`); near(col(r, 'Charge capacity')[0], 0.96 / 3.6, 1e-6, `Q charge ${s}`); near(col(r, 'Cell capacitance')[0], 1, 1e-5, `C ${s}`); near(col(r, 'ESR')[0], 1, 1e-5, `ESR ${s}`);
    near(col(r, 'Energy efficiency')[0], 100 * (0.48 - 0.02) / (0.48 + (o.up || 20) / 1e3), 1e-6, `EE ${s}`);   // ∫U·I dt with U = q ± I·R
    assert.equal(r.figures.find(x => x.title === 'Voltage against time').panels[0].series[0].x.length, text.trim().split('\n').length - 1, 'measured points only');
  }
  for (const [id, tech] of [['gcd-cycling', 'gcd'], ['rfb-cycling', 'rfb']]) for (const x of col(await gcd(capacitor({ N: 40, both: true }), { area: '5', Qth: '1' }, id, tech), 'Discharge capacity')) near(x, 0.96 / 3.6, 1e-6, id);
});

/* 1 F, R, ±20 mA for 48 s, `rest` s at zero after each, clock shifted by `off`, a line every 2.4 s (odd lines `jit` later) up to `end` s;
   a line exactly at a switch shows the step that ends */
function series({ R = 2, rest = 8, off = 0, jit = 0, end = 336, cur = true }) {
  const per = 96 + 2 * rest, t = [], V = [], A = [];
  for (let i = 0; ; i++) { const x = +(2.4 * i + (i % 2 ? jit : 0)).toFixed(6); if (x > end + 1e-9) break; const y = x + off; let n = Math.floor(y / per), u = y - n * per; if (u < 1e-9 && y > 0) u = per; const [s, q] = u <= 48 + 1e-9 ? [1, u] : u <= 48 + rest + 1e-9 ? [0, 48] : u <= 96 + rest + 1e-9 ? [-1, 96 + rest - u] : [0, 0]; t.push(x); V.push((0.02 * q + 0.02 * s * R).toFixed(9)); A.push(20 * s); }
  return cur ? csv('time (s),V (V),I (mA)', t, V, A) : csv('time (s),V (V)', t, V);
}
test('D3 unknown switch times give limits that hold the true values, never one number', async () => {
  const E = (0.48 * 0.96 - 0.04 * 0.96), Ec = 0.48 * 0.96 + 0.04 * 0.96;   // W·s for 2 Ω
  for (const o of [{}, { jit: 0.3 }, { off: 1.8, rest: 0, end: 400 }]) {
    const s = JSON.stringify(o), form = { rest: o.rest !== 0 }, r = await gcd(series(o), form); assert.ok(warned(r, /does not say when the current switched/), s);
    holds(r, 'Discharge capacity', 0.96 / 3.6, s); holds(r, 'Coulombic efficiency', 100, s); holds(r, 'ESR', 2, s); holds(r, 'IR drop', o.rest === 0 ? 0.08 : 0.04, s); holds(r, 'Discharge time', 48, s); holds(r, 'Energy (', E / 3.6, s); holds(r, 'Mean power', 1e3 * E / 48, s); holds(r, 'Energy efficiency', 100 * E / Ec, s);
    near(col(r, 'Cell capacitance')[0], 1, 1e-6, `C needs no switch time ${s}`);
    for (const [id, tech] of [['rfb-cycling', 'rfb'], ['gcd-cycling', 'gcd']]) { const z = await gcd(series(o), { ...form, area: '5', Qth: '1', type: 'bat' }, id, tech); holds(z, 'Discharge capacity', 0.96 / 3.6, `${id} ${s}`); holds(z, 'Energy efficiency', 100 * E / Ec, id); assert.match(val(z, 'Mean coulombic efficiency').note, /between .* and .*not known/); }
  }
  { const p = newProject(); for (const x of ['a', 'b']) await add(p, 'gcd', 'gcd', `${x}.csv`, series({})); const r = await run(p, 'gcd-rate', { type: 'cap', setup: '2E', per: 'none' }), [lo, hi] = r.figures.find(f => f.title === 'Ragone plot').panels[0].series; assert.match(lo.name, /lowest/); assert.ok(lo.x[0] * 3.6 < E && hi.x[0] * 3.6 > E && lo.y[0] < 1e3 * E / 48 && hi.y[0] > 1e3 * E / 48, 'Ragone limits'); const v = val(r, 'ESR from the IR drop at all currents'); assert.equal(v.value, null); assert.match(v.note, /between/); }
  // a charge of 0 to 0.048 C hides in one interval of 2.4 s at 20 mA
  const [[lo, hi]] = limits(await gcd(series({ rest: 0, off: 1.8, end: 400 }), { rest: false }), 'Discharge capacity'); near(hi - lo, 2 * 0.048 / 3.6, 1e-6, 'two unknown switches');
  // without a current column: limits without rests, and a refusal where a rest was stated but cannot be found
  holds(await gcd(series({ rest: 0, off: 1.8, end: 400, cur: false }), { rest: false }, 'gcd-rate', 'gcd', { current: '20', currentUnit: 'mA' }), 'Discharge capacity', 0.96 / 3.6, 'stated current');
  const none = await gcd(series({ rest: 0, off: 1.8, end: 400, cur: false }), { rest: true }, 'gcd-rate', 'gcd', { current: '20', currentUnit: 'mA' }); assert.ok(warned(none, /not even limits are given/)); assert.deepEqual(limits(none, 'Discharge capacity')[0], [null, null]);
  // the usual coarse files, whose switches happen to lie on a line: that is not known either
  for (const N of [20, 50, 400]) { const r = await gcd(capacitor({ N }), { rest: false }); holds(r, 'Discharge capacity', 0.96 / 3.6, N); holds(r, 'ESR', 1, N); near(col(r, 'Cell capacitance')[0], 1, 1e-6, 'C'); }
});
test('D3 without a current column a rest found somewhere is no proof for the other steps', async () => {
  const text = series({ R: 2, rest: 8, off: 0, jit: 1.63, end: 448, cur: false }), stated = { current: '20', currentUnit: 'mA' };
  for (const [id, tech] of [['gcd-rate', 'gcd'], ['gcd-cycling', 'gcd'], ['rfb-cycling', 'rfb']]) {
    const r = await gcd(text, { rest: true, area: '5', Qth: '1' }, id, tech, stated); assert.ok(warned(r, /not even limits are given/), id);
    for (const c of ['Discharge capacity', 'Charge capacity', 'Coulombic efficiency', 'Energy efficiency']) { assert.ok(col(r, c).every(x => x === null), `${id} ${c}`); assert.ok(limits(r, c).flat().every(x => x === null), `${id} ${c}, limits`); }
  }
});
/* 1 F with R from a list of [seconds, mA]; a line every dt s (odd ones jit later); `mark(i)`: switch i has a line on both sides */
function program({ seg, R = 2, dt = 2.4, jit = 0, off = 0, mark = () => false, noise = 0, cur = true, sign = 1 }) {
  const T = [0], q = [0], L = []; let z = 0; for (const [d, i] of seg) { T.push(T.at(-1) + d); q.push(q.at(-1) + d * i / 1e3); }
  const put = (x, k, o) => L.push([x + off, q[k] + (x - T[k]) * seg[k][1] / 1e3 + seg[k][1] / 1e3 * R + noise * Math.sin(12.9898 * ++z * z), seg[k][1] * sign, o]);
  for (let n = 0; ; n++) { const x = n * dt + (n % 2 ? jit : 0); if (x > T.at(-1) + 1e-9) break; let k = 0; while (k < seg.length - 1 && x > T[k + 1] + 1e-9) k++; if (!T.some((y, i) => i && i < seg.length && Math.abs(x - y) < 1e-9 && mark(i))) put(x, k, 1); }
  for (let i = 1; i < seg.length; i++) if (mark(i)) { put(T[i], i - 1, 0); put(T[i], i, 2); }
  L.sort((a, b) => a[0] - b[0] || a[3] - b[3]); const c = k => L.map(l => (k === 2 ? l[2] : l[k].toFixed(k ? 8 : 6))); return cur ? csv('time (s),V (V),I (mA)', c(0), c(1), c(2)) : csv('time (s),V (V)', c(0), c(1));
}
test('D3 every switch and rest of a cycle is checked: true values inside the limits, or nothing', async () => {
  const all = () => true, no = () => false, odd = i => i % 2 === 1, even = i => i % 2 === 0, stated = { current: '20', currentUnit: 'mA' }, count = { given: 0, held: 0 };
  const PROGRAMS = { none: [[48, 20], [48, -20]], rests: [[48, 20], [8, 0], [48, -20], [8, 0]], one: [[48, 20], [8, 0], [48, -20]], after: [[48, 20], [48, -20], [8, 0]], long: [[48, 20], [60, 0], [48, -20], [30, 0]], pause: [[48, 20], [24, -20], [8, 0], [24, -20]], unequal: [[96, 10], [8, 0], [48, -20], [8, 0]] };
  for (const [name, s] of Object.entries(PROGRAMS)) for (const cur of [true, false]) for (const mark of [no, all, odd, even]) for (const [jit, off, R, noise, sign] of [[0, 0, 2, 0, 1], [1.63, 0, 2, 0, -1], [0.7, 1.8, 0.5, 0.002, 1]]) {
    if (!cur && name === 'unequal') continue;   // one stated current cannot describe it
    const text = program({ seg: [...s, ...s, ...s, [20, 20]], jit, off, R, noise, mark, cur, sign }), what = `${name}, current ${cur}, ${mark}, ${[jit, off, R, noise, sign]}`, rest = cur || s.some(x => !x[1]);
    for (const [id, tech] of [['gcd-rate', 'gcd'], ['rfb-cycling', 'rfb']]) {
      let r; try { r = await gcd(text, { rest, area: '1', Qth: '1', sign: cur && sign < 0 ? 'neg' : 'pos' }, id, tech, cur ? {} : stated); } catch (e) { assert.match(e.message, /No complete charge–discharge cycle/); continue; }
      const loose = r.tables.some(t => /^Limits/.test(t.title));
      for (const [c, want] of [['Discharge capacity', 0.96 / 3.6], ['Charge capacity', 0.96 / 3.6], ['Coulombic efficiency', 100]]) for (const [lo, hi] of loose ? limits(r, c) : col(r, c).map(x => [x, x])) { if (lo === null || hi === null) { count.held++; assert.ok(r.warnings.length, `${what}: said why`); continue; } count.given++; assert.ok(lo <= want * (1 + 1e-6) && hi >= want * (1 - 1e-6), `${id} ${c}, ${what}: ${lo} to ${hi}, true ${want}`); }
      if (!cur && rest) assert.ok(col(r, 'Discharge capacity').every(x => x === null), `${what}: no number without evidence`);
    }
  }
  assert.ok(count.given > 500 && count.held > 100, JSON.stringify(count));
});
test('D3 what cannot be established is withheld everywhere, also in the CSV', async () => {
  const two = [[48, 20], [8, 0], [48, -20], [8, 0]], r = await gcd(program({ seg: [...two, ...two, [20, 20]], cur: false }), { rest: true, area: '5', Qth: '1' }, 'rfb-cycling', 'rfb', { current: '20', currentUnit: 'mA' });
  for (const n of ['Mean coulombic efficiency', 'Mean voltage efficiency', 'Mean energy efficiency', 'Utilization, first cycle', 'Mean discharge power density, first cycle']) { assert.equal(val(r, n).value, null, n); assert.match(val(r, n).note, /cannot be given/); }
  assert.ok(r.values.filter(v => /Retention|fade/.test(v.name)).every(v => v.value === null)); assert.ok(!r.figures.some(f => f.title === 'Voltage against capacity'), 'no charge axis from an unknown step');
  const text = resultCsv({ title: '', methods: [], names: {}, inputs: { datasets: [], params: {} }, ...r }); assert.match(text, /not even limits are given/); assert.match(text, /cannot be given/);
  const rate = await gcd(program({ seg: [...two, ...two, [20, 20]], cur: false }), { rest: true }, 'gcd-rate', 'gcd', { current: '20', currentUnit: 'mA' }); for (const c of ['Cell capacitance', 'IR drop', 'ESR', 'ΔV after', 'Discharge time', 'Energy (', 'Mean power', 'Mean charge voltage']) assert.equal(col(rate, c)[0], null, c);
  // the current shows a second part of the discharge that the tool leaves out: withheld, not half a capacity
  const s = [[48, 20], [24, -20], [8, 0], [24, -20]], part = await gcd(program({ seg: [...s, ...s, [20, 20]], R: 0.5 }), { area: '5', Qth: '1' }, 'rfb-cycling', 'rfb'); assert.ok(col(part, 'Discharge capacity').every(x => x === null)); assert.ok(warned(part, /pauses inside a step|continues beyond the end/));
  // a file that starts within a charge: the first charge has a lowest value only, so its efficiency has a highest one
  const cut = await gcd(program({ seg: [[48, 20], [48, -20], [48, 20], [48, -20], [20, 20]], off: 5 }), { rest: false, area: '5', Qth: '1' }, 'rfb-cycling', 'rfb'), [ce0] = limits(cut, 'Coulombic efficiency'), [q0] = limits(cut, 'Charge capacity'); assert.equal(ce0[0], 0); assert.ok(ce0[1] >= 100); assert.ok(q0[0] <= 0.96 / 3.6 && q0[1] === null); assert.ok(warned(cut, /lowest value only/));
  // a rest that was marked but not found by the tool is not counted as discharge
  const m = await gcd(program({ seg: [...two, ...two, [20, 20]], R: 0.5, mark: () => true, cur: false }), { rest: true }, 'gcd-rate', 'gcd', { current: '20', currentUnit: 'mA' }); assert.equal(col(m, 'Discharge capacity')[0], null);
  await assert.rejects(gcd(program({ seg: [...two, ...two, [20, 20]], cur: false }), { rest: true, Qth: '1', T: '25', lo: '10', hi: '90' }, 'rfb-pseudo', 'rfb', { current: '20', currentUnit: 'mA' }), /cannot be told from slow charge/);
});
test('D3 no R² and no advice on the model from a discharge that is not resolved or has a pause', async () => {
  const advice = r => /R² 0|single capacitance|Consider "battery"/.test(resultCsv({ title: '', methods: [], names: {}, inputs: { datasets: [], params: {} }, ...r })), stated = { current: '20', currentUnit: 'mA' }, all = () => true, no = () => false;
  assert.ok(!advice(await gcd(series({ jit: 1.63, end: 448, cur: false }), { rest: true }, 'gcd-rate', 'gcd', stated)), 'reported file');
  const s = [[48, 20], [24, -20], [6, 0], [24, -20]], n = [[48, 20], [48, -20]];
  for (const mark of [no, all]) for (const cur of [true, false]) for (const R of [0, 0.5]) for (const dt of [1, 2.4]) { let r; try { r = await gcd(program({ seg: [...s, ...s, [20, 20]], R, dt, mark, cur }), { rest: true }, 'gcd-rate', 'gcd', cur ? {} : stated); } catch (e) { assert.match(e.message, /No complete/); continue; } assert.ok(!advice(r), `pause, marked ${mark()}, current ${cur}, ${R} Ω, ${dt} s`); }
  // the lowest current decides: another file is not taken in its place, and an unresolved file at a higher current does not hide it
  const curved = (i, cur = true) => { const t = [], V = [], A = []; let T = 0; for (let c = 0; c < 2; c++) for (const d of [1, -1]) for (let k = 0; k <= 50; k++) { const u = d > 0 ? k / 50 : 1 - k / 50; t.push((T + 1000 / i * k / 50).toFixed(6)); V.push(u ** 3); A.push(d * i); if (k === 50) T += 1000 / i; } return cur ? csv('time (s),V (V),I (mA)', t, V, A) : csv('time (s),V (V)', t, V); };
  const both = async list => { const p = newProject(); for (const [i, [text, meta]] of list.entries()) await add(p, 'gcd', 'gcd', `f${i}.csv`, text, meta); return run(p, 'gcd-rate', { type: 'cap', setup: '2E', per: 'none', rest: true }); }, held = i => [series({ jit: 1.63, end: 448, cur: false }), { current: String(i), currentUnit: 'mA' }];
  assert.ok(!advice(await both([held(20), [program({ seg: [...n, ...n], mark: all }).replace(/,-?20\b/g, x => x.replace('20', '40')), {}]]))); assert.ok(advice(await both([held(20), [curved(10), {}]])), 'a resolved curved discharge at the lowest current keeps the advice');
  // controls: curved cells keep it, straight ones and batteries do not get it
  assert.ok(advice(await gcd(curved(20)))); assert.ok(advice(await gcd(curved(20, false), { rest: false }, 'gcd-rate', 'gcd', stated))); assert.ok(!advice(await gcd(program({ seg: [...n, ...n], mark: all })))); assert.ok(!advice(await gcd(curved(20), { type: 'bat' })));
});
test('D3 a curved voltage line and a small IR drop stay inside the limits', async () => {
  const make = ({ N, R, b = 0, col3 = true }) => { const t = [], V = [], A = []; let T = 0, q = 0; for (let c = 0; c < 3; c++) for (const s of [20, -20]) for (let j = 0; j < N; j++) { T += 48 / N; q += Math.sign(s) * 0.96 / N; t.push(T.toFixed(6)); V.push((q + b * q * q + s / 1e3 * R).toFixed(8)); A.push(s); } return col3 ? csv('time (s),V (V),I (mA)', t, V, A) : csv('time (s),V (V)', t, V); };
  for (const N of [10, 20]) for (const R of [0, 0.05, 0.5]) for (const b of [0, 0.1]) for (const col3 of [true, false]) holds(await gcd(make({ N, R, b, col3 }), { rest: false }, 'gcd-rate', 'gcd', col3 ? {} : { current: '20', currentUnit: 'mA' }), 'ESR', R, `${N} points, ${R} Ω, b ${b}, column ${col3}`);
});
test('D3 a constant-voltage tail keeps its charge', async () => {
  // 0.02 A for 40 s, then the current falls exponentially to 5 % (τ 10 s), then discharge
  const Q = 0.8 + 0.2 * 0.95, tail = 10 * Math.log(20), make = both => { const t = [], V = [], I = []; let T = 0; const put = (x, v, i) => { t.push(+x.toFixed(6)); V.push(v); I.push(i); }; put(0, 0.02, 20); for (let c = 0; c < 2; c++) { if (both && c) put(T, 0.02, 20); for (let k = 1; k <= 40; k++) put(T + k, 0.02 + 0.02 * k, 20); T += 40; for (let k = 1; k <= 200; k++) put(T + tail * k / 200, 0.82 + 1e-6 * k, 20 * Math.exp(-tail * k / 200 / 10)); T += tail; if (both) put(T, 0.8, -20); for (let k = 1; k <= 50; k++) put(T + Q / 0.02 * k / 50, 0.8 - 0.8 * k / 50, -20); T += Q / 0.02; } return csv('time (s),V (V),I (mA)', t, V, I); };
  const r = await gcd(make(true), { type: 'bat' }); near(col(r, 'Discharge capacity')[0], Q / 3.6, 1e-6, 'discharge'); near(col(r, 'Charge capacity')[0], Q / 3.6, 1e-3, 'charge'); near(col(r, 'Coulombic efficiency')[0], 100, 1e-3, 'CE');
  const u = await gcd(make(false), { type: 'bat' }); holds(u, 'Discharge capacity', Q / 3.6, 'tail'); holds(u, 'Coulombic efficiency', 100, 'tail');
});

test('D4 a sharp piezoionic peak is not averaged away; a broad one is read as before', async () => {
  const make = async (tr, td, dt, hold, noise = 0, peak = 'data') => { const G = t => (t <= 0 ? 0 : 5e-3 * (td * (1 - Math.exp(-t / td)) - tr * (1 - Math.exp(-t / tr)))), st = [[20, 10], [20 + hold, -10]], t = seq(Math.round((20 + 2 * hold) / dt) + 1, (_, i) => +(i * dt).toFixed(4)), f = (x, g) => st.reduce((a, [q, l]) => a + l * g(x - q), 0), V = t.map((x, i) => 1e3 * f(x, y => (G(y) - G(y - 0.05)) / 0.05) + noise * Math.sin(12.9898 * i * i)); const p = newProject(); await add(p, 'piezo', 'piezo', 'v.csv', csv('time (s),voltage (mV),stress (kPa)', t, V, t.map(x => f(x, y => Math.min(1, Math.max(0, y / 0.05)))))); return { r: await run(p, 'pz-events', { model: 'rd', peak }), top: Math.max(...V) }; };
  for (const [dt, hold] of [[0.01, 60], [0.02, 60]]) { const { r, top } = await make(0.05, 0.3, dt, hold); near(col(r, 'Peak (mV)')[0], top, 0.01, `peak at ${dt} s`); near(Math.abs(val(r, 'Sensitivity, presses and releases').value), top / 10, 0.015, 'sensitivity'); if (dt === 0.01) assert.ok(warned(r, /sharp peaks.*21 points/)); }
  const { r } = await make(0.5, 6, 0.01, 60, 0.05); assert.ok(!warned(r, /sharp/)); assert.deepEqual(col(r, 'Points averaged'), [21, 21]);
  /* closed form of the response to a 50 ms ramp: maximum on a fine grid */
  const G = (t, tr, td) => (t <= 0 ? 0 : 5 * (td * (1 - Math.exp(-t / td)) - tr * (1 - Math.exp(-t / tr)))), ramp = (tr, td) => { let m = [0, 0]; for (let t = 0; t < 5 * td; t += 1e-4) { const v = 10 * (G(t, tr, td) - G(t - 0.05, tr, td)) / 0.05; if (v > m[1]) m = [t, v]; } return m; }, step = (tr, td) => { const t = Math.log(td / tr) / (1 / tr - 1 / td); return [t, 50 * (Math.exp(-t / td) - Math.exp(-t / tr))]; };
  for (const [tr, td, dt, hold] of [[0.05, 0.3, 0.01, 60], [0.05, 0.3, 0.02, 300], [0.08, 0.41, 0.01, 40], [0.08, 0.41, 0.04, 90], [0.7, 4, 0.02, 35]]) for (const [peak, want] of [['curve', ramp(tr, td)], ['fit', step(tr, td)]]) {
    const z = (await make(tr, td, dt, hold, 0, peak)).r, s = `${peak} ${tr}/${td} s, every ${dt} s`; const tol = peak === 'curve' ? 0.006 : 0.05;   // the tool finds 0.12 to 0.15 s for the 0.05 s change, which raises the peak calculated for a sudden one
    near(col(z, 'Peak (mV)')[0], want[1], tol, s); const at = col(z, 'Time to peak')[0] + (peak === 'curve' ? col(z, 'Start (s)')[0] - 20 : 0); assert.ok(Math.abs(at - want[0]) < Math.max(dt, 0.05 * want[0]), `time ${s}: ${at}, expected ${want[0]}`); assert.deepEqual(col(z, 'Points averaged'), [null, null], 'no width of an average with a calculated peak'); near(Math.abs(val(z, 'Sensitivity, presses and releases').value), want[1] / 10, tol + 0.002, `S ${s}`); assert.equal(warned(z, /is an extrapolation. It depends/), peak === 'fit' && tr < 0.1, `extrapolation ${s}`); assert.match(val(z, 'Sensitivity, presses and releases').note, peak === 'fit' ? /sudden load change, without/ : /of the fitted curve/);
    if (peak === 'curve') { const c = z.figures.find(f => f.title === 'Response of each event').panels[0].series.find(q => q.name === 'fits'), m = Math.max(...c.y); assert.ok(m <= col(z, 'Peak (mV)')[0] * (1 + 1e-9), 'nothing drawn above the peak'); near(m, col(z, 'Peak (mV)')[0], 0.01, 'drawn curve'); }
  }
});

const J = [0.02, 0.05, 0.1, 0.2, 0.5, 1];
async function cell(form, j = J, meta = { hfr: '.1' }) { const p = newProject(); await add(p, 'ely', 'iv', 'u.csv', csv('j (A/cm2),U (V)', j, j.map(x => 1.4 + 0.3 * Math.abs(x))), meta); return run(p, 'ely-cell', { type: 'water', catP: 'H2', anP: 'O2', T: '25', jT: '1', feC: '100', feA: '100', refK: 'none', ...form }); }
test('D5 electrolyzer voltages only where they are known', async () => {
  await assert.rejects(cell({ T: '800' }), /up to 100 °C/); await assert.rejects(cell({ T: '101' }), /up to 100 °C/);
  const w = await cell({ T: '80' }); near(val(w, 'Reversible voltage E_rev').value, 1.229 - 0.252 * 55 / 298.15, 1e-3, 'water, 80 °C'); assert.match(val(w, 'Reversible voltage E_rev').note, /at 80 °C.*constant ΔH and ΔS; liquid water, gases at 1 bar.*0 to 100 °C/);
  assert.match(val(w, 'Thermoneutral voltage E_tn').note, /value at 25 °C, used at 80 °C as if ΔH were constant; liquid water/); assert.ok(warned(w, /E_tn and its efficiency use the 25 °C value/)); assert.match(w.tables[0].note, /Efficiency on E_rev: at 80 °C.*Efficiency on E_tn: value at 25 °C/);
  const c25 = await cell({ T: '25' }); assert.match(val(c25, 'Thermoneutral voltage E_tn').note, /^at 25 °C; liquid water/); assert.ok(!warned(c25, /E_tn and its/)); near(col(c25, 'Energy efficiency, E_rev')[0], 100 * 1.229 / 1.7, 1e-6, 'E_rev, 25 °C'); near(col(c25, 'Energy efficiency, E_tn')[0], 100 * 1.481 / 1.7, 1e-6, 'E_tn, 25 °C');
  await assert.rejects(cell({ T: '-20' }), /below 0 °C no phase/); await assert.rejects(cell({ type: 'urea', anP: 'N2', T: '-20' }), /below 0 °C/); await cell({ T: '0' }); await cell({ T: '100' });
  const cold = await cell({ type: 'custom', catR: 'HER', catP: 'custom', anR: 'OER', anP: 'O2', T: '-20', Erev: '1.2', n: '2', M: '2.016' }); assert.equal(val(cold, 'Reversible voltage E_rev').value, 1.2, 'a typed voltage is respected'); assert.match(val(cold, 'Reversible voltage E_rev').note, /given by you/);
  const u = await cell({ type: 'urea', anP: 'N2', T: '80' }); assert.match(val(u, 'Reversible voltage E_rev').note, /25 °C, not corrected to 80/); assert.ok(warned(u, /known at 25 °C only/));
  assert.ok(!warned(await cell({ type: 'urea', anP: 'N2', T: '25' }), /known at 25 °C only/));
  const own = await cell({ type: 'custom', catR: 'HER', catP: 'custom', anR: 'OER', anP: 'O2', T: '800', Erev: '0.977', n: '2', M: '2.016' }); assert.equal(val(own, 'Reversible voltage E_rev').value, 0.977); near(col(own, 'Energy efficiency, E_rev')[0], 100 * 0.977 / 1.7, 1e-6, 'typed E_rev'); assert.equal(col(own, 'Energy efficiency, E_tn')[0], null); assert.equal(val(own, 'Thermoneutral voltage E_tn').value, null);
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
  for (const [T, bad] of [[95, true], [99.6, true], [100, false], [101, false]]) { const t = [], V = [], I = []; let a = 0; for (let c = 0; c < 3; c++) for (const [s, d] of [[1, T], [-1, 100]]) { for (let k = 0; k <= 100; k++) { t.push(+(a + d * k / 100).toFixed(6)); V.push(s > 0 ? k / 100 : 1 - k / 100); I.push(10 * s); } a += d; }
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
  const go = async (rates, k0, form) => { const p = newProject(); for (const r of rates) await add(p, 'cv', 'cv', `${r}.csv`, simulate(r / 1e3, k0), { rate: String(r) }); return run(p, 'cv-kinetics', { def: 'top', base: 'none', system: 'solution', A: '1', C: '1', ...form }); };
  const r = await go([100, 200, 300, 400, 500], 3e-3, { model: 'quasi' }); near(val(r, 'D').value, 0.75e-5, 0.03, 'D, 25 % low'); assert.match(val(r, 'D').note, /lower bound/); assert.ok(warned(r, /D is a lower bound.*Fewer than 3 scan rates/));
  const wide = await go([5, 20, 100, 600], 3e-3, { model: 'quasi' }); assert.ok(!warned(wide, /most likely/i)); assert.ok(warned(wide, /k⁰ falls by 37 %.*do not show the cause.*in no order.*interpolation.*uncompensated resistance \(no R_u was entered.*film.*bandwidth/)); assert.equal(val(wide, 'Model').note, 'chosen by you');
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

test('results saved by rc.4 stay as they were and are out of date', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_rc4.kpa.json', import.meta.url), 'utf8'), { project: p } = await openProject(text), old = JSON.parse(text).results; assert.equal(p.results.length, 3);
  p.results.forEach((r, i) => { assert.equal(isStale(p, workflow(r.workflow), r), true, r.workflow); assert.deepEqual(r.tables, old[i].tables); assert.equal(r.digest, old[i].digest); }); near(col(p.results[0], 'ESR')[0], 1.4, 1e-6, 'the old value is still shown');
});
