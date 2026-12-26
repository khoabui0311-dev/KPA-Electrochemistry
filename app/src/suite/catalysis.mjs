// Electrocatalysis and electrolyzer. All science: KPA-ECHEM-BASIC-01.
import { REACTIONS, reaction, rheOffset, rheEquation, iRCorrect, polarization, activity, cdl, ecsa, stability, faradaicEfficiency, Electrolyzer, ecUI } from '../../lib/kpa_echem_basic.mjs';
import { Dunn } from '../../lib/kpa_cv.mjs';
import { complete, increasing, basisOf, refuse } from './workflow.mjs';
import { prepare, CYCLE, cycleTable } from './cv.mjs';

const TOOL = 'KPA-ECHEM-BASIC-01', fin = Number.isFinite;
const PROD = k => (REACTIONS[k]?.products || []).map(p => [p.key, `${p.label} (E_eq ${p.Eeq} V, n = ${p.n})`]);

/* ---------- LSV ---------- */
const lsv = {
  id: 'cat-lsv', title: 'LSV: RHE, iR, Tafel, activity', tool: TOOL, kinds: ['iv'], meta: ['ref', 'pH', 'area', 'Ru', 'comp', 'load', 'rf', 'sites'], metaReq: ['ref'],
  about: 'Puts each polarization curve on the RHE scale, takes off the ohmic drop and the area once, and gives overpotentials, Tafel slope and activities.',
  fields: [{ k: 'rxn', label: 'Reaction', type: 'select', req: true, def: '', options: Object.entries(REACTIONS).map(([k, r]) => [k, r.name]) }, { k: 'prod', label: 'Product', type: 'select', req: true, def: '', options: f => PROD(f.rxn), show: f => PROD(f.rxn).length > 0 },
    { k: 'Eeq', label: 'Equilibrium potential', unit: 'V vs RHE', type: 'num', req: true, show: f => ['ox', 'red'].includes(f.rxn) }, { k: 'n', label: 'Electrons per product', type: 'num', pos: true, show: f => ['ox', 'red'].includes(f.rxn) },
    { k: 'T', label: 'Temperature', unit: '°C', type: 'num', min: -273, req: true, def: '25', help: 'The tool uses 25 °C constants (0.0591 V per pH); other temperatures give a warning.' }, { k: 'sweep', label: 'Sweep', type: 'select', req: true, def: 'only', options: [['only', 'the file has one sweep'], ['up', 'last sweep up'], ['down', 'last sweep down']] },
    { k: 'ir', label: 'Ohmic drop', type: 'select', req: true, def: '', options: [['none', 'leave as measured'], ['take', 'correct with R_u']] }, { k: 'irTo', label: 'Corrected in total', unit: '%', type: 'num', pos: true, max: 100, req: true, def: '100', show: f => f.ir === 'take', help: 'What the instrument already compensated (stated for each dataset) is not corrected again.' },
    { k: 'targets', label: 'Overpotential at', unit: 'mA/cm²', type: 'nums', pos: true, req: true, def: '10 100' }, { k: 'eta', label: 'Activity at η =', unit: 'mV', type: 'num', pos: true, req: true, def: '300' },
    { k: 'tafel', label: 'Tafel range', type: 'select', req: true, def: 'hand', options: [['hand', 'I give it'], ['auto', 'most linear decade (tool)']] }, { k: 'lo', label: 'from', unit: 'mA/cm²', type: 'num', pos: true, req: true, show: f => f.tafel === 'hand' }, { k: 'hi', label: 'to', unit: 'mA/cm²', type: 'num', pos: true, req: true, show: f => f.tafel === 'hand' }],
  run({ data }, p, R) {
    if (p.tafel === 'hand' && !(p.hi > p.lo)) refuse('The Tafel range is empty.');
    const rx = reaction(p.rxn, p.prod ?? undefined), Eeq = p.Eeq ?? rx.Eeq, n = p.n ?? rx.n, dir = rx.dir;
    if (p.T !== 25) R.warn(`Temperature ${p.T} °C: the RHE conversion, the reference potentials and E_eq are those of 25 °C.`);
    const all = data.map(d => {
      let c = complete(d, ['E', 'I']); const seg = Dunn.segments(c.E).segs;
      if (seg.length > 1 && p.sweep === 'only') refuse(`${d.name} has ${seg.length} sweeps. Choose the sweep, or two different curves would be mixed.`);
      if (p.sweep !== 'only') { const s = seg.filter(q => q.dir === (p.sweep === 'up' ? 1 : -1)).pop(); if (!s) refuse(`${d.name} has no sweep ${p.sweep}.`); c = { E: c.E.slice(s.a, s.b + 1), I: c.I.slice(s.a, s.b + 1), line: c.line.slice(s.a, s.b + 1) }; }
      const b = d.basis.I, m = d.m; if (b === 'A/g') refuse(`${d.name}: a current or a current per area is needed, not per mass.`);
      if (b === 'A' && !m.area) refuse(`${d.name}: enter the electrode area.`); if (m.ref !== 'rhe' && m.pH === null) refuse(`${d.name}: enter the pH for the RHE conversion.`);
      const j = c.I.map(i => (b === 'A' ? i / m.area : i) * 1e3); let E = c.E, frac = 0;
      if (p.ir === 'take') {
        if (m.Ru === null) refuse(`${d.name}: enter the solution resistance, or leave the ohmic drop as measured.`); if (b !== 'A' && !m.area) refuse(`${d.name}: the current is per area; the electrode area is needed for i·R_u.`);
        if (m.comp === null) refuse(`${d.name}: state how much the instrument already compensated (0 % if nothing).`); frac = (p.irTo - m.comp) / 100;
        if (frac <= 0) { R.warn(`${d.name}: the instrument already compensated ${m.comp} %; nothing more is corrected.`); frac = 0; } else E = iRCorrect(E, c.I.map(i => (b === 'A' ? i : i * m.area)), m.Ru, frac);
      } else if (m.Ru !== null) R.warn(`${d.name}: R_u is given but the ohmic drop is not corrected, as you chose.`);
      const off = m.ref === 'rhe' ? 0 : rheOffset(m.ref, m.pH); E = Array.from(E, e => e + off);
      if (!j.some(x => dir * x > 0)) refuse(`${d.name}: no current in the direction of ${rx.name}. Check the sign of the current.`);
      const r = polarization(E, j, { dir, Eeq, targets: p.targets, eta: p.eta / 1000, tafelRange: p.tafel === 'hand' ? { lo: p.lo, hi: p.hi } : {} }), a = activity(r.jAtEta, { load: m.load, RF: m.rf, n, sites: m.sites });
      R.warn(r.warnings.map(w => `${d.name}: ${w}.`)); if (r.tafel.error) R.warn(`${d.name}: no Tafel fit, ${r.tafel.error}.`);
      else { if (r.tafel.r2 < 0.99) R.warn(`${d.name}: the Tafel range is not a straight line (R² ${r.tafel.r2.toFixed(4)}).`); if (r.tafel.hi / r.tafel.lo < 9.99) R.warn(`${d.name}: the Tafel range covers less than one decade of current; the slope and j₀ are weakly supported.`); }
      return { d, c, E, j, r, a, off, frac };
    });
    const T = all.map(({ d, r, a }) => [d.name, ...r.at.flatMap(q => [q.E, q.eta * 1e3]), r.jAtEta, r.tafel.b * 1e3, r.tafel.j0, r.tafel.r2, r.tafel.lo, r.tafel.hi, r.tafel.n, r.tafel.alpha, a.massAct, a.specAct, a.tof].map(v => (v === undefined ? null : v)));
    R.value('Equilibrium potential used', Eeq, 'V vs RHE', { note: p.Eeq !== null && p.Eeq !== undefined ? 'given by you' : `${rx.product?.label ?? ''}, 25 °C` });
    R.table('Results', ['Dataset', ...p.targets.flatMap(t => [`E at ${t} mA/cm² (V vs RHE)`, `η at ${t} mA/cm² (mV)`]), `j at η = ${p.eta} mV (mA/cm²)`, 'Tafel slope (mV/decade)', 'j₀ (mA/cm²)', 'R² (Tafel)', 'Tafel from (mA/cm²)', 'Tafel to (mA/cm²)', 'Points', 'α (one electron, 25 °C)', `Mass activity at η = ${p.eta} mV (A/g)`, 'Specific activity (mA/cm² real area)', 'TOF (1/s)'], T, 'Empty: the curve does not reach the value, or loading, roughness factor or sites are not given.');
    R.table('Corrections', ['Dataset', 'Reference electrode', 'pH', 'Added to E (V)', 'R_u (Ω)', 'Compensated by the instrument (%)', 'Corrected here (%)', 'Area (cm²)', 'Current in the file'], all.map(({ d, off, frac }) => [d.name, d.m.ref, d.m.pH, off, d.m.Ru, d.m.comp, frac * 100, d.m.area, d.basis.I === 'A' ? 'total, divided by the area once' : 'per area, not divided again']));
    R.figure('Polarization on the RHE scale', { x: { label: 'E (V vs RHE)' }, y: { label: 'j (mA/cm²)' }, series: all.map(q => ({ name: q.d.name, slot: q.d.slot, ds: q.d.id, markers: false, x: q.E, y: q.j, row: q.c.line })) });
    const tf = all.filter(q => q.r.tafel.pts && !q.r.tafel.error);
    if (tf.length) R.figure('Tafel plot', { x: { label: 'j (mA/cm²)', scale: 'log' }, y: { label: 'η (V)' }, series: tf.flatMap(({ d, r: { tafel: t } }) => [{ name: d.name, slot: d.slot, markers: false, x: t.pts.map(q => 10 ** q.lj), y: t.pts.map(q => q.eta) }, { name: `${d.name}: ${(t.b * 1e3).toFixed(1)} mV/decade`, slot: d.slot, kind: 'fit', markers: false, line: true, dash: '5 3', x: [t.lo, t.hi], y: [t.lo, t.hi].map(x => t.a + t.b * Math.log10(x)) }]) },
      { x: { label: 'j (mA/cm²)', scale: 'log' }, y: { label: 'Residual (mV)' }, zero: true, series: tf.map(({ d, r: { tafel: t } }) => { const s = t.pts.filter(q => 10 ** q.lj >= t.lo * 0.999999 && 10 ** q.lj <= t.hi * 1.000001); return { name: `${d.name}: η − line`, slot: d.slot, line: false, x: s.map(q => 10 ** q.lj), y: s.map(q => (q.eta - t.a - t.b * q.lj) * 1e3) }; }) });
    R.method(...new Set(all.map(q => (q.d.m.ref === 'rhe' ? 'E is already on the RHE scale; nothing is added.' : rheEquation(q.d.m.ref, q.d.m.pH)))), p.ir === 'take' ? 'E_corrected = E − (wanted − already compensated)·I·R_u, with the total current.' : 'The ohmic drop is not corrected.', 'η = E − E_eq for oxidations, E_eq − E for reductions; Tafel: η = a + b·log₁₀ j, j₀ at η = 0.', 'Mass activity = j/loading; specific activity = j/roughness factor; TOF = j/(n·F·sites), all sites counted as active.', 'A Tafel slope is kinetic only where ohmic drop and transport are negligible.');
  },
};

