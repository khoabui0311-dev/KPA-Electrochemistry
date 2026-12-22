// Charge–discharge, cycling and redox flow battery. All science: KPA-GCD-01.
import { gcdSeries, rfbCycling, rfbTheoretical, polarizationSet, pseudoOCV, ocvFit, selfDischargeSet, RFB } from '../../lib/kpa_gcd.mjs';
import { complete, increasing, basisOf, perSample, refuse } from './workflow.mjs';

const TOOL = 'KPA-GCD-01', fin = Number.isFinite;
const STATED = { mA: [1e-3, 'A'], A: [1, 'A'], uA: [1e-6, 'A'], 'A/g': [1, 'A/g'], 'mA/g': [1e-3, 'A/g'], 'mA/cm2': [1e-3, 'A/cm²'] };
/* units of the results: factor from C, F, J, W (per cm² or per g) */
const UNITS = { A: { Q: [1 / 3.6, 'mAh'], C: [1, 'F'], E: [1 / 3.6, 'mWh'], P: [1e3, 'mW'], I: [1e3, 'mA'] }, 'A/cm²': { Q: [1 / 3.6, 'mAh/cm²'], C: [1e3, 'mF/cm²'], E: [1 / 3.6, 'mWh/cm²'], P: [1e3, 'mW/cm²'], I: [1e3, 'mA/cm²'] }, 'A/g': { Q: [1 / 3.6, 'mAh/g'], C: [1, 'F/g'], E: [1 / 3.6, 'Wh/kg'], P: [1e3, 'W/kg'], I: [1, 'A/g'] } };
const OHM = { A: 'Ω', 'A/cm²': 'Ω·cm²', 'A/g': 'Ω·g' };

const CONV = [{ k: 'dir', label: 'During charge the voltage', type: 'select', req: true, def: 'up', options: [['up', 'rises'], ['down', 'falls']] }, { k: 'sign', label: 'Charging current in the file is', type: 'select', req: true, def: 'pos', options: [['pos', 'positive'], ['neg', 'negative']], help: 'Only used when the file has a current column.' },
  { k: 'rest', label: 'There are rests between the steps', type: 'bool', def: true }];
const CHOICE = [{ k: 'cycle', label: 'Cycle', type: 'select', req: true, def: 'last', options: [['last', 'last complete cycle'], ['avg', 'average of all cycles'], ['n', 'cycle number…']] }, { k: 'cycleN', label: 'Cycle number', type: 'num', int: true, min: 1, req: true, show: f => f.cycle === 'n' }];
const PER = [{ k: 'per', label: 'Give results per', type: 'select', req: true, def: '', options: [['none', 'as the current in the file'], ['mass', 'mass'], ['area', 'area']] }, { k: 'mass', label: 'Active mass', unit: 'mg', type: 'num', pos: true, show: f => f.per === 'mass' }, { k: 'area', label: 'Electrode area', unit: 'cm²', type: 'num', pos: true, show: f => f.per === 'area' }];
const amount = p => [p.per === 'mass' ? (p.mass === null ? null : p.mass / 1000) : p.per === 'area' ? p.area : null, p.per === 'mass' ? 'active mass' : 'electrode area'];
const cyc = p => (p.cycle === 'n' ? p.cycleN : p.cycle);

