// Charge–discharge, cycling and redox flow battery. All science: KPA-GCD-01.
import { GCD_COMMIT } from '../version.mjs';
import { gcdSeries, rfbCycling, rfbTheoretical, polarizationSet, pseudoOCV, ocvFit, selfDischargeSet, RFB } from '../../lib/kpa_gcd.mjs';
import { MATERIALS } from './materials.mjs';
import { complete, increasing, basisOf, perSample, refuse } from './workflow.mjs';
import { limitsOf, quantity, lineLimits, corners, levelChange, longestGap } from './switches.mjs';

const TOOL = 'KPA-GCD-01', fin = Number.isFinite;
const STATED = { mA: [1e-3, 'A'], A: [1, 'A'], uA: [1e-6, 'A'], 'A/g': [1, 'A/g'], 'mA/g': [1e-3, 'A/g'], 'mA/cm2': [1e-3, 'A/cm²'] };
/* units of the results: factor from C, F, J, W (per cm² or per g) */
const UNITS = { A: { Q: [1 / 3.6, 'mAh'], C: [1, 'F'], E: [1 / 3.6, 'mWh'], P: [1e3, 'mW'], I: [1e3, 'mA'] }, 'A/cm²': { Q: [1 / 3.6, 'mAh/cm²'], C: [1e3, 'mF/cm²'], E: [1 / 3.6, 'mWh/cm²'], P: [1e3, 'mW/cm²'], I: [1e3, 'mA/cm²'] }, 'A/g': { Q: [1 / 3.6, 'mAh/g'], C: [1, 'F/g'], E: [1 / 3.6, 'Wh/kg'], P: [1e3, 'W/kg'], I: [1, 'A/g'] }, 'A/cm³': { Q: [1 / 3.6, 'mAh/cm³'], C: [1, 'F/cm³'], E: [1 / 3.6, 'mWh/cm³'], P: [1e3, 'mW/cm³'], I: [1e3, 'mA/cm³'] } };
const OHM = { A: 'Ω', 'A/cm²': 'Ω·cm²', 'A/g': 'Ω·g' };

const CONV = [{ k: 'dir', label: 'During charge the voltage', type: 'select', req: true, def: 'up', options: [['up', 'rises'], ['down', 'falls']] }, { k: 'sign', label: 'Charging current in the file is', type: 'select', req: true, def: 'pos', options: [['pos', 'positive'], ['neg', 'negative']], help: 'Only used when the file has a current column.' },
  { k: 'rest', label: 'There are rests between the steps', type: 'bool', def: true }];
const CHOICE = [{ k: 'cycle', label: 'Cycle', type: 'select', req: true, def: 'last', options: [['last', 'last complete cycle'], ['avg', 'average of all cycles'], ['n', 'cycle number…']] }, { k: 'cycleN', label: 'Cycle number', type: 'num', int: true, min: 1, req: true, show: f => f.cycle === 'n' }];
const PER = [{ k: 'per', label: 'Give results per', type: 'select', req: true, def: '', options: [['none', 'as the current in the file'], ['mass', 'mass'], ['area', 'area'], ['volume', 'volume']] }, { k: 'mass', label: 'Active mass', unit: 'mg', type: 'num', pos: true, show: f => f.per === 'mass' }, { k: 'area', label: 'Electrode area', unit: 'cm²', type: 'num', pos: true, show: f => f.per === 'area' }, { k: 'volume', label: 'Electrode volume', unit: 'cm³', type: 'num', pos: true, show: f => f.per === 'volume', help: 'Thickness × area of the active layer; 1 mm³ = 0.001 cm³.' }];
const amount = p => [p.per === 'mass' ? (p.mass === null ? null : p.mass / 1000) : p.per === 'area' ? p.area : p.per === 'volume' ? p.volume : null, p.per === 'mass' ? 'active mass' : p.per === 'volume' ? 'electrode volume' : 'electrode area'];
/* the wanted basis of the results; where it cannot be reached, those of the file, with the reason: what was measured is never held back for it */
function basisFor(basis, p, R) {
  const [a, what] = amount(p), want = { mass: 'A/g', area: 'A/cm²', volume: 'A/cm³' }[p.per], file = `The results are given on the basis of the file (${basis === 'A' ? 'the whole cell' : `per ${basis.slice(2)}`}), not per ${p.per}:`;
  if (want && basis !== want && (basis !== 'A' || !(a > 0))) { R.warn(`${file} ${basis !== 'A' ? `its current is already in ${basis}` : `the ${what} is missing`}.`); return { f: 1, basis }; }
  return perSample(basis, p.per, a, what);
}
const cyc = p => (p.cycle === 'n' ? p.cycleN : p.cycle);

/* the discharge current of the lines from a to b: the median of those with a current in the direction sd. Charging currents are not
   counted, because a cell is often charged and discharged at different currents */