/* ---------- Cdl ---------- */
const cdlWf = {
  id: 'cat-cdl', title: 'C_dl, ECSA, roughness', tool: TOOL, kinds: ['cv'], min: 2, meta: ['rate', 'area'], metaReq: ['rate'],
  about: 'Double-layer capacitance of one electrode from CVs at several scan rates in a range without reaction, and the real area that follows from an assumed specific capacitance.',
  fields: [...CYCLE, { k: 'Em', label: 'Read the current at E =', unit: 'V', type: 'num', req: true, help: 'On the potential scale of the files.' }, { k: 'cs', label: 'Specific capacitance C_s', unit: 'µF/cm²', type: 'num', pos: true, req: true, help: 'An assumption: 40 µF/cm² is often used for flat metals in acid or base; published values range from about 20 to 130.' }],
  run({ data }, p, R) {
    const b = basisOf(data); if (b === 'A/g') refuse('A current or a current per area is needed, not per mass.');
    const areas = [...new Set(data.map(d => d.m.area))]; if (b === 'A' && data.some(d => !d.m.area)) refuse('Enter the electrode area for every dataset.'); if (areas.length > 1) refuse('The ticked CVs have different electrode areas; they must come from one electrode.');
    const prep = prepare(data, p, R, true), G = Array.from(prep.grid.E), A = areas[0], f = b === 'A' ? 1e3 / A : 1e3;
    if (p.Em < G[0] || p.Em > G.at(-1)) refuse(`E = ${p.Em} V lies outside the common range ${G[0].toFixed(3)} to ${G.at(-1).toFixed(3)} V.`);
    const loop = it => ({ v: it.v / 1000, label: it.label, E: [G[0], ...G.slice(1), ...[...G].reverse().slice(1)], j: [it.pos[0] * f, ...Array.from(it.pos).slice(1).map(x => x * f), ...Array.from(it.neg).reverse().slice(1).map(x => x * f)] });
    const r = cdl(prep.items.map(loop), p.Em); if (r.error) refuse(`C_dl: ${r.error}.`); if (!(r.C > 0)) refuse('The capacitance comes out negative: check the sign of the current.');
    const e = ecsa(r.C, { Cs: p.cs / 1000, area: A ?? null });
    if (r.pts.length < 3) R.warn('Two scan rates only: the line has no check.'); if (r.r2 < 0.99) R.warn(`The current difference is not proportional to the scan rate (R² ${r.r2.toFixed(4)}).`); if (r.pts.length < data.length) R.warn(`${data.length - r.pts.length} CV not used at this potential.`);
    R.value('Double-layer capacitance C_dl', r.C, 'mF/cm²', { note: `R² ${r.r2.toFixed(5)}, ${r.pts.length} scan rates` }).value('Intercept of the line', r.c0, 'mA/cm²', { note: 'should be near zero' }).value('Roughness factor', e.RF, '', { note: `with C_s = ${p.cs} µF/cm²` }).value('Electrochemically active area (ECSA)', e.ECSA, 'cm²', { note: A ? '' : 'needs the electrode area' });
    R.table('Current at the chosen potential', ['Dataset', 'Scan rate (mV/s)', 'j up (mA/cm²)', 'j down (mA/cm²)', 'Half difference (mA/cm²)'], r.pts.map(q => [q.label, q.v * 1e3, q.ja, q.jc, q.dj])); cycleTable(R, prep);
    const vm = Math.max(...r.pts.map(q => q.v));
    R.figure('C_dl line', { x: { label: 'Scan rate (V/s)' }, y: { label: 'Half difference (mA/cm²)' }, zero: true, series: [{ name: 'measured', slot: 0, line: false, x: r.pts.map(q => q.v), y: r.pts.map(q => q.dj) }, { name: 'line', slot: 1, kind: 'fit', markers: false, line: true, x: [0, vm], y: [r.c0, r.c0 + r.C * vm] }] }, { x: { label: 'Scan rate (V/s)' }, y: { label: 'Residual (mA/cm²)' }, zero: true, series: [{ name: 'measured − line', slot: 0, line: false, x: r.pts.map(q => q.v), y: r.pts.map(q => q.dj - r.c0 - r.C * q.v) }] });
    R.method('C_dl: slope of (j_up − j_down)/2 against the scan rate.', 'Roughness factor = C_dl/C_s; ECSA = roughness factor × electrode area.', 'The real area is only as good as the assumed C_s.');
  },
};