/* the ticked files with their current: from the column, or the applied current stated by the user */
function pairsOf(data, p, R) {
  const bases = new Set(), pairs = data.map(d => {
    const own = !!d.cols.I, c = increasing(d, complete(d, own ? ['t', 'V', 'I'] : ['t', 'V']), false), stated = d.m.current;
    if (c.t.length < 5) refuse(`${d.name}: fewer than 5 usable points.`);
    let I, basis;
    if (own) {
      basis = d.basis.I; agree(d, c, p); const a = c.I.map(Math.abs), m = a.reduce((x, y) => Math.max(x, y), 0); if (!(m > 0)) refuse(`${d.name}: the current column is zero everywhere.`);
      const on = a.filter(x => x > 0.05 * m).sort((x, y) => x - y); I = on[on.length >> 1];
      if (stated) R.warn(`${d.name}: the current column of the file is used, not the current you stated.`);
    } else { if (!stated) refuse(`${d.name}: the file has no current. State the applied current (Data, "About this measurement").`); const u = STATED[d.m.currentUnit]; if (!u) refuse(`${d.name}: choose the unit of the applied current.`); I = stated * u[0]; basis = u[1]; }
    bases.add(basis);
    return { t: c.t, V: c.V, I, ...(own ? { Iarr: c.I, sd: p.sign === 'neg' ? 1 : -1 } : {}), label: d.name, cycle: cyc(p), d, c };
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
/* Where the current reverses between two samples, the trapezoid of the tool counts +I and −I as no charge at all, and next to
   a rest it counts half. The tool is exact when both sides of the switch are sampled, so the missing one is added for the calculation: the new current at the
   time of the last sample of the old step. The interval then belongs to the step that starts in it, as with a stated current.
   Its voltage continues the new step backwards (battery: the first voltage of the step), so the IR drop stays as it was.
   The measured data are not changed, and the added points are never drawn. */
const same = (a, b, scale) => (!fin(a) && !fin(b)) || Math.abs(a - b) <= 1e-9 * scale;
/* The tool sets an IR drop to 0 when it is smaller than half the voltage step between two samples. Its own formula, the first step
   less the median slope of the discharge times the interval, holds below that limit too. The drop counts as resolved when it
   exceeds the largest deviation of any later step from that slope, so a curved or noisy discharge gives none. -> null (nothing missed) or {drop, ok} */
function missedDrop(q, m) {
  const { t, V } = q, a = m.i0, n = m.i1 - a, dt = t[a + 1] - t[a]; if (m.dVir !== 0 || !(dt > 0)) return null;
  if (n <= 3) return { drop: 0, ok: false };
  const s = m.Vend < m.Vtop ? -1 : 1, step = []; for (let k = a + 1; k <= m.i1; k++) if (t[k] > t[k - 1]) step.push([s * (V[k] - V[k - 1]), t[k] - t[k - 1]]);
  const i = Math.floor(step.length * 0.25), mid = step.slice(i, Math.max(i + 1, Math.floor(step.length * 0.75))), sl = mid.map(([v, d]) => Math.abs(v / d)).sort((x, y) => x - y), med = sl[sl.length >> 1];
  const drop = s * (V[a + 1] - V[a]) - med * dt, round = 1e-9 * Math.max(Math.abs(m.Vtop), Math.abs(m.Vend)); return { drop, ok: drop > Math.max(round, ...step.slice(1).map(([v, d]) => Math.abs(v - med * d))), v: V[a] + s * drop };
}
function withSwitch(q, first, bat, extend = true) {
  const { t, V, Iarr: A } = q, max = (A || []).reduce((m, x) => Math.max(m, Math.abs(x)), 0), way = i => (Math.abs(A[i]) > 0.02 * max ? Math.sign(A[i]) : 0), at = [];   // charge, discharge or rest; 2 % as in the tool
  const small = new Map(bat || !first ? [] : first.all.map(m => [m.i0 + 1, missedDrop(q, m)]).filter(x => x[1]).map(([k, x]) => [k, extend ? x : { ...x, ok: false }]));
  for (let k = 1; k < t.length; k++) if (small.get(k)?.ok || A && way(k) !== way(k - 1) && t[k] > t[k - 1]) at.push(k);
  if (!at.length) return small.size ? { ...q, small } : null;
  const top = new Map((first?.all || []).map(m => [m.i0 + 1, m])), out = { t: [], V: [], I: [], line: [], added: new Set() }, sw = new Set(at);
  for (let k = 0; k < t.length; k++) {
    if (sw.has(k)) {
      const m = top.get(k), dt = t[k] - t[k - 1], lo = Math.min(V[k], V[k - 1]), hi = Math.max(V[k], V[k - 1]); let v = V[k];
      if (small.get(k)?.ok) v = small.get(k).v;
      else if (!bat && m && m.tIR <= dt) v = m.Vafter;
      else if (!bat && m) v = V[k] + 0.999 * (V[k - 1] - V[k]);
      else if (!bat && k + 1 < t.length && t[k + 1] > t[k]) v = V[k] - (V[k + 1] - V[k]) / (t[k + 1] - t[k]) * dt;
      out.added.add(out.t.length); out.t.push(t[k - 1]); out.V.push(Math.min(hi, Math.max(lo, v))); out.I.push(A?.[k]); out.line.push(q.c.line[k]);
    }
    out.t.push(t[k]); out.V.push(V[k]); out.I.push(A?.[k]); out.line.push(q.c.line[k]);
  }
  return { ...q, t: out.t, V: out.V, ...(A ? { Iarr: out.I } : {}), small, c: { ...q.c, t: out.t, V: out.V, ...(A ? { I: out.I } : {}), line: out.line }, raw: q, added: out.added };
}
function calculate(tool, pairs, o, bat, R) {
  const r = tool(pairs, o); if (r.error) return r;
  const of = (x, k) => x.pairs.find(q => q.d.index === k), full = pairs.map((q, k) => (q.Iarr || !bat ? withSwitch(q, of(r, k), bat) : null) || q); if (full.every((q, k) => q === pairs[k])) return r;
  /* only charges, energies and a missed IR drop may change; if another voltage or a time of a step moved, the switch was misread */
  const moved = (q, w) => { const span = q.d.V.reduce((m, v) => Math.max(m, Math.abs(v)), 0), T = q.d.t.at(-1) - q.d.t[0];
    return !w || w.all.length !== q.all.length || q.all.some((m, i) => { const x = w.all[i], f = w.d.small?.get(m.i0 + 1); return (f?.ok ? !same(x.dVir, f.drop, span) : !same(m.dVir, x.dVir, span) || !same(m.dV, x.dV, span)) || !same(m.Vtop, x.Vtop, span) || !same(m.Vend, x.Vend, span) || !same(m.tdis, x.tdis, T); }); };
  let z = tool(full, o); if (z.error) refuse(z.error);
  /* where the added drop disturbs the steps, the drop stays unknown */
  const again = r.pairs.filter(q => moved(q, of(z, q.d.index))).map(q => q.d.index);
  if (again.length) { for (const k of again) full[k] = withSwitch(pairs[k], of(r, k), bat, false) || pairs[k]; z = tool(full, o); if (z.error) refuse(z.error); }
  for (const q of r.pairs) if (moved(q, of(z, q.d.index))) refuse(`${q.d.label}: the current switches between two samples and the switch cannot be placed, so the charge would be wrong. Record both sides of the switch or sample faster.`);
  if (!bat) for (const w of z.pairs) {
    const a = of(r, w.d.index).all, used = w.pk.idx.map(i => w.d.small?.get(a[i].i0 + 1)).filter(Boolean), lost = used.filter(x => !x.ok); if (!used.length) continue;
    if (!lost.length) { R.warn(`${w.d.label}: the IR drop is smaller than half the voltage step between two samples. It comes from extending the discharge line back to the switch; sample faster for a certain ESR.`); continue; }
    const m = a[w.pk.idx.at(-1)], step = Math.abs(w.d.raw ? w.d.raw.V[m.i0 + 1] - w.d.raw.V[m.i0] : w.d.V[m.i0 + 1] - w.d.V[m.i0]);
    R.warn(`${w.d.label}: the IR drop is too small to tell from the changes of the voltage steps, so no ESR is given. The capacitance takes no drop off and can be up to ${(50 * step / m.dV).toPrecision(2)} % too low. Sample faster at the switch.`);
    const row = z.rows.find(x => x.label === w.d.label && x.I === w.I); if (row) { row.dVir = NaN; row.ESR = NaN; }
  }
  /* the common ESR of the tool, without the currents whose drop is unknown */
  if (z.rows.some(x => !fin(x.dVir))) { const ok = z.rows.filter(x => fin(x.dVir) && fin(x.dIsw)), xx = ok.reduce((a, x) => a + x.dIsw ** 2, 0); z.esrFit = ok.length > 1 && xx > 0 ? ok.reduce((a, x) => a + x.dIsw * x.dVir, 0) / xx : NaN; }
  if (full.some(q => q.added && q.Iarr)) R.method('Where the current switches between two samples, that interval counts for the step that starts in it.');
  return z;
}
const above = (R, list) => { if (list.some(x => x > 100.5)) R.warn('Coulombic efficiency above 100 %: the charge steps may be incomplete or the current sign or zero is off.'); };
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
  R.figure('Voltage against time', { x: { label: `Time (${tu[1]})` }, y: { label: 'Voltage (V)' }, series: list.map(q => ({ name: q.d.label, slot: q.d.d.slot, ds: q.d.d.id, markers: false, x: (q.d.raw || q.d).t.map(t => (t - q.d.t[0]) / tu[0]), y: (q.d.raw || q.d).V, row: (q.d.raw || q.d).c.line })) });
  const series = [];
  for (const q of list) for (const k of every ? pickSome(q.all.length) : q.pk.idx) {
    const m = q.all[k], acc = (a, b) => { const x = [], y = [], row = []; let s = 0; for (let i = a; i <= b; i++) { if (i > a) s += (q.d.Iarr ? Math.abs(q.d.Iarr[i] + q.d.Iarr[i - 1]) / 2 : q.I) * (q.d.t[i] - q.d.t[i - 1]); if (q.d.added?.has(i)) continue; x.push(s * S.f * U.Q[0]); y.push(q.d.V[i]); row.push(q.d.c.line[i]); } return { x, y, row, ds: q.d.d.id }; };
    const slot = every ? series.length : q.d.d.slot, name = every ? `cycle ${k + 1}` : `${q.d.label}, cycle ${k + 1}`;
    if (fin(m.Qch)) series.push({ name, slot, markers: false, dash: null, ...acc(m.ic0, m.ic1) }); series.push({ name, slot, markers: false, dash: null, ...acc(m.i0, m.i1) });
    if (series.length > 24) break;
  }
  R.figure('Voltage against capacity', { x: { label: `Capacity (${U.Q[1]})` }, y: { label: 'Voltage (V)' }, series });
}
const pickSome = n => [...new Set([0, 1, Math.floor(n / 4), Math.floor(n / 2), Math.floor(3 * n / 4), n - 1])].filter(k => k >= 0 && k < n).sort((a, b) => a - b);

/* ---------- rate series ---------- */
const TYPE = { k: 'type', label: 'Type of cell', type: 'select', req: true, def: '', options: [['cap', 'capacitor (linear discharge)'], ['bat', 'battery (plateaus)']], help: 'A battery is described by its capacity; no capacitance is given.' };
const TWO = { k: 'setup', label: 'Electrodes', type: 'select', req: true, def: '', options: [['2E', 'full cell (two electrodes)'], ['3E', 'three electrodes']], help: 'Energy, power and energy efficiency belong to a full cell.' };
const rate = {
  id: 'gcd-rate', version: 3, title: 'Capacity, capacitance, ESR, Ragone', tool: TOOL, kinds: ['gcd'], meta: ['current', 'currentUnit'],
  about: 'One cycle (or the average) of each ticked file: charge and discharge capacity, capacitance, IR drop, ESR, energy, power and efficiencies against the current.',
  fields: [TYPE, TWO, ...CONV, ...CHOICE, ...PER, { k: 'cmode', label: 'Capacitance from', type: 'select', req: true, def: 'slope', options: [['slope', 'I·Δt/ΔV after the IR drop'], ['int', 'the energy integral']], show: f => f.type === 'cap' }, { k: 'emode', label: 'Energy', type: 'select', req: true, def: 'int', options: [['int', '∫U·I dt of the discharge'], ['half', '½·C·ΔV²']], show: f => f.type === 'cap' && f.setup === '2E' }],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, p, R), S = perSample(basis, p.per, ...amount(p)), U = UNITS[S.basis], bat = p.type === 'bat', two = p.setup === '2E', q = x => x * S.f;
    const r = calculate(gcdSeries, pairs, { ...engine(p), battery: bat, twoElectrode: two, capacitance: p.cmode ?? 'slope', energy: p.emode ?? 'int' }, bat, R);
    if (r.error) refuse(`${r.error} Check "During charge the voltage".`);
    report(r, R); above(R, r.rows.map(x => x.CE));
    if (!bat && r.r2 < 0.99) R.warn(`The discharge at the lowest current is not a straight line (R² ${r.r2.toFixed(4)}): a single capacitance does not describe this cell. Consider "battery".`);
    if (r.rows.length > 1) R.value('ESR from the IR drop at all currents', r.esrFit, OHM[basis], { note: 'straight line through zero of the drop against the current step' });
    const c = (n, k) => `${n} (${U[k][1]})`;
    R.table('Results at each current', ['Dataset', c('Current', 'I'), 'Cycle', c('Discharge capacity', 'Q'), c('Charge capacity', 'Q'), 'Coulombic efficiency (%)', ...(bat ? [] : [c(two ? 'Cell capacitance' : 'Capacitance', 'C')]), 'IR drop (V)', `ESR (${OHM[basis]})`, 'ΔV after the drop (V)', 'Discharge time (s)', ...(two ? [c('Energy', 'E'), c('Mean power', 'P'), 'Energy efficiency (%)'] : []), 'Mean charge voltage (V)', 'Mean discharge voltage (V)', 'Start of discharge (V)', 'End of discharge (V)'],
      r.rows.map(x => [x.label, q(x.I) * U.I[0], x.cycleUsed, q(x.Q) * U.Q[0], q(x.Qch) * U.Q[0], x.CE, ...(bat ? [] : [q(x.C) * U.C[0]]), x.dVir, x.ESR, x.dV, x.tdis, ...(two ? [q(x.E) * U.E[0], q(x.P) * U.P[0], x.EE] : []), x.VavgCh, x.VavgDis, x.Vtop, x.Vend]));
    profiles(R, r, U, S);
    if (r.rows.length > 1) {
      const X = r.rows.map(x => q(x.I) * U.I[0]), k = bat ? 'Q' : 'C';
      R.figure(bat ? 'Capacity against current' : 'Capacitance against current', { x: { label: c('Current', 'I') }, y: { label: c(bat ? 'Discharge capacity' : 'Capacitance', k) }, zero: true, series: [{ name: bat ? 'capacity' : 'capacitance', slot: 0, x: X, y: r.rows.map(x => q(x[k]) * U[k][0]) }] });
      if (two) R.figure('Ragone plot', { x: { label: c('Energy', 'E'), scale: 'log' }, y: { label: c('Mean power', 'P'), scale: 'log' }, series: [{ name: 'cell', slot: 0, x: r.rows.map(x => q(x.E) * U.E[0]), y: r.rows.map(x => q(x.P) * U.P[0]) }] });
    }
    R.method(data.some(d => d.cols.I) ? 'Q = ∫|I| dt of the measured current.' : 'Q = I·Δt with the stated current.', bat ? 'IR drop: voltage step to the first point after the switch (includes fast polarization).' : p.cmode === 'int' ? (two ? 'C = 2·I·∫V dt / (V₁² − V₂²).' : 'C = 2·I·∫(V − V₂) dt / (V₁ − V₂)².') : 'C = I·Δt/ΔV of the discharge after the IR drop.', 'ESR = IR drop / current step at the switch (2·I from charge to discharge, I after a rest, or as measured).', two && 'Mean power = energy / discharge time.', two && !bat && 'The capacitance is that of the whole cell. For a symmetric cell one electrode has twice this capacitance (four times per mass of both electrodes).', 'A cycle counts when its discharge covers at least 80 % of the largest voltage window.');
  },
};