function level(I, sd, a = 0, b = I.length - 1) {
  const mid = f => { let m = 0; for (let i = a; i <= b; i++) m = Math.max(m, f(I[i])); const on = []; for (let i = a; i <= b; i++) if (f(I[i]) > 0.05 * m) on.push(f(I[i])); return on.sort((x, y) => x - y)[on.length >> 1]; };
  return mid(x => x * sd) ?? mid(Math.abs);
}
/* the ticked files with their current: from the column, or the applied current stated by the user */
function pairsOf(data, p, R) {
  const bases = new Set(), pairs = data.map(d => {
    const own = !!d.cols.I, c = increasing(d, complete(d, own ? ['t', 'V', 'I'] : ['t', 'V']), false), stated = d.m.current;
    if (c.t.length < 5) refuse(`${d.name}: fewer than 5 usable points.`);
    let I, basis;
    if (own) {
      basis = d.basis.I; agree(d, c, p); const a = c.I.map(Math.abs), m = a.reduce((x, y) => Math.max(x, y), 0); if (!(m > 0)) refuse(`${d.name}: the current column is zero everywhere.`);
      I = level(c.I, p.sign === 'neg' ? 1 : -1);
      if (stated) R.warn(`${d.name}: the current column of the file is used, not the current you stated.`);
    } else { if (!stated) refuse(`${d.name}: the file has no current. State the applied current (Data, "About this measurement").`); const u = STATED[d.m.currentUnit]; if (!u) refuse(`${d.name}: choose the unit of the applied current.`); I = stated * u[0]; basis = u[1]; }
    bases.add(basis);
    return { t: c.t, V: c.V, I, basis, ...(own ? { Iarr: c.I, sd: p.sign === 'neg' ? 1 : -1 } : {}), label: d.name, cycle: cyc(p), d, c };
  });
  if (bases.size > 1) refuse(`The ticked datasets have currents on different bases (${[...bases].join(', ')}).`);
  return { pairs, basis: [...bases][0] };
}
/* the stated sign and direction must fit the data: while the voltage moves the charging way, the current is a charging one */
function agree(d, c, p) {
  const s = (p.dir === 'down' ? -1 : 1) * (p.sign === 'neg' ? -1 : 1); let yes = 0, no = 0;
  for (let k = 1; k < c.t.length; k++) { const w = (c.V[k] - c.V[k - 1]) * c.I[k] * s; if (c.t[k] > c.t[k - 1]) { if (w > 0) yes += w; else no -= w; } }
  if (no > yes) refuse(`${d.name}: the voltage moves the charging way while the current is a discharging one. Check "During charge the voltage" and "Charging current in the file".`);
}
/* why no quantity of a cycle can be given */
const WHY = {
  rest: 'the file has no current column and rests are stated. A rest cannot be told from slow charge or discharge by the voltage, so the start and length of the steps are not known. Import the current, or untick the rests if there are none',
  mark: 'the file has no current column, and two lines at the same time show a switch of the current that is not an end of the steps found (a rest or another step). Import the current',
  noise: 'the file has no current column, and the voltage also moves back inside a step, so it does not show where the steps end. Import the current',
  current: 'the recorded current does not agree with the steps the tool found by the voltage: a step continues beyond the end that was found, or contains the other direction. A step below 2 % of the largest current of the file also counts as rest',
  pause: 'the current pauses inside a step, and the file does not have a line on both sides of these switches',
  few: 'a step has fewer than two lines that certainly belong to it',
};
const some = (list, n = 5) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`;
/* the tool finds the cycles; what the file proves about the switch times decides whether its numbers can stand */
function calculate(tool, pairs, o, p, R, method = true) {
  const r = tool(pairs, o); if (r.error) return r; const loose = [];
  for (const q of r.pairs) {
    q.lim = q.all.map((m, i) => limitsOf(q.d, m, o, q.all[i - 1], q.all[i + 1])); q.used = q.pk.idx.map(i => q.lim[i]);
    const seen = tool === gcdSeries ? q.used : q.lim, open = seen.filter(l => !l.why && (!l.exact.cd || !l.exact.s)), held = seen.filter(l => l.why); if (!open.length && !held.length) continue; loose.push(q);
    for (const w of new Set(held.map(l => l.why))) { const at = held.filter(l => l.why === w).map(l => q.lim.indexOf(l) + 1); R.warn(`${q.d.label}, cycle${at.length > 1 ? 's' : ''} ${some(at)}: ${WHY[w]}. Charge, energy, efficiency, capacitance and ESR are left out; not even limits are given.`); }
    const wide = open.flatMap(l => (l.S ? ['cs', 'ce', 'ds', 'de'] : []).map(k => l.S[k]).filter(z => !z.begin && !z.end)).map(z => ({ ...z, gap: q.d.t[z.b] - q.d.t[z.a] })).reduce((m, z) => (z.gap > m.gap ? z : m), { gap: 0 }), gap = wide.gap, line = q.d.c.line, cut = open.some(z => z.S.cs.begin && !z.known(z.S.cs));
    if (gap > 0) R.warn(`${q.d.label}: the file does not say when the current switched, only between which lines (up to ${+gap.toPrecision(3)} s apart, e.g. lines ${line[wide.a]} and ${line[wide.b]}). Charge, energy, efficiencies and ESR are given as limits. Record a line on both sides of each switch for exact values.`);
    if (cut) R.warn(`${q.d.label}: the file starts while current flows and not at time 0, so the first charge has a lowest value only.`);
  }
  /* what the recorded current and the times say about the steps used: a change of the current, a hole in the recording */
  for (const q of r.pairs) {
    const seen = tool === gcdSeries ? q.used : q.lim, line = q.d.c.line, amp = v => `${+(v * 1e3).toPrecision(4)} m${q.d.basis}`;
    for (const l of q.lim) l.change = l.why ? null : levelChange(q.d, l.ds, l.de);
    const c = seen.filter(l => l.change); if (c.length) R.warn(`${q.d.label}, cycle${c.length > 1 ? 's' : ''} ${some(c.map(l => q.lim.indexOf(l) + 1))}: the recorded current changes inside the discharge (${amp(c[0].change.from)} to ${amp(c[0].change.to)} between lines ${line[c[0].change.a]} and ${line[c[0].change.b]}). Charge and energy are added up with the recorded current and stand. They do not belong to one current.${o.battery ? '' : ' Capacitance needs a constant current and is left out; whether the cell behaves as a capacitor or a battery cannot be read from this discharge.'}`);
    let hole = null; for (const l of seen) if (!l.why) for (const [i, j, name] of [[l.cs, l.ce, 'charge'], [l.ds, l.de, 'discharge']]) { const g = j > i && longestGap(q.d, i, j); if (g && g.w > 10 * g.usual && g.share >= 1 && !(g.share <= hole?.share)) hole = { ...g, name, n: q.lim.indexOf(l) + 1 }; }
    if (hole) R.warn(`${q.d.label}, cycle ${hole.n}: nothing is recorded for ${+hole.w.toPrecision(3)} s between lines ${line[hole.a]} and ${line[hole.b]} of the ${hole.name} (the lines are usually ${+hole.usual.toPrecision(3)} s apart). The current is taken as flowing on; ${+hole.share.toPrecision(2)} % of the charge of this step rests on that. If it paused there, the charge is too high by up to this part.`);
  }
  r.loose = loose.length > 0;
  if (r.loose && method) R.method('Where a switch lies between two lines, its time is not assumed: limits are the lowest and highest value over all possible switch times. In the unseen part of a step the current is that of the nearest line and the voltage changes no faster than in the neighbouring half of the step, or than its rate grows there. The limits hold only under these conditions; noise of the voltage is not part of them.', o.battery ? null : 'Capacitance at such switches: from the first to the last line of the discharge, which needs no switch time.');
  if (method) for (const own of new Set(r.pairs.map(q => !!q.d.Iarr))) R.method(own ? 'Steps are taken from the recorded current; below 2 % of its largest value it counts as rest. Between two lines of the same step the current is taken as a straight line; a pause, or a part of a step, that lies wholly between two lines cannot be seen.' : `Without a current column the steps are taken from the voltage, with the one stated current for charge and discharge. ${o.rest ? 'Rests are stated: results are given only for cycles whose switches, those of the rests included, all have two lines at the same time.' : 'You state that there are no rests; a rest in the file would count as charge or discharge.'}`);
  if (method) R.method('A discharge that is still running at the end of the file counts up to its last line.');
  return r;
}
/* CE above 100 % is always said; the only tolerance is the rounding of the calculation (1e-9), not one of the measurement */
function above(R, list) {
  const over = list.filter(q => q && q.lo > 100 * (1 + 1e-9)), may = list.filter(q => q && q.v === null && q.hi > 100 * (1 + 1e-9) && !over.includes(q)), top = a => String(+a.reduce((m, q) => Math.max(m, q.hi), 0).toPrecision(6));
  if (over.length) R.warn(`Coulombic efficiency above 100 % (up to ${top(over)} %) in ${over.length} of ${list.length} result${list.length > 1 ? 's' : ''}: more charge was taken out than put in. The charge steps may be incomplete or the current sign or zero is off.`);
  if (may.length) R.warn(`A coulombic efficiency above 100 % cannot be excluded in ${may.length} of ${list.length} result${list.length > 1 ? 's' : ''} (limits up to ${top(may)} %), because the switch times are not known.`);
}
const text = q => (fin(q.lo) && fin(q.hi) ? `between ${+q.lo.toPrecision(6)} and ${+q.hi.toPrecision(6)}: the switch times are not known` : 'cannot be given: the steps or their switch times are not known, see the warnings');
/* a single result: its value where proven, else its limits as the remark */
const single = (R, name, q, unit, note = '') => R.value(name, q.v, unit, { note: q.v === null && (q.lo !== null) ? text(q) + (q.n && q.of ? `; ${q.of}` : '') : note });
/* the same quantities as the main table, each with its lowest and highest value */
function limitTable(R, id, cols, rows, use) { R.table('Limits from the unknown switch times', [...id, ...cols.flatMap(([n]) => [`${n}, lowest`, `${n}, highest`])], rows.map((x, i) => [...x, ...use[i].flatMap(q => [q.lo, q.hi])]), 'A quantity with two equal limits is proven by the file. The main table leaves a quantity empty when its switch times are not known.'); }
/* one curve when every point is proven, else the lowest and the highest */
const spread = (name, slot, x, qs, f = v => v) => (qs.every(q => q.v !== null || !fin(q.lo)) ? [{ name, slot, x, y: qs.map(q => (q.v === null ? null : f(q.v))) }] : [['lowest', 'lo'], ['highest', 'hi']].map(([t, k]) => ({ name: `${name}, ${t}`, slot, open: k === 'hi', dash: k === 'hi' ? '4 3' : null, x, y: qs.map(q => f(q[k])) })));
const scaled = (q, f) => ({ v: q.v === null ? null : q.v * f, lo: q.lo * f, hi: q.hi * f });
/* a file can hold cycles at several currents: a row belongs to the discharge current of the cycles it uses */
function ofCycles(tool, pairs, o, R) {
  const r = tool(pairs, o); if (r.error) return;
  for (const q of r.pairs) { const d = pairs[q.d.index], use = q.pk.idx.map(i => q.all[i]).filter(m => m.i1 > m.i0); if (!d.Iarr || !use.length) continue; const l = use.map(m => level(d.Iarr, d.sd, m.i0 + 1, m.i1)).filter(x => x > 0); if (!l.length) continue; d.I = l.reduce((a, x) => a + x, 0) / l.length;
    const lo = Math.min(...l), hi = Math.max(...l); if (hi - lo > 0.02 * hi) R.warn(`${q.d.label}: the averaged cycles were discharged at different currents (${[lo, hi].map(v => `${+(v * 1e3).toPrecision(4)}`).join(' to ')} m${q.d.basis}). Choose one cycle number at a time to compare the currents.`); }
}
const engine = p => ({ chargeDir: p.dir === 'down' ? -1 : 1, rest: p.rest, ir: true, cycle: cyc(p) });
function report(r, R) {
  R.warn(r.warnings || []);
  for (const n of r.noCyc || []) R.warn(`${n}: no complete charge–discharge cycle found; not used.`);
  for (const q of r.pairs) {
    const S = q.d.gInfo.seg.segs.length, n = q.all.length, left = S - 2 * n, half = q.all.filter(m => !fin(m.Qch)).length;
    if (left > 0) R.warn(`${q.d.label}: ${left} step${left > 1 ? 's' : ''} outside a complete cycle (truncated or single) not used.`);
    if (half) R.warn(`${q.d.label}: the charge of ${half} cycle${half > 1 ? 's' : ''} is incomplete; no efficiency is given there.`);
    if (q.pk.note) R.warn(`${q.d.label}: ${q.pk.note}.`);
    if (q.d.Iarr && !q.all.some(m => m.Qdis > 0)) refuse(`${q.d.label}: no discharge current was found. Check "Charging current in the file" and the direction of the charge.`);
  }
}
/* V(t) with the used cycles marked, and V against capacity */
function profiles(R, r, U, S, every) {
  const list = r.pairs, tu = list.some(q => q.d.t.at(-1) - q.d.t[0] > 7200) ? [3600, 'h'] : [1, 's'];
  R.figure('Voltage against time', { x: { label: `Time (${tu[1]})` }, y: { label: 'Voltage (V)' }, series: list.map(q => ({ name: q.d.label, slot: q.d.d.slot, ds: q.d.d.id, markers: false, x: q.d.t.map(t => (t - q.d.t[0]) / tu[0]), y: q.d.V, row: q.d.c.line })) });
  const series = [], open = r.loose;
  for (const q of list) for (const k of every ? pickSome(q.all.length) : q.pk.idx) {
    const m = q.all[k], acc = (a, b) => { const x = [], y = [], row = []; let s = 0; for (let i = a; i <= b; i++) { if (i > a) s += (q.d.Iarr ? Math.abs(q.d.Iarr[i] + q.d.Iarr[i - 1]) / 2 : q.I) * (q.d.t[i] - q.d.t[i - 1]); x.push(s * S.f * U.Q[0]); y.push(q.d.V[i]); row.push(q.d.c.line[i]); } return { x, y, row, ds: q.d.d.id }; };
    const slot = every ? series.length : q.d.d.slot, name = every ? `cycle ${k + 1}` : `${q.d.label}, cycle ${k + 1}`;
    const l = q.lim[k], ok = l.exact.cd; if (l.why) continue; if (fin(m.Qch)) series.push({ name, slot, markers: false, dash: null, ...(ok ? acc(m.ic0, m.ic1) : acc(l.cs, l.ce)) }); series.push({ name, slot, markers: false, dash: null, ...(ok ? acc(m.i0, m.i1) : acc(l.ds, l.de)) });
    if (series.length > 24) break;
  }
  if (series.length) R.figure('Voltage against capacity', { x: { label: `Capacity${open ? ' since the first line of the step' : ''} (${U.Q[1]})` }, y: { label: 'Voltage (V)' }, series });
}
const pickSome = n => [...new Set([0, 1, Math.floor(n / 4), Math.floor(n / 2), Math.floor(3 * n / 4), n - 1])].filter(k => k >= 0 && k < n).sort((a, b) => a - b);

/* ---------- theoretical capacity and C-rate of a battery ---------- */
const NF = 96485.33212 / 3600, BY_FORMULA = f => f.type === 'bat' && f.theory === 'nM';      // F in A·h/mol
const THEORY = [{ k: 'theory', label: 'Theoretical capacity', type: 'select', def: '', options: [['value', 'given value'], ['nM', 'from electrons and molar mass']], show: f => f.type === 'bat', help: 'For the utilization, and for 1C.' },
  { k: 'capth', label: 'Its value', unit: 'mAh/g', type: 'num', pos: true, help: 'Empty: no utilization and no C-rate from it.', show: f => f.type === 'bat' && f.theory === 'value' },
  { type: 'presets', label: 'Material', title: 'Values of', options: MATERIALS.map(m => [m.k, m.name, { nth: String(m.x), Mth: String(m.M) }, `n = ${m.x}, M = ${m.M} g/mol`]), show: BY_FORMULA },
  { k: 'nth', label: 'Electrons per formula', type: 'num', pos: true, help: 'Empty: no theoretical capacity, no utilization.', show: BY_FORMULA }, { k: 'Mth', label: 'Molar mass', unit: 'g/mol', type: 'num', pos: true, help: 'Empty: no theoretical capacity, no utilization.', show: BY_FORMULA },
  { k: 'mact', label: 'Active mass', unit: 'mg', type: 'num', pos: true, show: f => f.type === 'bat' && !!f.theory && f.per !== 'mass', help: 'Leave empty when the file gives the current per gram.' },
  { k: 'oneC', label: '1C is the current for', type: 'select', req: true, def: 'auto', options: [['auto', 'the theoretical capacity, if given'], ['low', 'the capacity at the lowest current']], show: f => f.type === 'bat' }];
/* I: current, Q: discharge capacity (C) of every row, both on the basis of the file */
function cRates(R, r, z, p, basis) {
  const per = p.theory === 'value' ? p.capth : p.theory === 'nM' && p.nth > 0 && p.Mth > 0 ? 1000 * p.nth * NF / p.Mth : null, m = p.per === 'mass' ? p.mass : p.mact;      // mAh/g, mg
  let full = null;
  /* what the theoretical capacity still needs; only what follows from it is held back, never the measured capacity */
  const miss = !p.theory ? '' : !per ? (p.theory === 'value' ? 'enter the theoretical capacity' : `enter ${[!(p.nth > 0) && 'the electrons per formula', !(p.Mth > 0) && 'the molar mass'].filter(Boolean).join(' and ')}`)
    : basis === 'A/cm²' ? 'the theoretical capacity is per gram, and the current in the file is per area. Import the current itself' : basis === 'A' && !(m > 0) ? 'enter the active mass, because the theoretical capacity is per gram' : basis === 'A/g' && m > 0 ? 'the current is already per gram, and an active mass is given too. Leave it empty, or it would be counted twice' : '';
  if (miss) R.warn(`No utilization${p.oneC === 'auto' ? ' and no C-rate' : ''}: ${miss}. The measured capacities do not depend on it.`);
  if (per) {
    if (!miss) full = per * 3.6 * (basis === 'A' ? m / 1000 : 1);
    R.value('Theoretical capacity', per, 'mAh/g', { note: p.theory === 'nM' ? 'n·F/(3.6·M)' : 'given by you' });
  }
  if (miss && p.oneC === 'auto') return;
  const low = r.rows.reduce((a, x, i) => (a < 0 || x.I < r.rows[a].I ? i : a), -1), ref = z[low]?.Q ?? NONE, near = ref.v === null && ref.lo > 0 && ref.hi / ref.lo < 1.02, measured = ref.v ?? (near ? (ref.lo + ref.hi) / 2 : null), byTheory = p.oneC === 'auto' && full !== null, one = byTheory ? full : measured, u = basis === 'A' ? [1e3, 'mA'] : basis === 'A/g' ? [1e3, 'mA/g'] : [1e3, 'mA/cm²'];
  if (!(one > 0)) R.warn('No C-rate is given: the capacity at the lowest current is not known well enough (the limits are more than 2 % apart).');
  else if (near && one === measured) R.warn(`The capacity at the lowest current is known within ${(100 * (ref.hi / ref.lo - 1)).toPrecision(2)} %, because the switch times are not in the file; its middle is used for the C-rate.`);
  else R.value('Current at 1C', one / 3600 * u[0], u[1], { note: byTheory ? 'empties the theoretical capacity in one hour' : `empties the capacity of ${r.rows[low].label} in one hour` });
  if (!(one > 0) && !full) return;
  const rate = r.rows.map(x => (one > 0 ? x.I * 3600 / one : null)), loose = z.some(x => x.Q.v === null && fin(x.Q.lo)), part = by => ['v', 'lo', 'hi'].map(k => z.map(x => (by > 0 && x.Q[k] !== null && fin(x.Q[k]) ? 100 * x.Q[k] / by : null))), used = part(full), kept = part(measured), cols = (name, q) => (loose ? [[`${name}, lowest (%)`, q[1]], [`${name}, highest (%)`, q[2]]] : [[`${name} (%)`, q[0]]]);
  const list = [...(full ? cols('Utilization', used) : []), ...(measured > 0 ? cols('Capacity against the lowest current', kept) : [])];
  R.table('C-rate and utilization', ['Dataset', `Current (${u[1]})`, 'C-rate (1/h)', ...list.map(q => q[0])], r.rows.map((x, i) => [x.label, x.I * u[0], rate[i], ...list.map(q => q[1][i])]), full ? 'Utilization: discharge capacity as a part of the theoretical one.' : '');
  if (full && used[1].some(v => v > 100.5)) R.warn(`The measured capacity is above the theoretical one (up to ${Math.max(...used[1]).toFixed(0)} %). Check the active mass, the material and side reactions.`);
  if (one > 0 && r.rows.length > 1) R.figure('Capacity against C-rate', { x: { label: 'C-rate (1/h)', scale: 'log' }, y: { label: full ? 'Utilization (% of theoretical)' : 'Capacity (% of that at the lowest current)' }, zero: true, series: spread(full ? 'utilization' : 'capacity', 0, rate, z.map(x => x.Q), v => 100 * v / (full ?? measured)) });
  R.method('C-rate = current / current at 1C. 1C empties the reference capacity in one hour; at a high rate the discharge ends earlier, because less capacity is reached.');
}

/* ---------- rate series ---------- */
const TYPE = { k: 'type', label: 'Type of cell', type: 'select', req: true, def: '', options: [['cap', 'capacitor (linear discharge)'], ['bat', 'battery (plateaus)']], help: 'A battery is described by its capacity; no capacitance is given.' };
const TWO = { k: 'setup', label: 'Electrodes', type: 'select', req: true, def: '', options: [['2E', 'full cell (two electrodes)'], ['3E', 'three electrodes']], help: 'Energy, power and energy efficiency belong to a full cell.' };
const rate = {
  id: 'gcd-rate', version: 8, title: 'Capacity, capacitance, ESR, Ragone', tool: TOOL, kinds: ['gcd'], meta: ['current', 'currentUnit'],
  about: 'One cycle (or the average) of each ticked file: charge and discharge capacity, capacitance, IR drop, ESR, energy, power and efficiencies against the current.',
  fields: [TYPE, TWO, ...CONV, ...CHOICE, ...PER, { k: 'cmode', label: 'Capacitance from', type: 'select', req: true, def: 'slope', options: [['slope', 'I·Δt/ΔV after the IR drop'], ['int', 'the energy integral']], show: f => f.type === 'cap' }, { k: 'emode', label: 'Energy', type: 'select', req: true, def: 'int', options: [['int', '∫U·I dt of the discharge'], ['half', '½·C·ΔV²']], show: f => f.type === 'cap' && f.setup === '2E' }, ...THEORY],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, p, R), S = basisFor(basis, p, R), U = UNITS[S.basis], bat = p.type === 'bat', two = p.setup === '2E', q = x => x * S.f;
    const o = { ...engine(p), battery: bat, two, twoElectrode: two, int: p.cmode === 'int', half: !bat && two && p.emode === 'half', capacitance: p.cmode ?? 'slope', energy: p.emode ?? 'int' }; ofCycles(gcdSeries, pairs, o, R);
    const r = calculate(gcdSeries, pairs, o, p, R);
    if (r.error) refuse(`${r.error} Check "During charge the voltage".`);
    report(r, R); const z = r.rows.map((x, i) => { const u = r.pairs[i].used, g = (k, v) => quantity(k, v, u); return { Q: g('Q', x.Q), Qch: g('Qch', x.Qch), CE: g('CE', x.CE), C: u.some(l => l.change) ? NaN : u.every(l => l.exact.d) ? x.C : u.reduce((a, l) => a + l.C, 0) / u.length, dVir: g('dVir', x.dVir), ESR: g('ESR', x.ESR), dV: g('dV', x.dV), tdis: g('tdis', x.tdis), E: g('E', x.E), P: g('P', x.P), EE: g('EE', x.EE), Vc: g('Vc', x.VavgCh), Vd: g('Vd', x.VavgDis) }; });
    above(R, z.map(x => x.CE)); z.forEach((x, i) => { if (!fin(x.dVir.hi) && !r.pairs[i].used.some(l => l.why)) R.warn(`${r.rows[i].label}: no IR drop can be read: the voltage does not fall where the discharge starts, or the lines do not show it. No ESR is given.`); });
    /* R² of the tool belongs to the last used cycle of the first file (lowest current) */
    if (!bat && r.pairs[0].used.at(-1).line && !r.pairs[0].used.at(-1).change && r.r2 < 0.99) R.warn(`The discharge at the lowest current is not a straight line (R² ${r.r2.toFixed(4)}): a single capacitance does not describe this cell. ${r.pairs[0].d.Iarr ? 'Consider "battery".' : 'The file has no current column, so a change of the current inside the discharge cannot be excluded, and no other type of cell is suggested.'}`);
    if (r.rows.length > 1) {
      /* line through zero of the drops against the current steps: with positive steps its limits are those of the drops */
      const ok = z.map((x, i) => ({ d: x.dVir, w: r.pairs[i].used.reduce((a, l) => a + l.dI, 0) / r.pairs[i].used.length })).filter(x => fin(x.d.hi) && x.w > 0), xx = ok.reduce((a, x) => a + x.w * x.w, 0), line = k => (xx ? ok.reduce((a, x) => a + x.w * x.d[k], 0) / xx : NaN);
      single(R, 'ESR from the IR drop at all currents', { v: ok.length && ok.every(x => x.d.v !== null) ? line('hi') : null, lo: line('lo'), hi: line('hi') }, OHM[basis], 'straight line through zero of the drop against the current step');
    }
    const c = (n, k) => `${n} (${U[k][1]})`;
    R.table('Results at each current', ['Dataset', c('Current', 'I'), 'Cycle', c('Discharge capacity', 'Q'), c('Charge capacity', 'Q'), 'Coulombic efficiency (%)', ...(bat ? [] : [c(two ? 'Cell capacitance' : 'Capacitance', 'C')]), 'IR drop (V)', `ESR (${OHM[basis]})`, 'ΔV after the drop (V)', 'Discharge time (s)', ...(two ? [c('Energy', 'E'), c('Mean power', 'P'), 'Energy efficiency (%)'] : []), 'Mean charge voltage (V)', 'Mean discharge voltage (V)', 'Start of discharge (V)', 'End of discharge (V)'],
      r.rows.map((x, i) => { const y = z[i], n = (k, u) => (y[k].v === null ? null : q(y[k].v) * U[u][0]); return [x.label, q(x.I) * U.I[0], x.cycleUsed, n('Q', 'Q'), n('Qch', 'Q'), y.CE.v, ...(bat ? [] : [q(y.C) * U.C[0]]), y.dVir.v, y.ESR.v, y.dV.v, y.tdis.v, ...(two ? [n('E', 'E'), n('P', 'P'), y.EE.v] : []), y.Vc.v, y.Vd.v, x.Vtop, x.Vend]; }));
    if (r.loose) { const cols = [['Q', c('Discharge capacity', 'Q'), 'Q'], ['Qch', c('Charge capacity', 'Q'), 'Q'], ['CE', 'Coulombic efficiency (%)'], ['dVir', 'IR drop (V)'], ['ESR', `ESR (${OHM[basis]})`], ['dV', 'ΔV after the drop (V)'], ['tdis', 'Discharge time (s)'], ...(two ? [['E', c('Energy', 'E'), 'E'], ['P', c('Mean power', 'P'), 'P'], ['EE', 'Energy efficiency (%)']] : []), ['Vc', 'Mean charge voltage (V)'], ['Vd', 'Mean discharge voltage (V)']];
      limitTable(R, ['Dataset', 'Cycle'], cols.map(k => [k[1]]), r.rows.map(x => [x.label, x.cycleUsed]), z.map(y => cols.map(([k, , u]) => (u ? scaled(y[k], S.f * U[u][0]) : y[k])))); }
    if (bat) cRates(R, r, z, p, basis);
    profiles(R, r, U, S);
    if (r.rows.length > 1) {
      const X = r.rows.map(x => q(x.I) * U.I[0]), k = bat ? 'Q' : 'C';
      R.figure(bat ? 'Capacity against current' : 'Capacitance against current', { x: { label: c('Current', 'I') }, y: { label: c(bat ? 'Discharge capacity' : 'Capacitance', k) }, zero: true, series: bat ? spread('capacity', 0, X, z.map(x => x.Q), v => q(v) * U.Q[0]) : [{ name: 'capacitance', slot: 0, x: X, y: z.map(x => q(x.C) * U.C[0]) }] });
      if (two) R.figure('Ragone plot', { x: { label: c('Energy', 'E'), scale: 'log' }, y: { label: c('Mean power', 'P'), scale: 'log' }, series: (r.loose ? [['lowest energy and power', 'lo'], ['highest energy and power', 'hi']] : [['cell', 'v']]).map(([name, k]) => ({ name, slot: 0, open: k === 'hi', dash: k === 'hi' ? '4 3' : null, x: z.map(x => q(x.E[k]) * U.E[0]), y: z.map(x => q(x.P[k]) * U.P[0]) })) });
    }
    R.method(data.some(d => d.cols.I) ? 'Q = ∫|I| dt of the measured current.' : 'Q = I·Δt with the stated current.', bat ? 'IR drop: voltage step to the first point after the switch (includes fast polarization).' : p.cmode === 'int' ? (two ? 'C = 2·I·∫V dt / (V₁² − V₂²).' : 'C = 2·I·∫(V − V₂) dt / (V₁ − V₂)².') : 'C = I·Δt/ΔV of the discharge after the IR drop.', 'ESR = IR drop / current step at the switch (2·I from charge to discharge, I after a rest, or as measured).', two && 'Mean power = energy / discharge time.', two && !bat && 'The capacitance is that of the whole cell. For a symmetric cell one electrode has twice this capacitance (four times per mass of both electrodes).', 'A cycle counts when its discharge covers at least 80 % of the largest voltage window.');
  },
};

/* ---------- cycling ---------- */
const NONE = { v: null, lo: NaN, hi: NaN };
/* every cycle with its quantities; the retention follows the discharge capacity (battery) or the capacitance */
function perCycle(r, p, main) {
  const y = r.cyc.map((x, k) => { const l = [r.cp.lim[k]], g = (key, v) => quantity(key, v, l); return { Q: g('Q', x.Q), Qch: g('Qch', x.Qch), CE: g('CE', x.CE), VE: g('VE', x.VE), EE: g('EE', x.EE), E: g('E', x.E), P: g('P', x.P), C: l[0].change ? NaN : l[0].exact.d ? x.C : l[0].C }; });
  const one = x => (main === 'Q' ? x.Q : { v: x.C, lo: x.C, hi: x.C }), ok = y.map(one).filter(q => fin(q.lo)), best = p.ref === 'max', ref = best ? { v: ok.every(q => q.v !== null) ? 1 : null, lo: Math.max(...ok.map(q => q.lo)), hi: Math.max(...ok.map(q => q.hi)) } : ok[0] ?? NONE, off = l => l.why || (main === 'C' && l.change), asTool = y.every((x, k) => r.cp.lim[k].exact.d && !off(r.cp.lim[k]));
  /* the reference must be known: the first cycle, or for the best one all of them */
  if (best ? r.cp.lim.some(off) : r.cp.lim[r.cyc.findIndex(x => fin(x.Q))] && off(r.cp.lim[r.cyc.findIndex(x => fin(x.Q))])) { y.forEach(x => { x.ret = NONE; }); return y; }
  y.forEach((x, k) => { const q = one(x), self = !best && q.lo === ref.lo && q.hi === ref.hi && y.findIndex(z => fin(one(z).lo)) === k; x.ret = asTool ? { v: r.cyc[k].ret, lo: r.cyc[k].ret, hi: r.cyc[k].ret } : self ? { v: 100, lo: 100, hi: 100 } : { v: q.v !== null && ref.v !== null ? 100 * q.v / ref.hi : null, lo: 100 * q.lo / ref.hi, hi: Math.min(best ? 100 : Infinity, 100 * q.hi / ref.lo) }; });
  return y;
}
const average = (list, value) => { const a = list.filter(q => q.v !== null ? fin(q.v) : fin(q.lo) && fin(q.hi)); if (!a.length) return { v: null, lo: NaN, hi: NaN, n: 0 }; const m = k => a.reduce((s, q) => s + q[k], 0) / a.length; return { v: a.every(q => q.v !== null) ? m('v') : null, lo: m('lo'), hi: m('hi'), n: a.length, of: a.length < list.length ? `mean of ${a.length} of ${list.length} cycles` : '' }; };
function cyclingTable(R, r, y, { U, q, cell, first }) {
  const amp = discharged(r), c = (n, k) => `${n} (${U[k][1]})`, n = (x, u) => (x.v === null ? null : q(x.v) * U[u][0]);
  R.table('Cycles', ['Cycle', 'Lines', 'End (h)', c('Mean discharge current', 'I'), c('Charge capacity', 'Q'), c('Discharge capacity', 'Q'), ...(first ? [c('Capacitance', 'C')] : []), 'Retention (%)', 'Coulombic efficiency (%)', ...(cell ? ['Voltage efficiency (%)', 'Energy efficiency (%)', c('Discharge energy', 'E')] : []), 'Remark'],
    r.cyc.map((x, k) => { const m = r.cp.all[k], l = r.cp.d.c.line, z = y[k]; return [x.n, `${l[m.ic0]} to ${l[m.i1]}`, x.tEnd / 3600, q(amp[k]) * U.I[0], n(z.Qch, 'Q'), n(z.Q, 'Q'), ...(first ? [q(z.C) * U.C[0]] : []), z.ret.v, z.CE.v, ...(cell ? [z.VE.v, z.EE.v, n(z.E, 'E')] : []), fin(x.Qch) ? '' : 'charge incomplete']; }));
  if (r.loose) { const cols = [['Qch', c('Charge capacity', 'Q'), 'Q'], ['Q', c('Discharge capacity', 'Q'), 'Q'], ['ret', 'Retention (%)'], ['CE', 'Coulombic efficiency (%)'], ...(cell ? [['VE', 'Voltage efficiency (%)'], ['EE', 'Energy efficiency (%)'], ['E', c('Discharge energy', 'E'), 'E']] : [])]; limitTable(R, ['Cycle'], cols.map(k => [k[1]]), r.cyc.map(x => [x.n]), y.map(z => cols.map(([k, , u]) => (u ? scaled(z[k], q(1) * U[u][0]) : z[k])))); }
}
function cyclingFigures(R, r, y, { U, q, cell, main = 'Q', name = 'Discharge capacity' }) {
  const n = r.cyc.map(x => x.n), eff = [['CE', 'coulombic'], ...(cell ? [['VE', 'voltage'], ['EE', 'energy']] : [])];
  R.figure('Capacity and efficiency', { x: { label: 'Cycle' }, y: { label: `${name} (${U[main][1]})` }, zero: true, series: main === 'Q' ? spread(name.toLowerCase(), 0, n, y.map(x => x.Q), v => q(v) * U.Q[0]) : [{ name: name.toLowerCase(), slot: 0, x: n, y: y.map(x => q(x.C) * U.C[0]) }] }, { x: { label: 'Cycle' }, y: { label: 'Efficiency (%)' }, series: eff.flatMap(([k, t], i) => spread(`${t} efficiency`, i + 1, n, y.map(x => x[k]))) });
}
const cycling = {
  id: 'gcd-cycling', version: 7, title: 'Cycling: retention, fade', tool: TOOL, kinds: ['gcd'], max: 1, meta: ['current', 'currentUnit'],
  about: 'Every complete cycle of one long file: capacity or capacitance, retention, efficiencies and fade.',
  fields: [TYPE, TWO, ...CONV, ...PER, { k: 'ref', label: 'Retention relative to', type: 'select', req: true, def: 'first', options: [['first', 'the first complete cycle'], ['max', 'the best cycle']] }, { k: 'fadeFrom', label: 'Fade line from cycle', type: 'num', int: true, min: 1, def: '1', help: 'Leave out formation cycles here.' }],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, { ...p, cycle: 'last' }, R), S = basisFor(basis, p, R), U = UNITS[S.basis], bat = p.type === 'bat', two = p.setup === '2E', q = x => x * S.f;
    const r = calculate(rfbCycling, pairs, { ...engine({ ...p, cycle: 'last' }), battery: bat, two, twoElectrode: two, retentionRef: p.ref, fadeFrom: p.fadeFrom ?? 1 }, p, R);
    if (r.error) refuse(`${r.error} Check "During charge the voltage".`);
    report(r, R); const last = r.cyc.at(-1), y = perCycle(r, p, bat ? 'Q' : 'C'), ce = average(y.map(x => x.CE)); above(R, y.map(x => x.CE));
    R.value('Complete cycles', r.cyc.length); single(R, `Retention at cycle ${last.n}`, y.at(-1).ret, '%', `of the ${bat ? 'capacity' : 'capacitance'}, relative to ${p.ref === 'max' ? 'the best' : 'the first complete'} cycle`); single(R, 'Mean coulombic efficiency', ce, '%', ce.of || `${ce.n} cycles`);
    fades(R, r, y);
    cyclingTable(R, r, y, { U, q, cell: two, first: !bat }); cyclingFigures(R, r, y, { U, q, cell: two, main: bat ? 'Q' : 'C', name: bat ? 'Discharge capacity' : 'Capacitance' }); profiles(R, r, U, S, true);
    R.method('Retention = value of the cycle / reference cycle.', 'Fade: straight line through the discharge capacity, divided by its value at the first cycle of the line.', two && 'Voltage efficiency = mean discharge voltage / mean charge voltage; energy efficiency = discharge energy / charge energy.');
  },
};
/* mean discharge current of each cycle from the recorded current: ageing can only be read at one current */
const discharged = r => r.cyc.map((x, k) => { const q = r.cp.d, l = r.cp.lim[k]; if (!q.Iarr || l.why || !(l.de > l.ds)) return NaN; let Q = 0; for (let i = l.ds + 1; i <= l.de; i++) Q += Math.abs(q.Iarr[i] + q.Iarr[i - 1]) / 2 * (q.t[i] - q.t[i - 1]); return Q / (q.t[l.de] - q.t[l.ds]); });
const mixed = (r, from = 1) => { const a = discharged(r).filter((v, k) => fin(v) && r.cyc[k].n >= from), lo = Math.min(...a), hi = Math.max(...a); return a.length > 1 && hi - lo > 0.02 * hi ? [lo, hi] : null; };
const fades = (R, r, y) => {
  /* formation cycles before the fade line may have another current: then only the retention is concerned */
  const all = mixed(r), two = mixed(r, r.fade?.from), amps = a => a.map(v => `${+(v * 1e3).toPrecision(4)}`).join(' to ');
  if (all) R.warn(`The cycles were not discharged at one current (${amps(all)} m${r.cp.d.basis}, see the table). Retention then follows the current as well as the ageing${two ? ', and no fade is given' : `. The fade line from cycle ${r.fade.from} is at one current`}. Compare cycles at the same current.`);
  if (two) return;
  if (!r.fade) { R.warn('Fewer than 3 cycles after the start of the fade line: no fade is given.'); return; }
  const use = r.cyc.map((c, i) => i).filter(i => r.cyc[i].n >= r.fade.from && fin(r.cyc[i].Q)), ok = use.every(i => y[i].Q.v !== null);
  if (ok) R.value('Capacity fade per cycle', r.fade.perCycle, '%/cycle', { note: `line through cycles ${r.fade.from} to ${r.fade.last}, R² ${r.fade.fn?.r2?.toFixed(3) ?? 'none'}` }).value('Capacity fade per day', r.fade.perDay, '%/day', { note: `extrapolated from ${r.hours.toFixed(2)} h, R² ${r.fade.ft?.r2?.toFixed(3) ?? 'none'}` });
  else for (const [name, unit, x] of [['Capacity fade per cycle', '%/cycle', use.map(i => r.cyc[i].n)], ['Capacity fade per day', '%/day', use.map(i => r.cyc[i].tEnd / 86400)]]) { const l = lineLimits(x, use.map(i => y[i].Q.lo), use.map(i => y[i].Q.hi), x[0]); single(R, name, { v: null, lo: l ? l[0] : NaN, hi: l ? l[1] : NaN }, unit); }
  if (r.fade.n < 10) R.warn(`The fade comes from ${r.fade.n} cycles only.`);
};

/* ---------- self-discharge ---------- */
const selfRun = rfb => ({ data }, p, R) => {
  const tests = data.map(d => { const c = increasing(d, complete(d, ['t', 'y'])), V = c.y; if (c.t.length < 5) refuse(`${d.name}: fewer than 5 usable points.`); return { t: c.t, V, label: d.name, d, c }; });
  const Q = rfb ? theoretical(p, R) : null, r = selfDischargeSet(tests, rfb ? { soc0: p.soc0 ?? 100, Qth: Q ?? undefined, area: p.area ?? undefined, n: p.n ?? undefined } : {});
  r.res.forEach(({ r: x }, i) => { if (x.error) R.warn(`${tests[i].label}: ${x.error}.`); });
  if (!r.ok.length) refuse('No test could be evaluated.');
  R.table('Self-discharge', ['Dataset', 'First voltage (V)', 'Voltage at 5 % of the time (V)', 'Last voltage (V)', 'Duration (h)', 'Voltage loss (mV/h)', 'R² of that line', 'Line from (h)', 'Line to (h)', 'Time of the drop (h)', ...(rfb ? ['Crossover current (mA)', 'Crossover (mA/cm²)', 'Flux (mol/(cm²·s))', 'Capacity loss (%/day)'] : [])],
    r.res.map(({ r: x }, i) => (x.error ? [tests[i].label] : [tests[i].label, x.V0, x.Vref, x.Vend, x.T / 3600, x.rate * 3.6e6, x.r2, x.fit[0] / 3600, x.fit[1] / 3600, x.knee ? x.knee / 3600 : null, ...(rfb ? [x.Ix * 1e3, x.jx * 1e3, p.n ? x.flux : null, x.dayLoss] : [])])));
  r.res.forEach(({ r: x }, i) => { if (!x.error && x.rate > 0) R.warn(`${tests[i].label}: the voltage rises; this is not a self-discharge.`); });
  if (rfb && !p.n && p.area && r.res.some(({ r: x }) => fin(x.Ix))) R.warn('Electrons n not given: the crossover flux in mol is left out. The crossover current does not need n.');
  if (rfb) { if (!Q) R.warn('No theoretical capacity: the crossover current is not given.'); for (const [i, { r: x }] of r.res.entries()) if (!x.error && !x.knee) R.warn(`${tests[i].label}: the voltage did not collapse during the test, so no crossover current is given.`); }
  R.figure('Voltage at open circuit', { x: { label: 'Time (h)' }, y: { label: 'Voltage (V)' }, series: tests.flatMap((q, i) => { const x = r.res[i].r, t0 = q.t[0], a = x.error ? null : x.fit; const V0 = a && fin(x.rate) ? (() => { const s = q.t.map((t, k) => k).filter(k => q.t[k] - t0 >= a[0] && q.t[k] - t0 <= a[1]); return s.reduce((m, k) => m + q.V[k] - x.rate * (q.t[k] - t0), 0) / s.length; })() : null;
    return [{ name: q.label, slot: q.d.slot, ds: q.d.id, markers: false, x: q.t.map(t => (t - t0) / 3600), y: q.V, row: q.c.line }, V0 !== null && { name: `${q.label}: line`, slot: q.d.slot, kind: 'fit', markers: false, line: true, dash: '4 3', x: a.map(t => t / 3600), y: a.map(t => V0 + x.rate * t) }]; }) });
  R.method('Voltage loss: straight line from 5 % to 80 % of the time before the drop, or from 5 % to the end when there is none.', rfb && 'Crossover current = charge stored at the start / time of the drop.');
};
const self = { id: 'gcd-self', title: 'Self-discharge', tool: TOOL, kinds: ['timeE'], about: 'Voltage at open circuit against time: loss rate and time of the voltage drop.', fields: [], run: selfRun(false) };

export const GCDW = [rate, cycling, self].map(w => ({ library: GCD_COMMIT, ...w }));

/* ---------- redox flow battery ---------- */
const CHEM = [{ k: 'n', label: 'Electrons n', type: 'num', pos: true }, { k: 'conc', label: 'Active species', unit: 'mol/L', type: 'num', pos: true }, { k: 'volCls', label: 'Volume, limiting side', unit: 'mL', type: 'num', pos: true }], QTH = { k: 'Qth', label: 'or theoretical capacity', unit: 'mAh', type: 'num', pos: true, help: 'Instead of n, concentration and volume.' };
function theoretical(p, R) { const chem = rfbTheoretical(p.n, p.conc, p.volCls), given = p.Qth ? p.Qth * 3.6 : null, some = [p.n, p.conc, p.volCls].filter(v => v !== null && v !== undefined).length;
  if (chem && given && Math.abs(given / chem - 1) > 0.01) refuse(`The theoretical capacity ${p.Qth} mAh and n·F·c·V = ${+(chem / 3.6).toPrecision(5)} mAh disagree. Give one of them.`);
  const Q = given ?? chem; if (Q) R.value('Theoretical capacity', Q / 3.6, 'mAh', { note: given ? 'given by you' : 'n·F·c·V of the limiting side' }); else if (some && some < 3) R.warn('Theoretical capacity needs n, concentration and volume together.'); return Q; }
const total = (basis, area) => { if (basis === 'A') return 1; if (basis === 'A/cm²') { if (!(area > 0)) refuse('The current is per cm²: enter the membrane area to get the total current.'); return area; } return refuse('A flow cell needs a current or a current density per area, not per mass.'); };
const flowCycling = {
  id: 'rfb-cycling', version: 6, title: 'Cycling: CE, VE, EE, utilization', tool: TOOL, kinds: ['gcd'], max: 1, meta: ['current', 'currentUnit'],
  about: 'Every complete cycle of a flow cell: efficiencies, capacity per volume, utilization of the electrolyte, energy and power density, and fade.',
  fields: [...CONV, { k: 'area', label: 'Membrane area', unit: 'cm²', type: 'num', pos: true, req: true }, ...CHEM, QTH, { k: 'volOther', label: 'Volume, other side', unit: 'mL', type: 'num', pos: true, help: 'For the energy per volume of both sides.' }, { k: 'flow', label: 'Flow rate', unit: 'mL/min', type: 'num', pos: true }, { k: 'ref', label: 'Retention relative to', type: 'select', req: true, def: 'first', options: [['first', 'the first complete cycle'], ['max', 'the best cycle']] }, { k: 'fadeFrom', label: 'Fade line from cycle', type: 'num', int: true, min: 1, def: '1' }],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, { ...p, cycle: 'last' }, R), f = total(basis, p.area), Q = theoretical(p, R);
    for (const q of pairs) { q.I *= f; q.basis = 'A'; if (q.Iarr) q.Iarr = q.Iarr.map(x => x * f); }
    const r = calculate(rfbCycling, pairs, { ...engine({ ...p, cycle: 'last' }), battery: true, two: true, area: p.area, n: p.n ?? undefined, conc: p.conc ?? undefined, volCls: p.volCls ?? undefined, volOther: p.volOther ?? undefined, flow: p.flow ?? undefined, Qth: Q ?? undefined, retentionRef: p.ref, fadeFrom: p.fadeFrom ?? 1 }, p, R);
    if (r.error) refuse(`${r.error} Check "During charge the voltage".`);
    report(r, R); const y = perCycle(r, p, 'Q'), mean = k => average(y.map(x => x[k])), last = r.cyc.at(-1), x0 = r.cyc[0];
    /* quantities that are the capacity, energy or power times a stated constant */
    const Vt = p.volCls ? p.volCls + (p.volOther || p.volCls) : null; y.forEach(z => { const none = { v: null, lo: null, hi: null }; z.util = Q ? scaled(z.Q, 100 / Q) : none; z.Qvol = p.volCls ? scaled(z.Q, 1 / 3.6 / p.volCls) : none; z.Evol = Vt ? scaled(z.E, 1 / 3.6 / Vt) : none; z.Pd = scaled(z.P, 1e3 / p.area); }); const y0 = y[0];
    R.value('Complete cycles', r.cyc.length, '', { note: `${r.hours.toFixed(2)} h` }).value('Current density', x0.j, 'mA/cm²', { note: pairs[0].Iarr ? 'of the discharge' : '' }); for (const [n, k] of [['coulombic', 'CE'], ['voltage', 'VE'], ['energy', 'EE']]) { const q = mean(k); single(R, `Mean ${n} efficiency`, q, '%', q.of); } if (Q) single(R, 'Utilization, first cycle', y0.util, '%'); else R.value('Utilization, first cycle', null, '%', { note: 'needs the theoretical capacity' }); single(R, `Retention at cycle ${last.n}`, y.at(-1).ret, '%');
    if (fin(x0.Qvol)) single(R, 'Capacity per volume, first cycle', y0.Qvol, 'Ah/L', 'limiting side'); if (fin(x0.Evol)) single(R, 'Energy per volume, first cycle', y0.Evol, 'Wh/L', p.volOther ? 'both sides' : 'both sides, assumed equal volumes'); if (fin(x0.lambda)) R.value('Stoichiometric flow factor', x0.lambda, '', { note: 'at full reactant concentration' });
    if (fin(x0.Pd)) single(R, 'Mean discharge power density, first cycle', y0.Pd, 'mW/cm²');
    if (y.some(x => x.util.lo > 100)) R.warn('Utilization above 100 %: check concentration, volume, n and the current.');
    above(R, y.map(x => x.CE));
    fades(R, r, y);
    const amp = discharged(r), U = UNITS.A, q = x => x; R.table('Cycles', ['Cycle', 'Lines', 'End (h)', 'Mean discharge current (mA)', 'Charge capacity (mAh)', 'Discharge capacity (mAh)', 'Capacity per volume (Ah/L)', 'Utilization (%)', 'Retention (%)', 'Coulombic efficiency (%)', 'Voltage efficiency (%)', 'Energy efficiency (%)', 'Discharge energy (mWh)', 'Energy per volume (Wh/L)', 'Power density (mW/cm²)', 'Remark'],
      r.cyc.map((x, k) => { const m = r.cp.all[k], l = r.cp.d.c.line, z = y[k], n = (q, f = 1) => (q.v === null ? null : q.v * f); return [x.n, `${l[m.ic0]} to ${l[m.i1]}`, x.tEnd / 3600, amp[k] * 1e3, n(z.Qch, 1 / 3.6), n(z.Q, 1 / 3.6), n(z.Qvol), n(z.util), z.ret.v, z.CE.v, z.VE.v, z.EE.v, n(z.E, 1 / 3.6), n(z.Evol), n(z.Pd), fin(x.Qch) ? '' : 'charge incomplete']; }));
    if (r.loose) { const cols = [['Qch', 'Charge capacity (mAh)', 1 / 3.6], ['Q', 'Discharge capacity (mAh)', 1 / 3.6], ...(p.volCls ? [['Qvol', 'Capacity per volume (Ah/L)', 1]] : []), ...(Q ? [['util', 'Utilization (%)', 1]] : []), ['ret', 'Retention (%)', 1], ['CE', 'Coulombic efficiency (%)', 1], ['VE', 'Voltage efficiency (%)', 1], ['EE', 'Energy efficiency (%)', 1], ['E', 'Discharge energy (mWh)', 1 / 3.6], ...(Vt ? [['Evol', 'Energy per volume (Wh/L)', 1]] : []), ['Pd', 'Power density (mW/cm²)', 1]]; limitTable(R, ['Cycle'], cols.map(k => [k[1]]), r.cyc.map(x => [x.n]), y.map(z => cols.map(([k, , f]) => scaled(z[k], f)))); }
    cyclingFigures(R, r, y, { U, q, cell: true }); profiles(R, r, U, { f: 1 }, true);
    R.method('CE = Q_dis/Q_ch, VE = mean discharge voltage / mean charge voltage, EE = E_dis/E_ch.', 'Utilization = Q_dis/(n·F·c·V).', 'Fade: straight line through the discharge capacity against cycle number or time.');
  },
};
const flowPol = {
  id: 'rfb-pol', title: 'Polarization: ASR, peak power', tool: TOOL, kinds: ['iv'], meta: ['area', 'soc', 'hfr'],
  about: 'Polarization curves of a cell: area-specific resistance of the linear part, power density, losses at the peak, voltage efficiency.',
  fields: [{ k: 'lo', label: 'Linear part from', unit: 'mA/cm²', type: 'num', min: 0, ph: '20 % of max' }, { k: 'hi', label: 'Linear part to', unit: 'mA/cm²', type: 'num', pos: true, ph: '60 % of max' }],
  run({ data }, p, R) {
    const lo = p.lo === null ? undefined : p.lo / 1e3, hi = p.hi === null ? undefined : p.hi / 1e3; if (lo !== undefined && hi !== undefined && !(hi > lo)) refuse('The linear part is empty.');
    const all = data.map(d => { const S = perSample(d.basis.I, 'area', d.m.area, `electrode area of ${d.name}`), c = complete(d, ['E', 'I']); if (S.basis !== 'A/cm²') refuse(`${d.name}: a current per area is needed.`);
      const x = polarizationSet([{ j: c.I.map(i => i * S.f), V: c.E, soc: d.m.soc ?? undefined, label: d.name }], { hfr: d.m.hfr ?? undefined, lo, hi }).res[0].r; if (x.error) R.warn(`${d.name}: ${x.error}.`); return { d, x, c, f: S.f }; });
    const ok = all.filter(a => !a.x.error); if (!ok.length) refuse('No curve could be evaluated.');
    for (const { d, x } of ok) { if (x.peakAtEnd) R.warn(`${d.name}: the power still rises at the largest current; the true peak is higher.`); if (x.ocvSrc !== 'measured at zero current') R.warn(`${d.name}: no point at zero current; the open-circuit voltage is extrapolated.`); if (x.lin.r2 < 0.99) R.warn(`${d.name}: the fitted part is not a straight line (R² ${x.lin.r2.toFixed(3)}).`); if (x.hfr && x.hfr > x.lin.ASR) R.warn(`${d.name}: the high-frequency resistance is larger than the ASR of the line. Check its unit (Ω·cm²).`); if (x.s < 0) R.warn(`${d.name}: read with negative discharge current (the voltage falls that way).`); }
    R.table('Polarization', ['Dataset', 'SOC (%)', 'OCV (V)', 'ASR, discharge (Ω·cm²)', 'R²', 'Line from (mA/cm²)', 'Line to (mA/cm²)', 'Points', 'ASR, charge (Ω·cm²)', 'Peak power (mW/cm²)', 'at (mA/cm²)', 'at (V)', 'Mass transport from (mA/cm²)'], ok.map(({ d, x }) => [d.name, d.m.soc, x.OCV, x.lin.ASR, x.lin.r2, x.lin.lo * 1e3, x.lin.hi * 1e3, x.lin.n, x.chg?.ASR, x.Pmax * 1e3, x.jPk * 1e3, x.VPk, x.jMT === null ? null : x.jMT * 1e3]));
    R.table('Losses at the power peak', ['Dataset', 'Total (V)', 'Ohmic from the high-frequency resistance (V)', 'Rest of the line (V)', 'Activation (V)', 'Mass transport (V)'], ok.map(({ d, x }) => [d.name, x.eta.tot, x.eta.ohm, x.eta.lin, x.eta.act, x.eta.mt]), 'Without a high-frequency resistance the whole slope of the line stands under "rest of the line".');
    const J = v => v.map(q => q.j * 1e3);
    R.figure('Polarization and power', { x: { label: 'Current density (mA/cm²)' }, y: { label: 'Voltage (V)' }, series: ok.flatMap(({ d, x }) => [{ name: `${d.name}, discharge`, slot: d.slot, line: false, x: J(x.dis), y: x.dis.map(q => q.V) }, x.ch.length && { name: `${d.name}, charge`, slot: d.slot, open: true, line: false, x: J(x.ch), y: x.ch.map(q => q.V) }, { name: `${d.name}: line`, slot: d.slot, kind: 'fit', markers: false, line: true, x: [0, x.lin.hi * 1e3], y: [x.lin.V0, x.lin.V0 - x.lin.ASR * x.lin.hi] }]) }, { x: { label: 'Current density (mA/cm²)' }, y: { label: 'Power density (mW/cm²)' }, zero: true, series: ok.map(({ d, x }) => ({ name: `${d.name}, power`, slot: d.slot, x: J(x.dis), y: x.P.map(q => q * 1e3) })) });
    if (ok.some(a => a.x.irFree)) R.figure('Voltage without the ohmic loss', { x: { label: 'Current density (mA/cm²)' }, y: { label: 'V + j·HFR (V)' }, series: ok.filter(a => a.x.irFree).map(({ d, x }) => ({ name: d.name, slot: d.slot, kind: 'fit', markers: true, x: J(x.irFree), y: x.irFree.map(q => q.V) })) });
    if (ok.some(a => a.x.VE.length)) R.figure('Voltage efficiency', { x: { label: 'Current density (mA/cm²)' }, y: { label: 'V_dis/V_ch (%)' }, series: ok.filter(a => a.x.VE.length).map(({ d, x }) => ({ name: d.name, slot: d.slot, x: J(x.VE), y: x.VE.map(q => q.VE) })) });
    const soc = ok.filter(a => a.d.m.soc !== null); if (soc.length > 1) { soc.sort((a, b) => a.d.m.soc - b.d.m.soc); R.figure('ASR against state of charge', { x: { label: 'State of charge (%)' }, y: { label: 'ASR (Ω·cm²)' }, zero: true, series: [{ name: 'discharge', slot: 0, x: soc.map(a => a.d.m.soc), y: soc.map(a => a.x.lin.ASR) }] }); }
    R.method('ASR: slope of V against j in the linear part. P = j·V.', 'Discharge is the direction in which the voltage falls.', 'Mass transport: first point above the line range clearly below the line.');
  },
};
const NERNST = [{ k: 'lo', label: 'Fit from SOC', unit: '%', type: 'num', min: 0, max: 100, req: true, def: '10' }, { k: 'hi', label: 'Fit to SOC', unit: '%', type: 'num', min: 0, max: 100, req: true, def: '90' }, { k: 'T', label: 'Temperature', unit: '°C', type: 'num', min: -273, req: true, def: '25' }, { k: 'offset', label: 'Also fit an offset of the SOC axis', type: 'bool', help: 'For a pseudo-OCV whose zero of SOC is not known. It is a third fitted number.' }];
function nernst(R, soc, V, p, name, cases = []) {
  if (!(p.hi > p.lo)) refuse('The SOC range of the fit is empty.');
  const T = p.T + 273.15, f = ocvFit(soc, V, { lo: p.lo / 100, hi: p.hi / 100, offset: p.offset, T }); if (f.error) refuse(`${name}: ${f.error}.`);
  /* with cases, the same fit for every limiting switch time: lowest and highest of each number */
  const all = cases.map(z => ocvFit(z.soc, z.V, { lo: p.lo / 100, hi: p.hi / 100, offset: p.offset, T })), bad = all.find(z => z.error); if (bad) refuse(`${name}: ${bad.error}.`);
  const give = (label, of, unit, note) => (cases.length ? single(R, label, { v: null, lo: Math.min(...all.map(of)), hi: Math.max(...all.map(of)) }, unit) : R.value(label, of(f), unit, { note }));
  give('E⁰ (voltage at 50 % SOC)', z => z.E0, 'V', ''); give('Slope m', z => z.m * 1e3, 'mV', `ideal for one electron and both sides: ${(f.ideal * 1e3).toFixed(1)} mV`); give('Apparent n, both sides', z => z.nFull, '', '2RT/(mF): both electrolytes at the same SOC'); give('Apparent n, one side', z => z.nHalf, '', 'RT/(mF): one electrode against a reference'); R.value('Residual (rms)', f.rms * 1e3, 'mV', { note: `R² ${f.r2.toFixed(5)}, ${f.n} points${cases.length ? '; curve of the recorded lines' : ''}` });
  if (p.offset) { give('Offset of the SOC axis', z => z.s0 * 100, '%', 'fitted'); R.warn('The SOC offset was fitted: E⁰, slope and offset are three numbers from one curve and depend on each other.'); }
  const grid = Array.from({ length: 101 }, (_, i) => Math.max(p.lo / 100, 0.001) + (Math.min(p.hi / 100, 0.999) - Math.max(p.lo / 100, 0.001)) * i / 100), calc = s => f.E0 + f.m * Math.log(s / (1 - s));
  const s = soc.map(x => x + f.s0), inside = s.map((x, i) => i).filter(i => s[i] > p.lo / 100 && s[i] < p.hi / 100);
  return { fit: { name: 'Nernst fit', slot: 1, kind: 'fit', markers: false, line: true, x: grid.map(x => (x - f.s0) * 100), y: grid.map(calc) }, res: { name: 'measured − fit', slot: 0, line: false, x: inside.map(i => soc[i] * 100), y: inside.map(i => (V[i] - calc(s[i])) * 1e3) } };
}
const NM = ['E = E⁰ + m·ln(SOC/(1 − SOC)).', 'Activity coefficients and the proton concentration are assumed constant.'];
const flowOcv = {
  id: 'rfb-ocv', title: 'OCV and Nernst fit', tool: TOOL, kinds: ['ocv'], max: 1, about: 'Open-circuit voltage against state of charge, fitted with the Nernst equation.', fields: NERNST,
  run({ data }, p, R) { const d = data[0], c = complete(d, ['soc', 'V']); if (c.soc.some(s => s < 0 || s > 1)) refuse('The state of charge must lie between 0 and 100 %. Check its unit.'); const q = nernst(R, c.soc, c.V, p, d.name); R.figure('Open-circuit voltage', { x: { label: 'State of charge (%)' }, y: { label: 'OCV (V)' }, series: [{ name: d.name, slot: d.slot, ds: d.id, line: false, x: c.soc.map(s => s * 100), y: c.V, row: c.line }, q.fit] }, { x: { label: 'State of charge (%)' }, y: { label: 'Residual (mV)' }, zero: true, series: [q.res] }); R.method(...NM); },
};
const flowPseudo = {
  id: 'rfb-pseudo', version: 6, title: 'Pseudo-OCV from slow cycling', tool: TOOL, kinds: ['gcd'], meta: ['current', 'currentUnit'], about: 'Mean of charge and discharge voltage at the same state of charge, from the last cycle at the lowest current, with a Nernst fit.',
  fields: [...CONV, { k: 'area', label: 'Membrane area', unit: 'cm²', type: 'num', pos: true, help: 'Only needed when the file gives mA/cm² and the capacity is known.' }, ...CHEM, QTH, ...NERNST],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, { ...p, cycle: 'last' }, R), Q = theoretical(p, R); if (Q && basis !== 'A') { const f = total(basis, p.area); for (const q of pairs) { q.I *= f; q.basis = 'A'; if (q.Iarr) q.Iarr = q.Iarr.map(x => x * f); } }
    const o1 = { ...engine({ ...p, cycle: 'last' }), battery: true, two: true, Qth: Q ?? undefined }; ofCycles(rfbCycling, pairs, o1, R);
    const r = calculate(rfbCycling, pairs, o1, p, R, false); if (r.error) refuse(r.error); report(r, R);
    const c0 = r.pairs[0], l = c0.lim[c0.pk.idx.at(-1)], open = !l.exact.cd; if (l.why) refuse(`${c0.d.label}: ${WHY[l.why]}.`); if (open && !(l.ce > l.cs)) refuse('The charge of the cycle used has fewer than two lines with charging current.');
    if (open && l.S.cs.begin && !l.known(l.S.cs)) refuse('The charge of the cycle used begins before the first line of the file, so its state of charge is not known.');
    /* unknown switch times: the curve of the recorded lines alone is shown; the numbers are limits over all possible switch times */
    const cases = open ? corners(c0.d, l).map(z => pseudoOCV(z, Q)) : [], o = open ? pseudoOCV({ pairs: [{ ...c0, all: [{ tch: 1, ic0: l.cs, ic1: l.ce, i0: l.ds, i1: l.de }], pk: { idx: [0] } }] }, Q) : pseudoOCV(r, Q); if (o.error || cases.some(z => z.error)) refuse(o.error || cases.find(z => z.error).error); if (!Q) R.warn('No theoretical capacity: the SOC axis runs from 0 to 100 % of the cycled charge, which is not the true state of charge.'); else if (o.offset && !p.offset) R.warn('The cycle does not cover the whole theoretical capacity. The SOC axis starts at 0 % where the charge starts, which is assumed, not measured; tick the offset to fit it.');
    R.value('Dataset used', r.pairs[0].d.label, '', { note: 'lowest current' }); if (open && Q) single(R, 'Charged part of the theoretical capacity', { v: null, lo: 100 * Math.min(...cases.map(z => z.scale)), hi: 100 * Math.max(...cases.map(z => z.scale)) }, '%'); else R.value('Charged part of the theoretical capacity', Q ? o.scale * 100 : null, '%');
    const q = nernst(R, o.soc, o.V, p, 'Pseudo-OCV', open ? [o, ...cases] : []), x = o.soc.map(s => s * 100); R.table('Pseudo-OCV', ['State of charge (%)', 'Pseudo-OCV (V)', 'Charge (V)', 'Discharge (V)'], x.map((s, i) => [s, o.V[i], o.vch[i], o.vdis[i]]));
    R.figure('Pseudo-OCV', { x: { label: 'State of charge (%)' }, y: { label: 'Voltage (V)' }, series: [{ name: 'charge', slot: 2, markers: false, x, y: o.vch }, { name: 'discharge', slot: 3, markers: false, x, y: o.vdis }, { name: open ? 'mean, recorded lines only' : 'mean', slot: 0, markers: false, x, y: o.V }, q.fit] }, { x: { label: 'State of charge (%)' }, y: { label: 'Residual (mV)' }, zero: true, series: [q.res] });
    R.method('Pseudo-OCV = (V_charge + V_discharge)/2 at equal charge; overpotentials of charge and discharge are assumed equal.', ...NM);
  },
};
const flowSelf = { id: 'rfb-self', version: 2, title: 'Self-discharge and crossover', tool: TOOL, kinds: ['timeE'], about: 'Charged cell at open circuit: time until the voltage collapses, and the crossover current that explains it.', fields: [{ k: 'soc0', label: 'SOC at the start', unit: '%', type: 'num', pos: true, max: 100, req: true, def: '100' }, ...CHEM, QTH, { k: 'area', label: 'Membrane area', unit: 'cm²', type: 'num', pos: true }], run: selfRun(true) };
export const RFBW = [flowCycling, flowPol, flowOcv, flowPseudo, flowSelf].map(w => ({ library: GCD_COMMIT, ...w }));

/* ---------- synthetic data ---------- */
const lines = (head, ...cols) => `${head}\n${cols[0].map((_, i) => cols.map(c => +c[i].toPrecision(8)).join(',')).join('\n')}\n`;
/* capacitor: C (F), R (Ω), I (A), window 0–1 V, with the capacitance of each cycle */
export function capCycles({ C = 1, R = 0.5, I = 0.01, n = 3, fade = 0, dt = 1, extra = 0 }) {
  const t = [0], V = [0], A = [0]; let q = 0, T = 0;
  for (let c = 0; c < n; c++) { const Cc = C * (1 - fade * c); for (const s of [1, -1]) { t.push(T); V.push(q + s * I * R); A.push(s * I); for (let go = true; go;) { T += dt; let u = q + s * I * dt / Cc; if (s > 0 && u >= 1 - 1e-9) { u = 1; go = false; } if (s < 0 && u <= 1e-9) { u = 0; go = false; } q = u; t.push(T); V.push(u + s * I * R); A.push(s * I); } } }
  for (let k = 0; k < extra; k++) { T += dt; q += I * dt / C; t.push(T); V.push(q + I * R); A.push(I); }
  return { t, V, I: A };
}
export function demoGcd() {
  const f = [10, 20, 50].map(i => { const s = capCycles({ I: i / 1e3, dt: 2 / i, n: 3 }); return { name: `demo_capacitor_${i}mA.csv`, text: lines('time (s),V (V),I (mA)', s.t, s.V, s.I.map(x => x * 1e3)), kind: 'gcd' }; }), s = capCycles({ I: 0.05, dt: 0.1, n: 30, fade: 0.005 });
  const h = Array.from({ length: 145 }, (_, i) => i / 6);
  return [...f, { name: 'demo_capacitor_self_discharge.csv', text: lines('time (h),V (V)', h, h.map(x => 0.95 * Math.exp(-x / 60))), kind: 'timeE' }, { name: 'demo_cycling.csv', text: lines('time (s),V (V),I (mA)', s.t, s.V, s.I.map(x => x * 1e3)), kind: 'gcd' }];
}
export function demoRfb() {
  const r = RFB.cyclingRun({ jmA: 100, ncyc: 8, kDay: 0.05, Ix: 0.002 }), t = [], V = [], A = []; let s = 1;
  /* the example records both sides of each switch of the current */
  r.t.forEach((x, i) => { if (i && s * (r.V[i] - r.V[i - 1]) < -0.1) { s = -s; t.push(r.t[i - 1]); V.push(2 * r.V[i] - r.V[i + 1]); A.push(s * 0.5); } t.push(x); V.push(r.V[i]); A.push(s * 0.5); });
  const out = [{ name: 'demo_flowcell_cycling.csv', text: lines('time (s),V (V),I (A)', t, V, A), kind: 'gcd' }];
  for (const soc of [25, 50, 75]) { const c = RFB.polCurve({ soc: soc / 100, charge: true }).pts; out.push({ name: `demo_polarization_SOC${soc}.csv`, text: lines('j (mA/cm2),V (V)', c.map(q => q[0]), c.map(q => q[1])), kind: 'iv', meta: { soc: String(soc), hfr: '0.5' } }); }
  const S = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95], k = 2 * 8.314462618 * 298.15 / 96485.33212; out.push({ name: 'demo_OCV_SOC.csv', text: lines('SOC (%),V (V)', S, S.map(x => 1.2 + k * Math.log(x / (100 - x)))), kind: 'ocv' });
  const d = RFB.sdCurve({}); out.push({ name: 'demo_selfdischarge.csv', text: lines('time (h),V (V)', d.map(q => q[0]), d.map(q => q[1])), kind: 'timeE' });
  return out;
}