/* ---------- stability, FE ---------- */
const stab = {
  id: 'cat-stab', title: 'Stability, drift', tool: TOOL, kinds: ['timeE', 'timeI'], about: 'Drift of the potential at constant current, or of the current at constant potential.',
  fields: [{ k: 'from', label: 'Line starts after', unit: 'h', type: 'num', min: 0, req: true, def: '0', help: 'Leaves out the first settling.' }],
  run({ data }, p, R) {
    const kinds = new Set(data.map(d => d.kind)); if (kinds.size > 1) refuse('Tick either voltage or current recordings, not both.'); const isE = kinds.has('timeE'), b = isE ? null : basisOf(data, 'y'), f = b === 'A/g' ? 1 : 1e3, u = isE ? 'V' : b === 'A' ? 'mA' : b === 'A/g' ? 'A/g' : 'mA/cm²';
    const c = data.map(d => increasing(d, complete(d, ['t', 'y']))), y = c.map(q => q.y.map(v => (isE ? v : v * f)));
    c.forEach((q, i) => { if (q.t.length < 3) refuse(`${data[i].name}: fewer than 3 usable points.`); if (p.from * 3600 >= 0.9 * (q.t.at(-1) - q.t[0])) refuse(`${data[i].name}: the line would start after 90 % of the test (${((q.t.at(-1) - q.t[0]) / 3600).toPrecision(3)} h).`); });
    const r = stability(c.map((q, i) => ({ x: q.t, y: y[i] })), { kind: isE ? 'E' : 'I', ut: 's', uy: isE ? 'V' : u, from: p.from }); if (r.error) refuse(r.error);
    const k = isE ? 3.6e6 : 3600, U = isE ? 'mV/h' : `${u}/h`;
    R.table('Drift', ['Dataset', 'Duration (h)', `Start (${u})`, `End (${u})`, `Change (${isE ? 'mV' : '%'})`, `Drift (${U})`, 'R²', 'Line from (h)'], r.res.map(({ r: q }, i) => [data[i].name, q.T / 3600, q.y0, q.yEnd, isE ? (q.yEnd - q.y0) * 1e3 : 100 * (q.yEnd / q.y0 - 1), q.rate * k, q.r2, q.from / 3600]), 'Start and end: mean of the first and last 2 % of the points.');
    R.figure('Signal against time', { x: { label: 'Time (h)' }, y: { label: isE ? 'Potential (V)' : `Current (${u})` }, series: r.res.flatMap(({ r: q }, i) => [{ name: data[i].name, slot: data[i].slot, ds: data[i].id, markers: false, x: q.t.map(t => t / 3600), y: q.y, row: c[i].line }, q.fit && { name: `${data[i].name}: line`, slot: data[i].slot, kind: 'fit', markers: false, line: true, dash: '5 3', x: [q.from / 3600, q.T / 3600], y: [q.from, q.T].map(t => q.fit.c + q.fit.m * t) }]) });
    R.method('Drift: straight line through the points after the chosen time.', 'The values are as in the file; no RHE conversion or ohmic correction is applied.');
  },
};
const fe = {
  id: 'cat-fe', title: 'Faradaic efficiency', tool: TOOL, about: 'Share of the charge that went into each measured product.', kinds: null,
  fields: [{ k: 'rows', label: 'Products', type: 'grid', req: true, def: [{ prod: '', n: '', amt: '', q: '' }], cols: [{ k: 'prod', label: 'Product', type: 'text', req: true }, { k: 'n', label: 'n e⁻', type: 'num', pos: true, req: true }, { k: 'amt', label: 'Amount', unit: 'µmol', type: 'num', min: 0, req: true }, { k: 'q', label: 'Charge', unit: 'C', type: 'num', pos: true, req: true }], help: 'The charge is the total charge passed while the product was collected.' }],
  run(_, p, R) {
    const r = faradaicEfficiency(p.rows.map(x => ({ prod: x.prod, n: x.n, amt: x.amt, q: x.q }))), same = new Set(p.rows.map(x => x.q)).size === 1;
    R.table('Faradaic efficiency', ['Product', 'Electrons', 'Amount (µmol)', 'Charge (C)', 'Faradaic efficiency (%)', 'Share of the products (%)'], r.rows.map(x => [x.prod, x.n, x.amt, x.q, x.amt === 0 ? 0 : x.fe, same ? x.share : null]));
    if (same) { R.value('Sum of the products', r.total, '%', { note: r.note }); if (r.total > 102) R.warn('The sum is above 100 %: check the amounts, n or the charge.'); } else R.warn('The products were collected over different charges, so no sum is given.');
    R.method('FE = n·F·amount/charge.');
  },
};
export const CAT = [lsv, cdlWf, stab, fe];