/* ---------- cycling ---------- */
function cyclingTable(R, r, { U, S, q, cell, first }) {
  const c = (n, k) => `${n} (${U[k][1]})`;
  R.table('Cycles', ['Cycle', 'Lines', 'End (h)', c('Charge capacity', 'Q'), c('Discharge capacity', 'Q'), ...(first ? [c('Capacitance', 'C')] : []), 'Retention (%)', 'Coulombic efficiency (%)', ...(cell ? ['Voltage efficiency (%)', 'Energy efficiency (%)', c('Discharge energy', 'E')] : []), 'Remark'],
    r.cyc.map((x, k) => { const m = r.cp.all[k], l = r.cp.d.c.line; return [x.n, `${l[m.ic0]} to ${l[m.i1]}`, x.tEnd / 3600, q(x.Qch) * U.Q[0], q(x.Q) * U.Q[0], ...(first ? [q(x.C) * U.C[0]] : []), x.ret, x.CE, ...(cell ? [x.VE, x.EE, q(x.E) * U.E[0]] : []), fin(x.Qch) ? '' : 'charge incomplete']; }));

}
function cyclingFigures(R, r, { U, q, cell, main = 'Q', name = 'Discharge capacity' }) {
  const n = r.cyc.map(x => x.n), eff = [['CE', 'coulombic'], ...(cell ? [['VE', 'voltage'], ['EE', 'energy']] : [])];
  R.figure('Capacity and efficiency', { x: { label: 'Cycle' }, y: { label: `${name} (${U[main][1]})` }, zero: true, series: [{ name: name.toLowerCase(), slot: 0, x: n, y: r.cyc.map(x => q(x[main]) * U[main][0]) }] }, { x: { label: 'Cycle' }, y: { label: 'Efficiency (%)' }, series: eff.map(([k, t], i) => ({ name: `${t} efficiency`, slot: i + 1, x: n, y: r.cyc.map(x => x[k]) })) });
}
const cycling = {
  id: 'gcd-cycling', version: 3, title: 'Cycling: retention, fade', tool: TOOL, kinds: ['gcd'], max: 1, meta: ['current', 'currentUnit'],
  about: 'Every complete cycle of one long file: capacity or capacitance, retention, efficiencies and fade.',
  fields: [TYPE, TWO, ...CONV, ...PER, { k: 'ref', label: 'Retention relative to', type: 'select', req: true, def: 'first', options: [['first', 'the first complete cycle'], ['max', 'the best cycle']] }, { k: 'fadeFrom', label: 'Fade line from cycle', type: 'num', int: true, min: 1, def: '1', help: 'Leave out formation cycles here.' }],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, { ...p, cycle: 'last' }, R), S = perSample(basis, p.per, ...amount(p)), U = UNITS[S.basis], bat = p.type === 'bat', two = p.setup === '2E', q = x => x * S.f;
    const r = calculate(rfbCycling, pairs, { ...engine({ ...p, cycle: 'last' }), battery: bat, twoElectrode: two, retentionRef: p.ref, fadeFrom: p.fadeFrom ?? 1 }, bat, R);
    if (r.error) refuse(`${r.error} Check "During charge the voltage".`);
    report(r, R); const last = r.cyc.at(-1), ce = r.cyc.map(x => x.CE).filter(fin); above(R, ce);
    R.value('Complete cycles', r.cyc.length).value(`Retention at cycle ${last.n}`, last.ret, '%', { note: `of the ${bat ? 'capacity' : 'capacitance'}, relative to ${p.ref === 'max' ? 'the best' : 'the first complete'} cycle` }).value('Mean coulombic efficiency', ce.length ? ce.reduce((a, b) => a + b, 0) / ce.length : null, '%', { note: `${ce.length} cycles` });
    fades(R, r);
    cyclingTable(R, r, { U, S, q, cell: two, first: !bat }); cyclingFigures(R, r, { U, q, cell: two, main: bat ? 'Q' : 'C', name: bat ? 'Discharge capacity' : 'Capacitance' }); profiles(R, r, U, S, true);
    R.method('Retention = value of the cycle / reference cycle.', 'Fade: straight line through the discharge capacity, divided by its value at the first cycle of the line.', two && 'Voltage efficiency = mean discharge voltage / mean charge voltage; energy efficiency = discharge energy / charge energy.');
  },
};
const fades = (R, r) => { if (r.fade) { R.value('Capacity fade per cycle', r.fade.perCycle, '%/cycle', { note: `line through cycles ${r.fade.from} to ${r.fade.last}, R² ${r.fade.fn?.r2?.toFixed(3) ?? 'none'}` }).value('Capacity fade per day', r.fade.perDay, '%/day', { note: `extrapolated from ${r.hours.toFixed(2)} h, R² ${r.fade.ft?.r2?.toFixed(3) ?? 'none'}` }); if (r.fade.n < 10) R.warn(`The fade comes from ${r.fade.n} cycles only.`); } else R.warn('Fewer than 3 cycles after the start of the fade line: no fade is given.'); };

