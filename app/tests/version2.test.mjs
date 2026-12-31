// Version 2.0: temperature programs, C-rate and utilization, results per volume, material values, folded settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate } from '../src/analysis.mjs';
import { ensureSeries, calculateSeries, isSeriesStale } from '../src/series.mjs';
import { spectrumTimes, timeAxis, programOf, logOf, temperaturesAt } from '../src/program.mjs';
import { splitForm, saysOf } from '../src/ui/simple.mjs';
import { headOf } from '../src/ui/headline.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { formOf, shownFields } from '../src/suite/workflow.mjs';
import { MATERIALS } from '../src/suite/materials.mjs';
import { add, run, csv, val, col } from './suite_util.mjs';

const R = 8.31446261815324, rel = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`), sigmaOf = C => 40 * Math.exp(-25000 / (R * (C + 273.15)));
const mpt = (min, started = '03/01/2026 10:00:00') => ['EC-Lab ASCII FILE', 'Nb header lines : 5', `Acquisition started on : ${started}`, '', 'time/s\tfreq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm', ...[100, 10, 1].map((f, i) => `${min * 60 + i}\t${f}\t${i + 1}\t${i + 1}`)].join('\n');
/* one spectrum every 10 min; the oven: 30 to 50 °C by 10, held 60 min, 1 °C/min. lag(min): what the membrane really has */
async function oven(n = 21, unstable = () => 1) {
  const p = newProject();
  for (let i = 0; i < n; i++) { const t = mpt(10 * i), [x] = await addImport(p, { name: `s${i}.mpt`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }); x.group = 'M'; Object.assign(x.analysis, { method: 'manual' }); Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '1' }); }
  const { at, zero } = timeAxis(spectrumTimes(p)), { program } = programOf({ way: 'steps', T0: '30', T1: '50', step: '10', hold: '60', rate: '1', cool: 'rate', zero: 'first', delay: '0' }), T = temperaturesAt(program.log, at, { zero });
  for (const [i, x] of p.spectra.entries()) { const C = T.get(x.id); x.temp = { ...x.temp, value: String(C), at: at.get(x.id), from: 'program' }; x.analysis.manualR = String(100e-4 / (sigmaOf(C) * unstable(i))); x.result = calculate(p, x).result; }
  Object.assign(ensureSeries(p, 'M').settings, { source: 'graph', steady: 'auto' });
  return { p, at, zero, T };
}
test('oven program: time of every spectrum from its file, set temperature, stable points at each step', async () => {
  const { p, at, zero, T } = await oven(), id = i => p.spectra[i].id;
  assert.equal(zero, Date.UTC(2026, 2, 1, 10, 0, 0)); assert.equal(at.get(id(3)), 1800);
  assert.deepEqual([0, 6, 7, 13, 14, 20].map(i => +T.get(id(i)).toFixed(6)), [30, 30, 40, 40, 50, 50]);
  const r = calculateSeries(p, 'M').result; assert.deepEqual(r.points.map(q => [Math.round(q.C), q.members.length]), [[30, 3], [40, 3], [50, 3]]); rel(r.arr.Ea, 25000, 1e-6);
  assert.deepEqual(r.points[0].members, [4, 5, 6].map(id)); assert.match(r.warnings.join(), /found automatically.*last 3 spectra/); assert.match(r.warnings.join(), /not measured ones/);
  p.series[0].result = r; assert.equal(isSeriesStale(p, p.series[0]), false); p.spectra[4].temp.at += 60; assert.equal(isSeriesStale(p, p.series[0]), true);
});
test('a step that never settles is named and not used; without times nothing is searched', async () => {
  const { p } = await oven(21, i => (i > 6 && i < 14 ? 1 + 0.05 * i : 1)), r = calculateSeries(p, 'M').result; assert.equal(r.points.filter(q => q.failed).length, 1); assert.match(r.warnings.join(), /40\.0 °C: 7 values not stable/);
  delete p.spectra[2].temp.at; assert.match(calculateSeries(p, 'M').errors.join(), /No time for: s2/);
});
test('temperature log: clock times are matched, a log without them needs the offset, outside is unknown', () => {
  const day = m => `2026-03-01 10:${String(m).padStart(2, '0')}:00`, { log } = logOf(csv(['Date', 'Temp (°C)'], [0, 10, 20, 30].map(day), [20, 30, 40, 50])), at = new Map([['a', 0], ['b', 300], ['c', 3600]]), zero = Date.UTC(2026, 2, 1, 10, 5, 0);
  assert.deepEqual([...temperaturesAt(log, at, { zero }).values()], [25, 30, null]);
  const min = logOf(csv(['Time (min)', 'T (K)'], [0, 10, 20], [300, 310, 320])).log; const T = temperaturesAt(min, at, { offset: 600 }); assert.ok(Math.abs(T.get('a') - 36.85) < 1e-9 && Math.abs(T.get('b') - 41.85) < 1e-9 && T.get('c') === null);
  assert.match(logOf('a,b\n1,2\n3,4\n').error, /No time and temperature/);
});
test('temperature log: a row number or a time without a unit is not taken for seconds until the user says so', () => {
  const rows = [[0, 60], [20, 40]], at = new Map([['a', 30]]), T = l => temperaturesAt(l, at).get('a');
  for (const name of ['index', 'Time', 'Point']) { const r = logOf(csv([name, 'Temperature/°C'], ...rows)); assert.equal(r.log, undefined, name); assert.equal(r.ask, name); }
  assert.equal(T(logOf(csv(['time/s', 'Temperature/°C'], ...rows)).log), 30);
  const m = logOf(csv(['index', 'Temperature/°C'], [0, 1], [20, 40]), undefined, 60).log; assert.equal(T(m), 30); assert.equal(m.names.t, 'index'); assert.equal(m.stated, 60);
  for (const [name, end] of [['Time (min)', 1], ['time_min', 1], ['Elapsed Time [h]', 1 / 60], ['Time (sec)', 60]]) assert.ok(Math.abs(T(logOf(csv([name, 'Temp (°C)'], [0, end], [20, 40])).log) - 30) < 1e-9, name);
  assert.equal(T(logOf(csv(['Time', 'Temp (°C)'], ['00:00:00', '00:01:00'], [20, 40])).log), 30);
});
test('a file with two cycles and no time column: only the first has the start of the file, the second is not known', async () => {
  const two = (cols, rows) => ['EC-Lab ASCII FILE', 'Nb header lines : 5', 'Acquisition started on : 03/01/2026 10:00:00', '', cols.join('\t'), ...rows.map(r => r.join('\t'))].join('\n'), C = ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm', 'cycle number'], D = [1, 2].flatMap(c => [100, 10, 1].map((f, i) => [f, i + c, i + 1, c]));
  const times = async t => { const p = newProject(); await addImport(p, { name: 'c.mpt', bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }); assert.equal(p.spectra.length, 2); return { p, a: timeAxis(spectrumTimes(p)) }; };
  const { p, a } = await times(two(C, D)); assert.deepEqual([...a.at.values()], [0, null]); assert.equal(a.zero, Date.UTC(2026, 2, 1, 10)); p.spectra.shift(); assert.deepEqual([...timeAxis(spectrumTimes(p)).at.values()], [null], 'the later cycle alone');
  assert.deepEqual([...(await times(two(['time/s', ...C], D.map((r, i) => [i * 100, ...r])))).a.at.values()], [0, 300]);
});
test('a comma between digits, text and a wrong number of holds are refused in an oven program, never read as other numbers', () => {
  const f = { way: 'list', list: '30; 40; 50', hold: '60', rate: '1', cool: 'rate', zero: 'first', delay: '0' }, holds = o => programOf({ ...f, ...o }).program.holds, says = (o, re) => { const r = programOf({ ...f, ...o }); assert.equal(r.program, undefined); assert.match(r.error, re); };
  assert.deepEqual(holds({}), [60, 60, 60]); assert.deepEqual(holds({ hold: '60; 30; 7.5' }), [60, 30, 7.5]); assert.deepEqual(programOf({ ...f, list: '30, 40.5, −5' }).program.sp, [30, 40.5, -5]);
  says({ hold: '7,5' }, /comma in the hold times/); says({ list: '30,5; 40,5' }, /comma in the temperatures/); says({ hold: '60; 1h; 30' }, /"1h" is not a number/); says({ hold: '60; 30' }, /2 hold times are given for 3 steps/);
});
test('dates of a temperature log: day or month first, AM and PM, date and time in two columns; an ambiguous date is asked for', () => {
  const read = (head, rows, order) => logOf(csv(head, ...rows), undefined, null, order), H = ['Date', 'Temp (°C)'], at = (r, abs, t) => { assert.equal(r.error, undefined); assert.equal(r.log.abs, abs); assert.deepEqual(r.log.t, t); };
  at(read(H, [['12/03/2024 23:50', '13/03/2024 00:10'], [30, 31]]), Date.UTC(2024, 2, 12, 23, 50), [0, 1200]); at(read(H, [['03/12/2024 11:50 PM', '03/13/2024 12:10 AM'], [30, 31]]), Date.UTC(2024, 2, 12, 23, 50), [0, 1200]);
  at(read(H, [['2024-03-05 11:00:00 AM', '2024-03-05 1:00:00 PM'], [30, 31]]), Date.UTC(2024, 2, 5, 11), [0, 7200]); assert.deepEqual(read(['Time', 'Temp'], [['11:50:00 AM', '1:00:00 PM'], [30, 31]]).log.t, [42600, 46800]);
  const two = read(['No.', 'Datum', 'Uhrzeit', 'Temperatur'], [[1, 2], ['13.03.2024', '13.03.2024'], ['10:00', '10:10'], [30, 31]]); at(two, Date.UTC(2024, 2, 13, 10), [0, 600]); assert.equal(two.log.names.t, 'Datum + Uhrzeit');
  at(read(['Date', 'Time', 'Temp'], [['2024-03-05 00:00:00', '2024-03-05 00:00:00'], ['10:00:00', '10:10:00'], [30, 31]]), Date.UTC(2024, 2, 5, 10), [0, 600]);     // a day alone in Excel
  const both = [['05/03/2024 10:00', '05/03/2024 10:10'], [30, 31]], r = read(H, both); assert.equal(r.log, undefined); assert.deepEqual([r.ask, r.date], ['Date', '05/03/2024 10:00']);
  at(read(H, both, 'dmy'), Date.UTC(2024, 2, 5, 10), [0, 600]); at(read(H, both, 'mdy'), Date.UTC(2024, 4, 3, 10), [0, 600]);
});
test('programs that cannot be read say why; files without a clock need typed times', async () => {
  const f = { way: 'steps', T0: '30', T1: '50', step: '10', hold: '60', rate: '1', cool: 'rate', zero: 'first', delay: '0' };
  assert.match(programOf({ ...f, T0: '3,5' }).error, /first temperature/); assert.match(programOf({ ...f, hold: '' }).error, /hold/i); assert.match(programOf({ ...f, rate: '' }).error, /heating rate/i); assert.match(programOf({ ...f, zero: 'clock' }).error, /no clock time/);
  assert.deepEqual(programOf({ ...f, back: true }).program.sp, [30, 40, 50, 40, 30]);
  const p = newProject(), T = 'f/Hz,Re/Ohm,Im/Ohm\n100,1,-1\n10,2,-2\n1,3,-3\n'; for (const name of ['a.csv', 'b.csv']) await addImport(p, { name, bytes: new TextEncoder().encode(T), source: 'file', settings: suggest(T) });
  assert.deepEqual([...timeAxis(spectrumTimes(p)).at.values()], [null, null]);
});

/* a battery: charge and discharge at I (mA) for h hours */
const cell = (I, h) => { const t = [], V = [], A = [], n = 200, T = h * 3600; for (const [a, s, from, to] of [[0, 1, 3, 4], [T, -1, 3.9, 2.9]]) for (let k = 0; k <= n; k++) { t.push(a + T * k / n); V.push(from + (to - from) * k / n); A.push(s * I); } return csv(['Time (s)', 'Voltage (V)', 'Current (mA)'], t, V, A); };
const BAT = { type: 'bat', setup: '3E', rest: false, per: 'none' };
test('C-rate and utilization: LiFePO₄ from n and M, 1C from the theory or from the lowest current', async () => {
  const p = newProject(); await add(p, 'gcd', 'gcd', 'slow.csv', cell(0.1, 8)); await add(p, 'gcd', 'gcd', 'fast.csv', cell(1, 0.6));
  const Qt = 96485.33212 / (3.6 * 157.76), r = await run(p, 'gcd-rate', { ...BAT, theory: 'nM', nth: '1', Mth: '157.76', mact: '5' }); assert.ok(!r.errors, r.errors?.join());
  rel(val(r, 'Theoretical capacity'), Qt, 1e-9); rel(val(r, 'Current at 1C'), Qt * 0.005, 1e-9);
  col(r, 'C-rate and utilization', 'C-rate').forEach((v, i) => rel(v, [0.1, 1][i] / (Qt * 0.005), 1e-9)); col(r, 'C-rate and utilization', 'Utilization').forEach((v, i) => rel(v, 100 * [0.8, 0.6][i] / (Qt * 0.005), 1e-3));
  const m = await run(p, 'gcd-rate', { theory: '', mact: '' }); rel(val(m, 'Current at 1C'), 0.8, 1e-3); rel(col(m, 'C-rate and utilization', 'C-rate')[1], 1.25, 1e-3); assert.equal(val(m, 'Theoretical capacity'), undefined);
  assert.ok(headOf('gcd-rate', r).some(q => q.name === 'Utilization'));
});
test('results per volume: charge–discharge, cycling and CV', async () => {
  const p = newProject(); await add(p, 'gcd', 'gcd', 'a.csv', cell(0.1, 8));
  const r = await run(p, 'gcd-rate', { ...BAT, per: 'volume', volume: '0.002' }); rel(col(r, 'Results at each current', 'Discharge capacity (mAh/cm³)')[0], 400, 1e-3);
  const c = await run(p, 'gcd-cycling', { ...BAT, per: 'volume', volume: '0.002' }); rel(col(c, 'Cycles', 'Discharge capacity (mAh/cm³)')[0], 400, 1e-3);
  assert.match((await run(p, 'gcd-rate', { volume: '' })).warnings.join(), /electrode volume is missing/);
  // an ideal capacitor of 10 mF: i = C·v
  const E = [], I = []; for (let k = 0; k <= 100; k++) { E.push(k / 100); I.push(1); } for (let k = 100; k >= 0; k--) { E.push(k / 100); I.push(-1); }
  await add(p, 'cv', 'cv', 'cv.csv', csv(['E (V)', 'I (mA)'], E, I), { rate: '100' }); const s = await run(p, 'cv-storage', { setup: '3E', per: 'volume', volume: '0.5' }); assert.ok(!s.errors, s.errors?.join()); rel(col(s, 'Storage', 'Capacitance (F cm⁻³)')[0], 0.02, 0.01);
});
test('material values: the theoretical capacities known from the literature, offered and never filled in', () => {
  const Q = Object.fromEntries(MATERIALS.map(m => [m.k, 96485.33212 * m.x / (3.6 * m.M)])); for (const [k, v] of Object.entries({ lfp: 170, lco: 274, lmo: 148, lto: 175, tio2: 168 })) assert.ok(Math.abs(Q[k] - v) < 1, `${k} ${Q[k]}`);
  const wf = workflow('cv-kinetics'), p = newProject(), form = { ...formOf(p, wf), system: 'insertion' }, f = shownFields(wf, form, p); assert.ok(f.some(q => q.type === 'presets')); assert.ok(!form.rho && !form.M);
  assert.ok(!shownFields(wf, { ...form, system: 'solution' }, p).some(q => q.type === 'presets'));
});
test('simple view: no setting is lost, everything needed is in front, changed folded settings are named', () => {
  const p = newProject();
  for (const id of ['cv-dunn', 'cv-kinetics', 'gcd-rate', 'cat-lsv', 'ely-cell', 'rfb-cycling']) {
    const wf = workflow(id), form = formOf(p, wf), all = shownFields(wf, form, p), { main, more } = splitForm(wf, all), k = l => l.filter(f => f.k).map(f => f.k).sort();
    assert.deepEqual([...k(main), ...k(more)].sort(), k(all), id); for (const f of more) if (f.req) assert.notEqual(f.def ?? '', '', `${id} ${f.k}`);
    const f = more.find(q => q.type === 'num'); if (f) assert.match(saysOf(more, { ...form, [f.k]: '7' }).text, /Changed: .*7/);
  }
});
test('a missing input of a derived quantity does not hold back the measured capacity: 0.6 mAh stays', async () => {
  const p = newProject(); await add(p, 'gcd', 'gcd', 'b.csv', cell(0.6, 1)); const cap = (r, unit = 'mAh') => col(r, 'Results at each current', `Discharge capacity (${unit})`)[0], NONE = { theory: '', capth: '', nth: '', Mth: '', mact: '', volume: '' };
  for (const [o, why] of [[{ theory: 'value', capth: '170' }, /enter the active mass/], [{ theory: 'nM', Mth: '157.76', mact: '5' }, /enter the electrons per formula/], [{ theory: 'nM', nth: '1', mact: '5' }, /enter the molar mass/], [{ per: 'volume' }, /basis of the file \(the whole cell\), not per volume: the electrode volume is missing/]]) {
    const r = await run(p, 'gcd-rate', { ...BAT, ...NONE, ...o }); assert.equal(r.errors, undefined, String(r.errors)); rel(cap(r), 0.6, 1e-3); assert.match(r.warnings.join(), why); if (o.theory) { assert.equal(r.tables.some(t => t.title === 'C-rate and utilization'), false); assert.equal(val(r, 'Current at 1C'), undefined); }
  }
  const low = await run(p, 'gcd-rate', { ...BAT, ...NONE, theory: 'value', capth: '170', oneC: 'low' }); rel(val(low, 'Current at 1C'), 0.6, 1e-3); assert.ok(!low.tables.some(t => t.columns.some(c => c.startsWith('Utilization'))));
  rel(cap(await run(p, 'gcd-rate', { ...BAT, ...NONE, oneC: 'auto', per: 'volume', volume: '0.004' }), 'mAh/cm³'), 150, 1e-3); const c = await run(p, 'gcd-cycling', { ...BAT, ...NONE, per: 'volume' }); assert.equal(c.errors, undefined); rel(col(c, 'Cycles', 'Discharge capacity (mAh)')[0], 0.6, 1e-3);
});