/* ---------- electrolyzer ---------- */
const ui = ecUI(), TYPES = ui.ELY, prods = R => (R ? ui.elyProds(R).map(q => [q[0], q[1]]) : []), sideR = (f, s) => (f.type === 'custom' ? f[`${s}R`] : TYPES[f.type]?.[s]?.[0]);
const RX = dir => Object.entries(ui.RXN).filter(([, r]) => r.dir === dir).map(([k, r]) => [k, r.name]);
const isOwn = f => f.catP === 'custom' || f.anP === 'custom';
const SYSTEM = [{ k: 'type', label: 'Electrolyzer', type: 'select', req: true, def: '', options: Object.entries(TYPES).map(([k, t]) => [k, t.name]) }, { k: 'catR', label: 'Cathode reaction', type: 'select', req: true, def: '', options: RX(-1), show: f => f.type === 'custom' }, { k: 'catP', label: 'Cathode product', type: 'select', req: true, def: '', options: f => prods(sideR(f, 'cat')), show: f => !!sideR(f, 'cat') }, { k: 'anR', label: 'Anode reaction', type: 'select', req: true, def: '', options: RX(1), show: f => f.type === 'custom' }, { k: 'anP', label: 'Anode product', type: 'select', req: true, def: '', options: f => prods(sideR(f, 'an')), show: f => !!sideR(f, 'an') },
  { k: 'target', label: 'Energy counted for', type: 'select', req: true, def: 'cat', options: [['cat', 'the cathode product'], ['an', 'the anode product']] }, { k: 'Erev', label: 'Reversible voltage', unit: 'V', type: 'num', req: true, show: isOwn }, { k: 'n', label: 'Electrons per product', type: 'num', pos: true, req: true, show: isOwn }, { k: 'M', label: 'Molar mass of the product', unit: 'g/mol', type: 'num', pos: true, req: true, show: isOwn },
  { k: 'T', label: 'Cell temperature', unit: '°C', type: 'num', min: -20, max: 1000, req: true }, { k: 'feC', label: 'Faradaic efficiency, cathode', unit: '%', type: 'num', pos: true, max: 100, req: true, help: 'Not measured? 100 % is an assumption; type it only if you accept it.' }, { k: 'feA', label: 'Faradaic efficiency, anode', unit: '%', type: 'num', pos: true, max: 100, req: true }];