/* ---------- self-discharge ---------- */
const selfRun = rfb => ({ data }, p, R) => {
  const tests = data.map(d => { const c = increasing(d, complete(d, ['t', 'y'])), V = c.y; if (c.t.length < 5) refuse(`${d.name}: fewer than 5 usable points.`); return { t: c.t, V, label: d.name, d, c }; });
  const Q = rfb ? theoretical(p, R) : null, r = selfDischargeSet(tests, rfb ? { soc0: p.soc0 ?? 100, Qth: Q ?? undefined, area: p.area ?? undefined, n: p.n ?? 1 } : {});
  r.res.forEach(({ r: x }, i) => { if (x.error) R.warn(`${tests[i].label}: ${x.error}.`); });
  if (!r.ok.length) refuse('No test could be evaluated.');
  R.table('Self-discharge', ['Dataset', 'First voltage (V)', 'Voltage at 5 % of the time (V)', 'Last voltage (V)', 'Duration (h)', 'Voltage loss (mV/h)', 'R² of that line', 'Line from (h)', 'Line to (h)', 'Time of the drop (h)', ...(rfb ? ['Crossover current (mA)', 'Crossover (mA/cm²)', 'Flux (mol/(cm²·s))', 'Capacity loss (%/day)'] : [])],
    r.res.map(({ r: x }, i) => (x.error ? [tests[i].label] : [tests[i].label, x.V0, x.Vref, x.Vend, x.T / 3600, x.rate * 3.6e6, x.r2, x.fit[0] / 3600, x.fit[1] / 3600, x.knee ? x.knee / 3600 : null, ...(rfb ? [x.Ix * 1e3, x.jx * 1e3, p.n ? x.flux : null, x.dayLoss] : [])])));
  r.res.forEach(({ r: x }, i) => { if (!x.error && x.rate > 0) R.warn(`${tests[i].label}: the voltage rises; this is not a self-discharge.`); });
  if (rfb && !p.n && r.res.some(({ r: x }) => fin(x.flux))) R.warn('Electrons n not given: the crossover flux in mol is left out. The crossover current does not need n.');
  if (rfb) { if (!Q) R.warn('No theoretical capacity: the crossover current is not given.'); for (const [i, { r: x }] of r.res.entries()) if (!x.error && !x.knee) R.warn(`${tests[i].label}: the voltage did not collapse during the test, so no crossover current is given.`); }
  R.figure('Voltage at open circuit', { x: { label: 'Time (h)' }, y: { label: 'Voltage (V)' }, series: tests.flatMap((q, i) => { const x = r.res[i].r, t0 = q.t[0], a = x.error ? null : x.fit; const V0 = a && fin(x.rate) ? (() => { const s = q.t.map((t, k) => k).filter(k => q.t[k] - t0 >= a[0] && q.t[k] - t0 <= a[1]); return s.reduce((m, k) => m + q.V[k] - x.rate * (q.t[k] - t0), 0) / s.length; })() : null;
    return [{ name: q.label, slot: q.d.slot, ds: q.d.id, markers: false, x: q.t.map(t => (t - t0) / 3600), y: q.V, row: q.c.line }, V0 !== null && { name: `${q.label}: line`, slot: q.d.slot, kind: 'fit', markers: false, line: true, dash: '4 3', x: a.map(t => t / 3600), y: a.map(t => V0 + x.rate * t) }]; }) });
  R.method('Voltage loss: straight line from 5 % to 80 % of the time before the drop, or from 5 % to the end when there is none.', rfb && 'Crossover current = charge stored at the start / time of the drop.');
};
const self = { id: 'gcd-self', title: 'Self-discharge', tool: TOOL, kinds: ['timeE'], about: 'Voltage at open circuit against time: loss rate and time of the voltage drop.', fields: [], run: selfRun(false) };

export const GCDW = [rate, cycling, self];

/* ---------- redox flow battery ---------- */
const CHEM = [{ k: 'n', label: 'Electrons n', type: 'num', pos: true }, { k: 'conc', label: 'Active species', unit: 'mol/L', type: 'num', pos: true }, { k: 'volCls', label: 'Volume, limiting side', unit: 'mL', type: 'num', pos: true }], QTH = { k: 'Qth', label: 'or theoretical capacity', unit: 'mAh', type: 'num', pos: true, help: 'Instead of n, concentration and volume.' };
function theoretical(p, R) { const chem = rfbTheoretical(p.n, p.conc, p.volCls), given = p.Qth ? p.Qth * 3.6 : null, some = [p.n, p.conc, p.volCls].filter(v => v !== null && v !== undefined).length;
  if (chem && given && Math.abs(given / chem - 1) > 0.01) refuse(`The theoretical capacity ${p.Qth} mAh and n·F·c·V = ${+(chem / 3.6).toPrecision(5)} mAh disagree. Give one of them.`);
  const Q = given ?? chem; if (Q) R.value('Theoretical capacity', Q / 3.6, 'mAh', { note: given ? 'given by you' : 'n·F·c·V of the limiting side' }); else if (some && some < 3) R.warn('Theoretical capacity needs n, concentration and volume together.'); return Q; }