function cellOf(p) {
  const z = new Electrolyzer(p.type); if (p.type === 'custom') { z.setReaction('cat', p.catR); z.setReaction('an', p.anR); } z.setProduct('cat', p.catP); z.setProduct('an', p.anP); z.setTarget(p.target);
  z.setTemperature(p.T); if (p.Erev !== null && p.Erev !== undefined) z.setErev(p.Erev); if (p.n) z.setN(p.n); if (p.M) z.setM(p.M); return z.setFE('cat', p.feC).setFE('an', p.feA);
}
const full = {
  id: 'ely-cell', version: 3, form: 'ely', title: 'Full cell: losses, efficiency, energy', tool: TOOL, kinds: ['iv'], meta: ['hfr', 'fe'],
  about: 'Polarization curves of an electrolyzer: losses, energy efficiency, energy per kg of product, production rate, feed conversion, and the saving against a reference cell.',
  fields: [...SYSTEM, { k: 'area', label: 'Active area', unit: 'cm²', type: 'num', pos: true, help: 'Needed when the file holds currents, and for the feed conversion.' }, { k: 'jT', label: 'Compare at j =', unit: 'A/cm²', type: 'nums', pos: true, req: true, def: '' }, { k: 'uT', label: 'and at U =', unit: 'V', type: 'nums', pos: true },
    { k: 'lo', label: 'Kinetic line from', unit: 'A/cm²', type: 'num', pos: true, ph: 'automatic' }, { k: 'hi', label: 'Kinetic line to', unit: 'A/cm²', type: 'num', pos: true, ph: 'automatic', help: 'Automatic: up to 0.1 A/cm² or 10 % of the highest current. The range used is in the result.' },
    { k: 'refK', label: 'Compare with', type: 'select', req: true, def: 'none', options: [['none', 'nothing'], ['const', 'a voltage I give'], ['curve', 'a measured curve']], show: f => !!sideR(f, 'an') && sideR(f, 'an') !== 'OER', help: 'The same cell with oxygen evolution at the anode.' }, { k: 'Uref', label: 'Reference voltage', unit: 'V', type: 'num', pos: true, req: true, show: f => f.refK === 'const' && sideR(f, 'an') !== 'OER' }, { k: 'refC', label: 'Reference curve', type: 'dataset', kinds: ['iv'], req: true, show: f => f.refK === 'curve' && sideR(f, 'an') !== 'OER' },
    { type: 'head', label: 'Feed (for the conversion)' }, { k: 'flowC', label: 'Cathode feed', unit: 'mL/min', type: 'num', pos: true, help: 'Gas: mL/min at 0 °C and 1 atm (sccm).' }, { k: 'concC', label: 'its concentration', unit: 'mol/L', type: 'num', pos: true, help: 'Liquids only.' }, { k: 'flowA', label: 'Anode feed', unit: 'mL/min', type: 'num', pos: true }, { k: 'concA', label: 'its concentration', unit: 'mol/L', type: 'num', pos: true }],
  run({ data, extra }, p, R) {
    const own = p.Erev !== null && p.Erev !== undefined;
    if (p.T > 100 && !own) refuse('The voltages of the tool are for liquid water, up to 100 °C; at this temperature E_rev and E_tn would be wrong. For steam choose the custom product and type the reversible voltage of your cell.');
    if (p.T < 0 && !own) refuse('The voltages of the tool are for liquid water; below 0 °C no phase is stated and E_rev and E_tn are not known here. For a cell below 0 °C choose the custom product and type the reversible voltage of your cell.');
    const z = cellOf(p); if ((p.lo === null) !== (p.hi === null)) refuse('Give both ends of the kinetic line, or none.'); if (p.lo !== null && !(p.hi > p.lo)) refuse('The kinetic line is empty.');
    z.setArea(p.area).setRange(p.lo, p.hi).setTargets({ j: p.jT, U: p.uT || [] }).setFeed('cat', { flow: p.flowC, conc: p.concC }).setFeed('an', { flow: p.flowA, conc: p.concA });
    /* the tool drops the sign of the current */
    const signs = (d, c) => { const up = c.I.filter(i => i > 0).length, dn = c.I.filter(i => i < 0).length; if (up && dn) { const at = c.line.filter((_, i) => (up >= dn ? c.I[i] < 0 : c.I[i] > 0)); refuse(`${d.name}: the current has both signs. One curve must be all electrolysis: leave out line${at.length > 1 ? 's' : ''} ${at.slice(0, 5).join(', ')}${at.length > 5 ? '…' : ''}, or correct the sign.`); } };
    const load = (d, f) => { const c = complete(d, ['E', 'I']); signs(d, c); if (d.basis.I === 'A/g') refuse(`${d.name}: a current or a current per area is needed.`); if (d.basis.I === 'A' && !p.area) refuse('The file holds currents: enter the active area.'); if (c.E.some(u => u < 0) && c.E.some(u => u > 0.05)) R.warn(`${d.name}: the cell voltage changes sign; check the columns.`); return { c, id: z.addCurve({ x: c.I.map(i => i / (d.basis.I === 'A' ? p.area : 1)), y: c.E, hfr: f.hfr ?? null, fe: f.fe ?? null, name: d.name }) }; };
    const ref = p.refK === 'curve' && p.refC ? extra[p.refC] : null, inc = data.filter(d => d !== ref && d.id !== ref?.id), byId = new Map(); if (!inc.length) refuse('Tick at least one curve besides the reference.');
    for (const d of inc) byId.set(load(d, d.m).id, d);
    if (ref) { const h = data.find(d => d.id === ref.id)?.m.hfr ?? null; z.setReference(load(ref, { hfr: h }).id); } else if (p.refK === 'const' && p.Uref) z.setUref(p.Uref).setReference('const');
    const o = z.analyze(); if (o.error) refuse(o.error); for (const x of o.res) if (x.r.error) R.warn(`${x.d.name}: ${x.r.error}.`); if (!o.ok.length) refuse('No curve could be evaluated.');
    const g = o.g, m = o.merits, d = x => byId.get(x.d.id), nm = g.tg.name, water = p.type === 'water' || (sideR(p, 'cat') === 'HER' && p.catP === 'H2' && sideR(p, 'an') === 'OER' && p.anP === 'O2'), warm = p.T !== 25;
    const phase = water ? 'liquid water, gases at 1 bar, standard states' : 'the tool does not state the phases of this pair', eRev = own ? 'given by you; its phase and temperature are your statement' : g.Etn === null && warm ? `value at 25 °C, not corrected to ${p.T} °C; ${phase}` : warm ? `at ${p.T} °C, from 25 °C with constant ΔH and ΔS; ${phase}; for 0 to 100 °C` : `at 25 °C; ${phase}`, eTn = g.Etn === null ? 'not tabulated for this pair' : warm ? `value at 25 °C, used at ${p.T} °C as if ΔH were constant; ${phase}; for 0 to 100 °C` : `at 25 °C; ${phase}`;
    if (!own && g.Etn !== null && warm) R.warn(`E_tn and its efficiency use the 25 °C value at ${p.T} °C, and E_rev assumes the same constant ΔH and ΔS. This is an approximation${water ? ': for liquid water the heat capacities lower E_tn by about 0.16 mV per °C above 25 °C' : ''}.`);
    R.value('Reversible voltage E_rev', g.Erev, 'V', { note: eRev }).value('Thermoneutral voltage E_tn', g.Etn, 'V', { note: eTn }).value('Energy counted for', nm, '', { note: `n = ${g.n}, M = ${g.M} g/mol` });
    for (const x of o.ok) { if (!x.r.hfr) R.warn(`${x.d.name}: no high-frequency resistance: the ohmic loss is contained in the kinetic and transport parts.`); if (!x.r.tafel) R.warn(`${x.d.name}: no kinetic line; the losses are not split.`); else if (x.r.tafel.r2 < 0.98) R.warn(`${x.d.name}: the kinetic line is poor (R² ${x.r.tafel.r2.toFixed(3)}).`); if (x.r.U[0] < g.Erev && g.Erev > 0) R.warn(`${x.d.name}: voltages below E_rev; check temperature, products and units.`); for (const j of p.jT) if (!fin(x.r.Uat(j))) R.warn(`${x.d.name}: ${j} A/cm² lies outside the measured currents.`); }
    if (!own && g.Etn === null && p.T !== 25) R.warn(`E_rev of this pair is known at 25 °C only and is not corrected to ${p.T} °C; the losses and the efficiency on E_rev use the 25 °C value.`);
    if ([p.feC, p.feA].includes(100) && !data.some(q => q.m.fe)) R.warn('Faradaic efficiency 100 % is your statement; energy per kg and efficiencies scale with it.');
    R.table('At the chosen currents', ['Dataset', 'j (A/cm²)', 'U (V)', 'Kinetic loss (V)', 'Ohmic loss (V)', 'Rest (transport) (V)', 'Faradaic efficiency (%)', 'Energy efficiency, E_rev (%)', 'Energy efficiency, E_tn (%)', `Energy (kWh/kg ${nm})`, `${nm} (mmol/(h·cm²))`, 'Saving against the reference (%)', ...m.feeds.filter(s => s.feed.ph !== 'water').map(s => `Conversion of ${s.feed.name} (%)`)],
      o.ok.flatMap(x => p.jT.map(j => { const q = x.r.parts(j), U = x.r.Uat(j); return [x.d.name, j, U, q.kin, q.ohm, q.mt, x.fe * 100, m.effG(U, x.fe), m.effH(U, x.fe), m.kwh(U, x.fe), fin(U) ? m.rate(j, x.fe) : null, m.save(x, j), ...m.feeds.filter(s => s.feed.ph !== 'water').map(s => (fin(U) ? m.spc(x, s, j) : null))]; })), `Efficiency on E_rev: ${eRev}. Efficiency on E_tn: ${eTn}.`);
    if (p.uT.length) R.table('At the chosen voltages', ['Dataset', 'U (V)', 'j (A/cm²)'], o.ok.flatMap(x => p.uT.map(u => [x.d.name, u, x.r.jAt(u)])));
    R.table('Kinetic lines', ['Dataset', 'Slope (mV/decade)', 'R²', 'from (A/cm²)', 'to (A/cm²)', 'Points', 'High-frequency resistance (Ω·cm²)'], o.ok.map(x => [x.d.name, x.r.tafel ? x.r.tafel.b * 1e3 : null, x.r.tafel?.r2, x.r.tafel?.lo, x.r.tafel?.hi, x.r.tafel?.n, x.r.hfr || null]));
    if (o.table.length && o.columns.length) R.table(`All figures of merit at ${o.j1} A/cm²`, ['Dataset', ...o.columns], o.table.map(t => [t.name, ...t.values]), `E_rev: ${eRev}. E_tn: ${eTn}.`);
    for (const x of o.ok) for (const s of m.feeds) { const c = m.spc(x, s, o.j1); if (c > 100) R.warn(`${x.d.name}: the conversion of ${s.feed.name} is above 100 %: the feed cannot supply this current.`); }
    const J = { label: 'j (A/cm²)' };
    R.figure('Polarization', { x: J, y: { label: 'Cell voltage (V)' }, series: [...o.ok.flatMap(x => [{ name: x.d.name, slot: d(x).slot, x: x.r.j, y: x.r.U }, x.r.hfr > 0 && { name: `${x.d.name} without ohmic loss`, slot: d(x).slot, kind: 'fit', markers: false, line: true, dash: '5 3', x: x.r.j, y: x.r.Uf }]), o.ref?.r && { name: `reference: ${o.ref.name}`, slot: 7, x: o.ref.r.j, y: o.ref.r.U }] });
    R.figure('Efficiency and energy', { x: J, y: { label: 'Energy efficiency on E_rev (%)' }, series: o.ok.map(x => ({ name: x.d.name, slot: d(x).slot, x: x.r.j, y: x.r.U.map(u => m.effG(u, x.fe)) })) }, { x: J, y: { label: `kWh/kg ${nm}` }, series: o.ok.map(x => ({ name: x.d.name, slot: d(x).slot, x: x.r.j, y: x.r.U.map(u => m.kwh(u, x.fe)) })) });
    const x = o.ok[0], P = x.r.j.map(j => x.r.parts(j)), up = k => P.map(q => q.Erev + (k > 0 ? q.kin : 0) + (k > 1 ? q.ohm : 0) + (k > 2 ? q.mt : 0));
    if (x.r.tafel) R.figure(`Losses of ${x.d.name}`, { x: J, y: { label: 'Voltage (V)' }, series: ['E_rev', '+ kinetic', '+ ohmic', '+ rest (transport)'].map((n, k) => ({ name: n, slot: k, kind: 'fit', markers: false, line: true, dash: null, x: x.r.j, y: up(k) })) });
    R.method(...o.equations, `E_rev: ${eRev}.`, `E_tn: ${eTn}.`);
  },
};
const dur = {
  id: 'ely-dur', form: 'ely', title: 'Durability', tool: TOOL, kinds: ['timeE'], about: 'Rise of the cell voltage at constant current, and the energy per kg of product at the start and the end.', fields: [...SYSTEM, { k: 'from', label: 'Line starts after', unit: 'h', type: 'num', min: 0, req: true, def: '0' }],
  run({ data }, p, R) {
    const z = cellOf(p), c = data.map(d => increasing(d, complete(d, ['t', 'y']))); c.forEach((q, i) => { if (q.t.length < 3) refuse(`${data[i].name}: fewer than 3 usable points.`); if (p.from * 3600 >= 0.9 * (q.t.at(-1) - q.t[0])) refuse(`${data[i].name}: the line would start after 90 % of the test.`); });
    const o = z.durability(c.map(q => ({ x: q.t, y: q.y })), { ut: 's', uv: 'V', from: p.from }); if (o.error) refuse(o.error);
    const nm = z.config().tg.name; R.table('Durability', ['Dataset', 'Duration (h)', 'Start (V)', 'End (V)', 'Rise (µV/h)', 'R²', `Energy at the start (kWh/kg ${nm})`, `Energy at the end (kWh/kg ${nm})`], o.res.map((x, i) => [data[i].name, x.r.T / 3600, x.r.y0, x.r.yEnd, x.r.rate * 3.6e9, x.r.r2, x.kWhStart, x.kWhEnd]), 'Start and end: mean of the first and last 2 % of the points.');
    R.figure('Cell voltage against time', { x: { label: 'Time (h)' }, y: { label: 'Cell voltage (V)' }, series: o.res.flatMap(({ r }, i) => [{ name: data[i].name, slot: data[i].slot, ds: data[i].id, markers: false, x: r.t.map(t => t / 3600), y: r.y, row: c[i].line }, r.fit && { name: `${data[i].name}: line`, slot: data[i].slot, kind: 'fit', markers: false, line: true, dash: '5 3', x: [r.from / 3600, r.T / 3600], y: [r.from, r.T].map(t => r.fit.c + r.fit.m * t) }]) });
    R.method('Straight line through the voltage after the chosen time.', 'Energy = n·F·U/(M·FE); the faradaic efficiency is taken as constant during the test.');
  },
};
export const ELY = [full, dur];