const total = (basis, area) => { if (basis === 'A') return 1; if (basis === 'A/cm²') { if (!(area > 0)) refuse('The current is per cm²: enter the membrane area to get the total current.'); return area; } return refuse('A flow cell needs a current or a current density per area, not per mass.'); };
const flowCycling = {
  id: 'rfb-cycling', version: 2, title: 'Cycling: CE, VE, EE, utilization', tool: TOOL, kinds: ['gcd'], max: 1, meta: ['current', 'currentUnit'],
  about: 'Every complete cycle of a flow cell: efficiencies, capacity per volume, utilization of the electrolyte, energy and power density, and fade.',
  fields: [...CONV, { k: 'area', label: 'Membrane area', unit: 'cm²', type: 'num', pos: true, req: true }, ...CHEM, QTH, { k: 'volOther', label: 'Volume, other side', unit: 'mL', type: 'num', pos: true, help: 'For the energy per volume of both sides.' }, { k: 'flow', label: 'Flow rate', unit: 'mL/min', type: 'num', pos: true }, { k: 'ref', label: 'Retention relative to', type: 'select', req: true, def: 'first', options: [['first', 'the first complete cycle'], ['max', 'the best cycle']] }, { k: 'fadeFrom', label: 'Fade line from cycle', type: 'num', int: true, min: 1, def: '1' }],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, { ...p, cycle: 'last' }, R), f = total(basis, p.area), Q = theoretical(p, R);
    for (const q of pairs) { q.I *= f; if (q.Iarr) q.Iarr = q.Iarr.map(x => x * f); }
    const r = calculate(rfbCycling, pairs, { ...engine({ ...p, cycle: 'last' }), area: p.area, n: p.n ?? undefined, conc: p.conc ?? undefined, volCls: p.volCls ?? undefined, volOther: p.volOther ?? undefined, flow: p.flow ?? undefined, Qth: Q ?? undefined, retentionRef: p.ref, fadeFrom: p.fadeFrom ?? 1 }, true, R);
    if (r.error) refuse(`${r.error} Check "During charge the voltage".`);
    report(r, R); const mean = k => { const v = r.cyc.map(x => x[k]).filter(fin); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }, last = r.cyc.at(-1), x0 = r.cyc[0];
    R.value('Complete cycles', r.cyc.length, '', { note: `${r.hours.toFixed(2)} h` }).value('Current density', x0.j, 'mA/cm²').value('Mean coulombic efficiency', mean('CE'), '%').value('Mean voltage efficiency', mean('VE'), '%').value('Mean energy efficiency', mean('EE'), '%').value('Utilization, first cycle', x0.util, '%', { note: Q ? '' : 'needs the theoretical capacity' }).value(`Retention at cycle ${last.n}`, last.ret, '%');
    if (fin(x0.Qvol)) R.value('Capacity per volume, first cycle', x0.Qvol, 'Ah/L', { note: 'limiting side' }); if (fin(x0.Evol)) R.value('Energy per volume, first cycle', x0.Evol, 'Wh/L', { note: p.volOther ? 'both sides' : 'both sides, assumed equal volumes' }); if (fin(x0.lambda)) R.value('Stoichiometric flow factor', x0.lambda, '', { note: 'at full reactant concentration' });
    if (fin(x0.Pd)) R.value('Mean discharge power density, first cycle', x0.Pd, 'mW/cm²');
    if (r.cyc.some(x => x.util > 100)) R.warn('Utilization above 100 %: check concentration, volume, n and the current.');
    above(R, r.cyc.map(x => x.CE));
    fades(R, r);
    const U = UNITS.A, q = x => x; R.table('Cycles', ['Cycle', 'Lines', 'End (h)', 'Charge capacity (mAh)', 'Discharge capacity (mAh)', 'Capacity per volume (Ah/L)', 'Utilization (%)', 'Retention (%)', 'Coulombic efficiency (%)', 'Voltage efficiency (%)', 'Energy efficiency (%)', 'Discharge energy (mWh)', 'Energy per volume (Wh/L)', 'Power density (mW/cm²)', 'Remark'],
      r.cyc.map((x, k) => { const m = r.cp.all[k], l = r.cp.d.c.line; return [x.n, `${l[m.ic0]} to ${l[m.i1]}`, x.tEnd / 3600, x.Qch / 3.6, x.Q / 3.6, x.Qvol, x.util, x.ret, x.CE, x.VE, x.EE, x.E / 3.6, x.Evol, x.Pd, fin(x.Qch) ? '' : 'charge incomplete']; }));
    cyclingFigures(R, r, { U, q, cell: true }); profiles(R, r, U, { f: 1 }, true);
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
function nernst(R, soc, V, p, name) {
  if (!(p.hi > p.lo)) refuse('The SOC range of the fit is empty.');
  const T = p.T + 273.15, f = ocvFit(soc, V, { lo: p.lo / 100, hi: p.hi / 100, offset: p.offset, T }); if (f.error) refuse(`${name}: ${f.error}.`);
  R.value('E⁰ (voltage at 50 % SOC)', f.E0, 'V').value('Slope m', f.m * 1e3, 'mV', { note: `ideal for one electron and both sides: ${(f.ideal * 1e3).toFixed(1)} mV` }).value('Apparent n, both sides', f.nFull, '', { note: '2RT/(mF): both electrolytes at the same SOC' }).value('Apparent n, one side', f.nHalf, '', { note: 'RT/(mF): one electrode against a reference' }).value('Residual (rms)', f.rms * 1e3, 'mV', { note: `R² ${f.r2.toFixed(5)}, ${f.n} points` });
  if (p.offset) { R.value('Offset of the SOC axis', f.s0 * 100, '%', { note: 'fitted' }); R.warn('The SOC offset was fitted: E⁰, slope and offset are three numbers from one curve and depend on each other.'); }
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
  id: 'rfb-pseudo', version: 2, title: 'Pseudo-OCV from slow cycling', tool: TOOL, kinds: ['gcd'], meta: ['current', 'currentUnit'], about: 'Mean of charge and discharge voltage at the same state of charge, from the last cycle at the lowest current, with a Nernst fit.',
  fields: [...CONV, { k: 'area', label: 'Membrane area', unit: 'cm²', type: 'num', pos: true, help: 'Only needed when the file gives mA/cm² and the capacity is known.' }, ...CHEM, QTH, ...NERNST],
  run({ data }, p, R) {
    const { pairs, basis } = pairsOf(data, { ...p, cycle: 'last' }, R), Q = theoretical(p, R); if (Q && basis !== 'A') { const f = total(basis, p.area); for (const q of pairs) { q.I *= f; if (q.Iarr) q.Iarr = q.Iarr.map(x => x * f); } }
    const r = calculate(rfbCycling, pairs, { ...engine({ ...p, cycle: 'last' }), Qth: Q ?? undefined }, true, R); if (r.error) refuse(r.error); report(r, R);
    const o = pseudoOCV(r, Q); if (o.error) refuse(o.error); if (!Q) R.warn('No theoretical capacity: the SOC axis runs from 0 to 100 % of the cycled charge, which is not the true state of charge.'); else if (o.offset && !p.offset) R.warn('The cycle does not cover the whole theoretical capacity. The SOC axis starts at 0 % where the charge starts, which is assumed, not measured; tick the offset to fit it.');
    R.value('Dataset used', r.pairs[0].d.label, '', { note: 'lowest current' }).value('Charged part of the theoretical capacity', Q ? o.scale * 100 : null, '%');
    const q = nernst(R, o.soc, o.V, p, 'Pseudo-OCV'), x = o.soc.map(s => s * 100); R.table('Pseudo-OCV', ['State of charge (%)', 'Pseudo-OCV (V)', 'Charge (V)', 'Discharge (V)'], x.map((s, i) => [s, o.V[i], o.vch[i], o.vdis[i]]));
    R.figure('Pseudo-OCV', { x: { label: 'State of charge (%)' }, y: { label: 'Voltage (V)' }, series: [{ name: 'charge', slot: 2, markers: false, x, y: o.vch }, { name: 'discharge', slot: 3, markers: false, x, y: o.vdis }, { name: 'mean', slot: 0, markers: false, x, y: o.V }, q.fit] }, { x: { label: 'State of charge (%)' }, y: { label: 'Residual (mV)' }, zero: true, series: [q.res] });
    R.method('Pseudo-OCV = (V_charge + V_discharge)/2 at equal charge; overpotentials of charge and discharge are assumed equal.', ...NM);
  },
};
const flowSelf = { id: 'rfb-self', version: 2, title: 'Self-discharge and crossover', tool: TOOL, kinds: ['timeE'], about: 'Charged cell at open circuit: time until the voltage collapses, and the crossover current that explains it.', fields: [{ k: 'soc0', label: 'SOC at the start', unit: '%', type: 'num', pos: true, max: 100, req: true, def: '100' }, ...CHEM, QTH, { k: 'area', label: 'Membrane area', unit: 'cm²', type: 'num', pos: true }], run: selfRun(true) };
export const RFBW = [flowCycling, flowPol, flowOcv, flowPseudo, flowSelf];

/* ---------- synthetic data ---------- */
const lines = (head, ...cols) => `${head}\n${cols[0].map((_, i) => cols.map(c => +c[i].toPrecision(8)).join(',')).join('\n')}\n`;
/* capacitor: C (F), R (Ω), I (A), window 0–1 V, with the capacitance of each cycle */
export function capCycles({ C = 1, R = 0.5, I = 0.01, n = 3, fade = 0, dt = 1, extra = 0 }) {
  const t = [0], V = [0], A = [0]; let q = 0, T = 0;
  for (let c = 0; c < n; c++) { const Cc = C * (1 - fade * c); for (const s of [1, -1]) { for (let go = true; go;) { T += dt; let u = q + s * I * dt / Cc; if (s > 0 && u >= 1 - 1e-9) { u = 1; go = false; } if (s < 0 && u <= 1e-9) { u = 0; go = false; } q = u; t.push(T); V.push(u + s * I * R); A.push(s * I); } } }
  for (let k = 0; k < extra; k++) { T += dt; q += I * dt / C; t.push(T); V.push(q + I * R); A.push(I); }
  return { t, V, I: A };
}
export function demoGcd() {
  const f = [10, 20, 50].map(i => { const s = capCycles({ I: i / 1e3, dt: 2 / i, n: 3 }); return { name: `demo_capacitor_${i}mA.csv`, text: lines('time (s),V (V),I (mA)', s.t, s.V, s.I.map(x => x * 1e3)), kind: 'gcd' }; }), s = capCycles({ I: 0.05, dt: 0.1, n: 30, fade: 0.005 });
  return [...f, { name: 'demo_cycling.csv', text: lines('time (s),V (V),I (mA)', s.t, s.V, s.I.map(x => x * 1e3)), kind: 'gcd' }];
}
export function demoRfb() {
  const r = RFB.cyclingRun({ jmA: 100, ncyc: 8, kDay: 0.05, Ix: 0.002 }), out = [{ name: 'demo_flowcell_cycling.csv', text: lines('time (s),V (V)', r.t, r.V), kind: 'gcd', meta: { current: '0.5', currentUnit: 'A' } }];
  for (const soc of [25, 50, 75]) { const c = RFB.polCurve({ soc: soc / 100, charge: true }).pts; out.push({ name: `demo_polarization_SOC${soc}.csv`, text: lines('j (mA/cm2),V (V)', c.map(q => q[0]), c.map(q => q[1])), kind: 'iv', meta: { soc: String(soc), hfr: '0.5' } }); }
  const S = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95], k = 2 * 8.314462618 * 298.15 / 96485.33212; out.push({ name: 'demo_OCV_SOC.csv', text: lines('SOC (%),V (V)', S, S.map(x => 1.2 + k * Math.log(x / (100 - x)))), kind: 'ocv' });
  const d = RFB.sdCurve({}); out.push({ name: 'demo_selfdischarge.csv', text: lines('time (h),V (V)', d.map(q => q[0]), d.map(q => q[1])), kind: 'timeE' });
  return out;
}