/* ---------- synthetic data ---------- */
const lines = (head, ...cols) => `${head}\n${cols[0].map((_, i) => cols.map(c => +c[i].toPrecision(9)).join(',')).join('\n')}\n`, seq = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
export function demoCat() {
  const off = rheOffset('agcl_sat', 14), out = [['A', 0.03, 0.05], ['B', 0.06, 0.02]].map(([n, b, j0]) => { const E = seq(300, u => -0.0005 - u * b * 3.7), I = E.map(e => -0.196e-3 * j0 * (10 ** (-e / b) - 1)); return { name: `demo_HER_${n}.csv`, text: lines('E (V vs Ag/AgCl),I (mA)', E.map((e, i) => e - off + I[i] * 5), I.map(i => i * 1e3)), kind: 'iv', meta: { ref: 'agcl_sat', pH: '14', area: '0.196', Ru: '5', comp: '0', load: '0.5' } }; });
  for (const v of [10, 20, 50, 100]) { const E = [...seq(51, u => 0.1 + 0.1 * u), ...seq(51, u => 0.2 - 0.1 * u)]; out.push({ name: `demo_Cdl_${v}mVs.csv`, text: lines('E (V),I (mA)', E, E.map((_, i) => (i < 51 ? 1 : -1) * 2 * (v / 1000) * 0.196)), kind: 'cv', meta: { area: '0.196' } }); }
  const t = seq(200, u => 24 * u); out.push({ name: 'demo_stability.csv', text: lines('time (h),E (V)', t, t.map(h => 1.55 + 0.0008 * h + 0.01 * (1 - Math.exp(-h)))), kind: 'timeE' });
  return out;
}
export function demoEly() {
  const make = (n, b, j0, hfr) => { const j = [0.01, 0.02, 0.05, 0.1, 0.2, 0.4, 0.6, 0.8, 1, 1.25, 1.5, 1.75, 2]; return { name: `demo_PEM_${n}.csv`, text: lines('j (A/cm2),U (V)', j, j.map(x => 1.18225 + b * Math.log10(x / j0) + hfr * x)), kind: 'iv', meta: { hfr: String(hfr) } }; }, t = seq(300, u => 500 * u);
  return [make('A', 0.06, 1e-6, 0.1), make('B', 0.065, 5e-7, 0.12), { name: 'demo_durability.csv', text: lines('time (h),U (V)', t, t.map(h => 1.8 + 2e-5 * h)), kind: 'timeE' }];
}
