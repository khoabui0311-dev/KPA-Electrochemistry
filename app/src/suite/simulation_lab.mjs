// What a simulation says and how far to trust it: field maps, parts of the voltage, a measurement against the model, and
// refinement. Engine: KPA-PZSIM-01, unchanged. Analysis: KPA-PZSIM-02. All results are model predictions, not measurements.
import { PzSim, engineParams } from '../../lib/kpa_pzsim.mjs';
import * as A from '../../lib/kpa_pzsim_analysis.mjs';
import { complete, increasing, refuse } from './workflow.mjs';
import { SIM_LIBRARY_COMMIT } from '../version.mjs';
import { CELL, METHOD, toCase, inputsTable, timesTable, meshLimit, drained, EIGHT, widened } from './simulation.mjs';
import { mapOf, LIMIT } from './fieldmap.mjs';

const TOOL = 'KPA-PZSIM-01, KPA-PZSIM-02', is3 = f => f.geo === '3d', is2 = f => f.geo === '2d', g4 = v => +v.toPrecision(4), big = a => a.reduce((b, v, i) => (Math.abs(v) > Math.abs(a[b]) ? i : b), 0);
const STEPS = { k: 'msteps', label: 'Mechanics time steps per doubling', type: 'num', req: true, int: true, min: 8, max: 128, def: '8', help: '8 is the engine’s own setting. 16, 24, 32… take longer and are closer to the exact consolidation.' };
const GB = b => `${(b / 1e9).toPrecision(2)} GB`, MEMORY = 1.5e9;

/* the counts of a form, and a refusal before a run that cannot fit in the memory of a page */
const countsOf = q => (q.cfg === 'plane' ? [q.nx, q.ny, q.nzp] : [q.dim === '1d' ? 1 : q.nr, q.nz]);
function affordable(q) { const c = A.cost(countsOf(q), { mode: q.cfg === 'plane' ? '3d' : '2d', pnp: q.model === 'pnp' }); if (c.bytes > MEMORY) refuse(`The mesh ${countsOf(q).join(' × ')} needs about ${GB(c.bytes)} of memory; the limit here is ${GB(MEMORY)}. Use fewer cells.`); return c; }
/* one run; steps: mechanics steps per doubling; fine: ion steps this many times finer than the engine's own */
export function solveLab(q, { steps = 8, fine = 1 } = {}, progress = () => {}) {
  if (steps % 8) refuse('Mechanics time steps per doubling must be 8, 16, 24, 32…'); affordable(q);
  const P = engineParams(q), out = {}; if (fine !== 1) P.num = { rampSteps: 12 * fine, grow: 1 + 0.2 / fine }; let share = 0;
  if (steps !== 8) { share = 0.4; for (const f of A.mechanicsSteps(PzSim, P, steps, out)) progress(share * f); if (out.result) P.mechM = out.result; }
  const s = PzSim.create(P); let r; do { r = s.run(120); progress(share + (1 - share) * r.frac); } while (!r.done);
  if (r.failed) refuse(`The simulation stopped: ${r.failed}. Try a smaller load, a longer ramp or a finer mesh.`); return s;
}
const marksOf = q => (q.lkind === 'profile' ? [] : [['end of the first ramp', q.rest0 + q.ramp], ['end of the first hold', q.rest0 + q.ramp + q.hold]]), endOf = s => s.out.t.at(-1);
const stepOf = (s, t) => { if (t > endOf(s) * (1 + 1e-9)) refuse(`The simulation ends at ${g4(endOf(s))} s; nothing can be shown at ${t} s.`); return A.stepAt(s, t); };

/* what every one of these results says about its own accuracy */
export function trust(R, q, s, steps) {
  meshLimit(R, q); const d = A.drainageLayer(s); if (d && d.cells < 5) R.warn(drained(d)); if (steps === 8 && s.needMech && s.out.V.some(v => v)) R.warn(EIGHT); if (q.model === 'pnp') widened(R, s, q);
  const c = A.conservation(s), rows = [['Salt', c.salt.error, 'of the salt at the start', 1e-6]]; if (c.liquid) rows.push(['Liquid', c.liquid.error, 'of the liquid at the start', 1e-6]); if (c.charge) rows.push(['Charge', c.charge.error, 'A', Math.max(1e-13, 2 * c.charge.rounding)]);
  for (const r of rows) if (!(r[1] <= r[3])) R.warn(`${r[0]} is not conserved in this simulation (error ${r[1].toExponential(1)} ${r[2]}): do not use it.`); if (c.strain) rows.push(['Compression, from the flow against the elements', c.strain.error, 'of the largest mean compression', null]);
  if (c.strain?.error > 0.1) R.warn(`The compression of the gel from the flow and from the elements differs by ${g4(100 * c.strain.error)} % of its largest mean: the mesh is too coarse for this load.`);
  R.table('Balances of the simulation', ['Quantity', 'Largest error', 'Relative to', 'Limit'], rows, 'Recomputed from the stored fields, which hold about 7 digits. The last row compares two discretisations and has no limit; it shrinks when mesh and time steps are refined together.');
  R.table('Mesh and steps', ['Cells', 'Unknowns', 'Time steps', 'Most Newton steps', 'Mechanics steps per doubling', 'Cells in the layer drained during a ramp'], [[countsOf(q).filter((v, i) => v > 1 || i).join(' × '), A.cost(countsOf(q), { mode: q.cfg === 'plane' ? '3d' : '2d', pnp: q.model === 'pnp' }).unknowns, s.out.t.length - 1, c.newton.most, s.needMech ? steps : null, d ? d.cells : null]]);
}

/* ---------- field maps ---------- */
const Q = { p: ['pressure of the liquid', true], psi: ['electric potential', true], cp: ['cation concentration'], cm: ['anion concentration'], dcp: ['cation concentration, change'], dcm: ['anion concentration, change'], phi: ['liquid fraction'], dphi: ['liquid fraction, change'], w: ['flow of the liquid'], ic: ['current carried by the liquid'], rho: ['space charge (resolved double layers)'] };
/* the layer of cells a section goes through, in the unit of the axes */
const inMm = (m, view) => (m.at ? { ...m, plane: `${view === 'xz' ? 'y' : 'z'} from ${g4(m.at.from * 1e3)} to ${g4(m.at.to * 1e3)} mm` } : m);
/* where the press and the electrodes are, in metres along the horizontal axis of a view */
function marksOn(q, view, at) {
  const mm = v => v / 1e3, m = [];
  if (view === 'rz') { m.push({ side: 'top', from: 0, to: mm(q.a), label: 'press' }, { side: 'bottom', from: 0, to: mm(Math.min(q.reb, q.R)), label: 'bottom electrode' }); }
  if (view === 'xz') { const y = at / 1e3, r = mm(q.a); if (y < r) { const d = Math.sqrt(r * r - y * y); m.push({ side: 'top', from: mm(q.xp) - d, to: mm(q.xp) + d, label: 'press' }); } if (q.etype === 'pads') m.push({ side: 'bottom', from: 0, to: mm(q.padl), label: 'reference pad' }, { side: 'bottom', from: mm(q.slen - q.padl), to: mm(q.slen), label: 'floating pad' }); }
  return m;
}
const maps = {
  id: 'sim-map', form: 'sim', title: 'Field maps', tool: TOOL, kinds: null, simulated: true, verb: 'Simulate', about: 'Pressure, potential and concentrations inside the gel, on the cells of the solver. Every rectangle is one cell; nothing is smoothed.',
  fields: [{ type: 'head', label: 'Maps of' }, ...Object.entries(Q).map(([k, [label, def]]) => ({ k: `q_${k}`, label: label[0].toUpperCase() + label.slice(1), type: 'bool', def: !!def })), { k: 'mapT', label: 'At times', unit: 's', type: 'nums', min: 0, req: true, ph: 'e.g. 5.3 65' },
    { k: 'view', label: 'Section', type: 'select', req: true, def: 'xz', options: [['xz', 'along the strip, from the side'], ['xy', 'seen from above']], show: is3 }, { k: 'mapY', label: 'Distance from the middle of the width', unit: 'mm', type: 'num', min: 0, req: true, def: '0', show: f => is3(f) && f.view !== 'xy' }, { k: 'mapZ', label: 'Height above the bottom', unit: 'mm', type: 'num', min: 0, req: true, def: '0', show: f => is3(f) && f.view === 'xy' },
    { k: 'kymo', label: 'Also over the whole time', type: 'bool', help: '1D: the thickness; 2D: the axis; 3D: the bottom of the middle line.' }, { k: 'scale', label: 'Colour scale', type: 'select', req: true, def: 'own', options: [['own', 'each map its own'], ['shown', 'the same for all shown times'], ['run', 'the whole simulation']] }, STEPS, ...CELL],
  run({ extra, progress }, p, R) {
    const q = toCase(p, extra), want = Object.keys(Q).filter(k => p[`q_${k}`]); if (!want.length) refuse('Tick at least one quantity to map.');
    const s = solveLab(q, { steps: p.msteps }, progress), mode = p.geo, view = mode === '1d' ? 'axis' : mode === '2d' ? 'rz' : p.view, at = view === 'xz' ? p.mapY : view === 'xy' ? p.mapZ : null; for (const k of want) { const why = A.fieldProblem(s, k); if (why) refuse(`${Q[k][0][0].toUpperCase()}${Q[k][0].slice(1)}: ${why}.`); }
    if (at !== null && at > (view === 'xz' ? q.swid / 2 : q.L)) refuse(`The section lies outside the strip: 0 to ${view === 'xz' ? q.swid / 2 : q.L} mm.`);
    const steps = [...new Set(p.mapT.map(t => stepOf(s, t)))]; if (steps.length < p.mapT.length) R.warn('Some of the times fall on the same step of the simulation and are shown once.');
    const n = want.length * (steps.length + !!p.kymo), cells = want.length * (steps.length * (view === 'xz' ? q.nx * q.nzp : view === 'xy' ? q.nx * q.ny : s.G.N) + (p.kymo ? (mode === '3d' ? q.nx : q.nz) * (s.out.t.length - 1) : 0)); if (n > LIMIT.maps || cells > LIMIT.cells) refuse(`${n} maps with ${cells} cells are too many for one result (at most ${LIMIT.maps} maps, ${LIMIT.cells} cells). Choose fewer times or quantities.`);
    const rows = []; for (const k of want) {
      const sec = steps.map(i => inMm(A.section(s, i, k, view, at === null ? null : at / 1e3), view)), lohi = a => ({ lo: Math.min(...a.map(m => m.min)), hi: Math.max(...a.map(m => m.max)) }), run = p.scale === 'run' ? A.runRange(s, k) : null;
      const scaleOf = m => (p.scale === 'run' ? { lo: run.min, hi: run.max, from: 'the whole simulation, all cells' } : p.scale === 'shown' ? { ...lohi(sec), from: 'all maps of this quantity shown' } : { ...lohi([m]), from: 'this map' });
      for (const m of sec) { R.map(mapOf(m, { title: `${m.name}, ${g4(m.t)} s`, scale: scaleOf(m), marks: marksOn(q, view, at) })); rows.push([m.name, m.unit === '1' ? '' : m.unit, m.t, m.min, m.max, m.V * 1e3, m.q / 1e3]); }
      if (p.kymo) { const y = A.kymograph(s, k), v = Array.from(y.values); y.min = v.reduce((a, b) => Math.min(a, b)); y.max = v.reduce((a, b) => Math.max(a, b)); y.mesh = sec[0].mesh; R.map(mapOf(y, { title: `${y.name} over time`, scale: p.scale === 'run' ? scaleOf() : { lo: y.min, hi: y.max, from: 'this map' } })); }
    }
    R.table('Lowest and highest value of each map', ['Quantity', 'Unit', 'Time (s)', 'Lowest', 'Highest', 'Voltage of the cell (mV)', 'Load (kPa)'], rows, `Section: ${inMm(A.section(s, steps[0], want[0], view, at === null ? null : at / 1e3), view).plane}.`);
    const V = s.out.V.map(v => v * 1e3), i = big(V); R.value('Largest voltage', V[i], 'mV', { note: `simulated, at ${g4(s.out.t[i])} s` }); trust(R, q, s, p.msteps); timesTable(R, q); inputsTable(R, p);
    R.method(...METHOD, 'Each value belongs to one cell of the solver and is drawn over that cell. Between two stored steps the nearest one is shown, with its own time.', mode === '2d' ? 'The gel is a disc: the map shows the half section from the axis to the edge.' : '');
  },
};

/* ---------- parts of the voltage ---------- */
const split = {
  id: 'sim-split', form: 'sim', title: 'Parts of the voltage', tool: TOOL, kinds: null, simulated: true, verb: 'Simulate', about: 'Two answers to "which mechanism makes the voltage": the same cell without a mechanism, and the potential added up along a path through the gel.',
  fields: [{ type: 'head', label: 'Repeat the simulation without' }, ...Object.entries(A.MECHANISMS).map(([k, m]) => ({ k: `x_${k}`, label: m.name, type: 'bool' })), { type: 'head', label: 'Along a path' }, { k: 'path', label: 'Path', type: 'select', req: true, def: 'none', options: f => [['none', 'do not split along a path'], ...(is3(f) ? [['line', 'pad to pad, place given below']] : is2(f) ? [['mean', 'mean over all vertical paths'], ['line', 'one vertical path']] : [['line', 'across the layer']])] },
    { k: 'pr', label: 'Radius of the path', unit: 'mm', type: 'num', min: 0, req: true, show: f => is2(f) && f.path === 'line' }, { k: 'px0', label: 'Start, from the left end', unit: 'mm', type: 'num', min: 0, req: true, show: f => is3(f) && f.path === 'line' }, { k: 'px1', label: 'End, from the left end', unit: 'mm', type: 'num', min: 0, req: true, show: f => is3(f) && f.path === 'line' }, { k: 'py', label: 'Distance from the middle of the width', unit: 'mm', type: 'num', min: 0, req: true, show: f => is3(f) && f.path === 'line' }, { k: 'pz', label: 'Height above the bottom', unit: 'mm', type: 'num', min: 0, req: true, show: f => is3(f) && f.path === 'line' }, STEPS, ...CELL],
  run({ extra, progress }, p, R) {
    const q = toCase(p, extra), keys = Object.keys(A.MECHANISMS).filter(k => p[`x_${k}`]), can = A.mechanismsOf(q); if (!keys.length && p.path === 'none') refuse('Tick a mechanism to leave out, or choose a path.');
    for (const k of keys) { const m = can.find(x => x.key === k); if (m.why) refuse(`${m.name}: ${m.why}.`); } if (p.path !== 'none' && q.model === 'pnp') refuse('The split along a path needs thin double layers: inside resolved ones diffusion and conduction cancel, and neither is a part of the voltage.');
    const total = 1 + keys.length + (keys.length > 1), prog = i => f => progress((i + f) / total), go = (c, i) => solveLab(c, { steps: p.msteps }, prog(i)), s = go(q, 0), t = s.out.t, mV = a => Array.from(a, v => v * 1e3), V = mV(s.out.V), ip = big(V), at = [...marksOf(q).map(([name, x]) => [name, stepOf(s, x)]), ['largest voltage', ip]];
    R.value('Largest voltage', V[ip], 'mV', { note: `simulated, at ${g4(t[ip])} s` }); const cur = (name, y, slot, more = {}) => ({ name, slot, kind: 'simulated', markers: false, line: true, x: t, y, ...more }), X = { label: 'Time (s)' }, Y = { label: 'Voltage (mV)' };
    if (keys.length) {
      const runs = Object.fromEntries(keys.map((k, i) => [k, go(A.without(q, [k]), i + 1).out])), none = keys.length > 1 ? go(A.without(q, keys), total - 1).out : runs[keys[0]], z = A.splitResult(s.out, runs, none), err = z.V.reduce((m, v, i) => Math.max(m, Math.abs(v - z.parts.reduce((a, x) => a + x.V[i], 0) - z.remainder[i])), 0) * 1e3;
      R.figure('With and without each mechanism', { x: X, y: Y, zero: true, series: [cur('all mechanisms', V, 0, { color: '#191919' }), ...z.parts.map((x, i) => cur(`difference made by: ${x.name.toLowerCase()}`, mV(x.V), i + 1)), cur('remainder', mV(z.remainder), 4, { dash: '5 3' })] });
      for (const x of z.parts) R.value(`Difference made by: ${x.name.toLowerCase()}`, x.V[ip] * 1e3, 'mV', { note: 'at the largest voltage' }); R.value('Remainder', z.remainder[ip] * 1e3, 'mV', { note: 'at the largest voltage; not explained by the differences' });
      R.table('Differences', ['At', 'Time (s)', 'Voltage (mV)', ...z.parts.map(x => `${x.name} (mV)`), 'Remainder (mV)', 'Of this: interaction (mV)', 'Of this: left without all of them (mV)'], at.map(([name, i]) => [name, t[i], V[i], ...z.parts.map(x => x.V[i] * 1e3), z.remainder[i] * 1e3, z.interaction[i] * 1e3, (z.remainder[i] - z.interaction[i]) * 1e3]), 'Difference: voltage of the full model minus the voltage of the same cell without that mechanism. Differences and remainder add up to the voltage.');
      if (err > 1e-9 * Math.abs(V[ip])) refuse('The differences and the remainder do not add up to the voltage.'); R.warn('A difference is not a share: mechanisms act on each other, so the differences need not add up to the voltage. The remainder is shown.'); if (keys.includes('conv')) R.warn(`Without convection: ${A.MECHANISMS.conv.note}. The difference therefore contains more than the streaming potential.`);
      R.method('Leave-one-out: the simulation is repeated without the ticked mechanism, everything else unchanged.');
    }
    if (p.path !== 'none') {
      const where = p.geo === '1d' ? {} : p.geo === '2d' ? { r: p.pr / 1e3 } : { xRef: p.px0 / 1e3, xFloat: p.px1 / 1e3, y: p.py / 1e3, z: p.pz / 1e3 }, mean = p.path === 'mean'; let path = null; if (!mean) try { path = A.electrodePath(s, where); } catch (e) { refuse(`Path: ${e.message}.`); }
      let all; try { all = t.map((_, i) => (i ? (mean ? A.meanTerms(s, i) : A.pathTerms(s, i, path)) : { terms: Object.fromEntries(Object.keys(A.TERMS).map(k => [k, 0])), closure: 0 })); } catch (e) { refuse(`Path: ${e.message}.`); }
      const T = Object.entries(A.TERMS), worst = all.reduce((m, x) => Math.max(m, Math.abs(x.closure)), 0), names = T.filter(([k]) => all.some(x => Math.abs(x.terms[k]) * 1e3 > 1e-3 * Math.abs(V[ip]))), label = mean ? 'mean over all vertical paths, weighted by area' : path.label;
      if (worst > 1e-9 + 1e-5 * Math.abs(V[ip]) / 1e3) refuse(`The terms along the path miss the voltage by ${worst.toExponential(1)} V.`);
      R.figure('The voltage along the path', { x: X, y: Y, zero: true, series: [cur('voltage', V, 0, { color: '#191919' }), ...names.map(([k, name]) => cur(name, all.map(x => x.terms[k] * 1e3), T.findIndex(z => z[0] === k) + 1))] });
      R.table('Terms along the path', ['At', 'Time (s)', 'Voltage (mV)', ...T.map(([, name]) => `${name} (mV)`), 'Sum minus voltage (mV)'], at.map(([name, i]) => [name, t[i], V[i], ...T.map(([k]) => all[i].terms[k] * 1e3), all[i].closure * 1e3]), `Path: ${label}.${T.length > names.length ? ` Terms below 0.1 % of the largest voltage are in this table only.` : ''}`);
      for (const [k, name] of names) R.value(name, all[ip].terms[k] * 1e3, 'mV', { of: 'path', note: 'at the largest voltage' }); if (!(mean || path.unique)) R.warn('The sum is the same for every path between the electrodes, the terms are not: they belong to the path chosen here.'); if (mean) R.warn('The terms are means over all vertical paths. A single path can have very different terms.');
      R.method('Along a path: the potential difference of every pair of neighbouring cells is split into flow, diffusion, pressure and current exactly as the solver’s own ion flux is, and added up.');
    }
    trust(R, q, s, p.msteps); inputsTable(R, p); R.method(...METHOD);
  },
};

/* ---------- a measurement against the simulation ---------- */
const WEIGHT = Object.entries(A.WEIGHTS), choice = (k, label, options, more = {}) => ({ k, label, type: 'select', req: true, options, ...more });
const score = {
  id: 'sim-score', form: 'sim', title: 'Measurement against model', tool: TOOL, kinds: ['piezo', 'timeE'], max: 1, simulated: true, compares: true, verb: 'Simulate and compare', about: 'How far a recorded voltage is from the simulated one. You choose how they are laid over each other; nothing is chosen for you and no input of the model is adjusted.',
  fields: [{ type: 'head', label: 'Comparison' }, { k: 's_shift', label: 'Time added to the recording', unit: 's', type: 'num', req: true, help: 'Puts it on the clock of the simulated load.' }, { k: 's_from', label: 'Compare from', unit: 's', type: 'num', min: 0, req: true }, { k: 's_to', label: 'Compare to', unit: 's', type: 'num', min: 0, req: true, help: 'On the clock of the simulation.' },
    choice('s_w', 'Weights', [['points', 'every point counts the same'], ['time', 'every second counts the same']]), choice('s_align', 'Zero of the recording', [['none', 'as recorded'], ['value', 'take off a rest voltage I know'], ['at', 'take off its value at a time'], ['fit', 'fit the offset']]), { k: 's_value', label: 'Rest voltage', unit: 'mV', type: 'num', req: true, show: f => f.s_align === 'value' }, { k: 's_at', label: 'Time of the zero', unit: 's', type: 'num', req: true, show: f => f.s_align === 'at', help: 'On the clock of the simulation.' },
    choice('s_scale', 'Factor on the simulation', [['no', 'none: absolute values are compared'], ['yes', 'fit one factor: only the shape is compared']]), STEPS, ...CELL],
  run({ data, extra, progress }, p, R) {
    const d = data[0], c = increasing(d, complete(d, ['t', d.kind === 'piezo' ? 'V' : 'y'])), meas = { t: c.t, V: c.V || c.y }, q = toCase(p, extra); if (!(p.s_to > p.s_from)) refuse('"Compare to" must be later than "Compare from".');
    const s = solveLab(q, { steps: p.msteps }, progress), o = s.out; let z; try { z = A.score(o, meas, { shift: p.s_shift, window: [p.s_from, p.s_to], weights: p.s_w, align: p.s_align, scale: p.s_scale === 'yes', ...(p.s_align === 'value' ? { value: p.s_value / 1e3 } : {}), ...(p.s_align === 'at' ? { at: p.s_at } : {}) }); } catch (e) { refuse(`Not compared: ${e.message}.`); }
    const mV = a => Array.from(a, v => v * 1e3), span = z.span * 1e3, row = c.line.filter((_, i) => c.t[i] + p.s_shift >= p.s_from && c.t[i] + p.s_shift <= p.s_to);
    R.value('Residual (rms)', z.rms * 1e3, 'mV', { note: span > 0 ? `${g4(100 * z.rms * 1e3 / span)} % of the measured range in the window (${g4(span)} mV)` : '' }).value('Mean residual', z.bias * 1e3, 'mV', { note: 'measured minus simulated' }).value('Largest residual', z.worst.V * 1e3, 'mV', { note: `at ${g4(z.worst.t)} s` }).value('Points compared', z.n, '', { note: `of ${meas.t.length} in the recording` });
    R.value('R²', z.R2, '', { note: 'negative: the model is worse than a constant' }).value('Correlation r', z.r, '', { note: 'shape only' }).value('Taken off the recording', z.offset * 1e3, 'mV', { note: p.s_align === 'fit' ? 'fitted' : p.s_align === 'none' ? 'nothing' : 'chosen by you' }).value('Factor on the simulation', z.k, '', { note: p.s_scale === 'yes' ? 'fitted' : 'none' });
    R.figure('Measured and simulated', { x: { label: 'Time (s)' }, y: { label: 'Voltage (mV)' }, series: [{ name: `${d.name} (measured)`, slot: d.slot, ds: d.id, line: false, x: z.t, y: mV(z.measured), row }, { name: z.k === 1 ? 'simulated' : 'simulated, times the fitted factor', slot: 1, color: '#444444', kind: 'simulated', markers: false, line: true, x: o.t, y: o.V.map(v => v * z.k * 1e3) }] }, { x: { label: 'Time (s)' }, y: { label: 'Measured − simulated (mV)' }, zero: true, series: [{ name: 'residual', slot: d.slot, ds: d.id, markers: false, x: z.t, y: mV(z.residual), row }] });
    const t0 = q.lkind === 'profile' ? s.prog.phases[0].t1 : q.rest0, u = A.compareOriginal(o, meas, { shift: p.s_shift, t0 }); if (u) R.table('The same comparison as in the original program', ['Scale that fits best', 'Rms at that scale (mV)', 'Rms without scale (mV)', 'Correlation', 'Simulated peak (mV)', 'Measured peak (mV)', 'Steps used'], [[u.k, u.rms * 1e3, u.rmsRaw * 1e3, u.r, u.pkS * 1e3, u.pkM * 1e3, u.n]], `Zero at ${g4(t0)} s, the whole overlap, every step of the simulation counted once. The steps crowd into the ramps, so these numbers weigh the ramps most. Your window and weights are not used here.`);
    if (z.n <= 2000) R.table('Residuals', ['Line', 'Time (s)', 'Measured (mV)', 'Simulated (mV)', 'Residual (mV)', 'Weight'], row.map((l, i) => [l, z.t[i], z.measured[i] * 1e3, z.simulated[i] * 1e3, z.residual[i] * 1e3, z.w[i]]), 'Measured: shifted in time and the zero taken off. The recording itself is not changed.'); else R.warn(`${z.n} points were compared; the table of single residuals is written up to 2000 points only.`);
    if (z.fitted) R.warn(`${p.s_align === 'fit' ? 'The offset' : ''}${z.fitted > 1 ? ' and the factor were' : p.s_align === 'fit' ? ' was' : 'The factor was'} fitted to this recording: the residual is smaller than for a prediction.`); if (p.s_scale === 'yes') R.warn('With a fitted factor the absolute size of the voltage is not tested.');
    R.warn('A small residual does not prove the model: other mechanisms can give the same curve.'); trust(R, q, s, p.msteps); inputsTable(R, p); R.method(...METHOD, `Residual: measured minus simulated at the measured times; ${WEIGHT.find(w => w[0] === p.s_w)[1]}. The simulation is read between its steps by a straight line.`, 'No input of the model was adjusted.');
  },
};

/* ---------- refinement ---------- */
const VARY = { mesh: ['the mesh', 'cells'], ion: ['the time steps of the ions', 'ion time steps'], mech: ['the time steps of the mechanics', 'mechanics time steps'], all: ['mesh and all time steps together', 'everything'] };
export function refined(q, what, f) {
  const c = { ...q }, mul = k => { const v = q[k] * f; if (Math.abs(v - Math.round(v)) > 1e-9) refuse(`${f} times ${q[k]} cells is not a whole number. Choose cells and factors that fit, e.g. ${q.cfg === 'plane' ? '20 × 4 × 2 with 1 1.5 2' : '10 × 4 with 1 1.5 2 3'}.`); c[k] = Math.round(v); };
  if (what === 'mesh' || what === 'all') (q.cfg === 'plane' ? ['nx', 'ny', 'nzp'] : q.dim === '1d' ? ['nz'] : ['nr', 'nz']).forEach(mul);
  const time = what !== 'mesh'; if (time && !Number.isInteger(f)) refuse(`Time steps are refined by whole numbers, e.g. 1 2 3 4 (got ${f}).`); return { q: c, fine: what === 'ion' || what === 'all' ? f : 1, mul: what === 'mech' || what === 'all' ? f : 1 };
}
const conv = {
  id: 'sim-conv', form: 'sim', title: 'Mesh and time steps', tool: TOOL, kinds: null, simulated: true, verb: 'Run the study', about: 'Repeats the simulation on finer meshes and time steps and shows whether the voltage settles. It says nothing on whether the model describes your gel.',
  fields: [{ type: 'head', label: 'Refine' }, ...Object.entries(VARY).map(([k, [label]]) => ({ k: `v_${k}`, label: label[0].toUpperCase() + label.slice(1), type: 'bool' })), { k: 'factors', label: 'Times finer', type: 'nums', min: 1, max: 16, req: true, ph: 'e.g. 1 2 3 4', help: 'At least three, from coarse to fine; four to see whether the trend is steady. For meshes 1 1.5 2 is possible if all cell counts stay whole.' }, { k: 'convT', label: 'Voltage at times', unit: 's', type: 'nums', min: 0, ph: 'end of first ramp, end of first hold' }, STEPS, ...CELL],
  run({ extra, progress }, p, R) {
    const q = toCase(p, extra), what = Object.keys(VARY).filter(k => p[`v_${k}`]), F = p.factors; if (!what.length) refuse('Tick what is refined.'); if (F.length < 3) refuse('Enter at least three factors: one refinement cannot show that a number settles.'); if (F.some((f, i) => i && f <= F[i - 1])) refuse('The factors must increase, from coarse to fine.'); if (p.msteps % 8) refuse('Mechanics time steps per doubling must be 8, 16, 24, 32…');
    const jobs = new Map(), plan = what.map(w => [w, F.map(f => { const c = refined(q, w, f), steps = p.msteps * c.mul; if (steps > 128) refuse(`${steps} mechanics time steps per doubling are too many (at most 128).`); const key = JSON.stringify([countsOf(c.q), c.fine, steps]), cost = affordable(c.q); if (!jobs.has(key)) jobs.set(key, { ...c, steps, cost, work: cost.flopsPerFactor * c.fine + cost.cells * steps * 1e3 }); return key; })]);
    if (jobs.size > 16) refuse(`${jobs.size} simulations are too many for one study (at most 16).`); const list = [...jobs.values()].sort((a, b) => a.work - b.work), sum = list.reduce((a, j) => a + j.work, 0); let done = 0;
    const want = p.convT.length ? p.convT.map(t => [`at ${g4(t)} s`, t]) : marksOf(q); if (!want.length) refuse('Enter the times at which the voltage is compared.');
    for (const j of list) { const t0 = Date.now(), s = solveLab(j.q, { steps: j.steps, fine: j.fine }, f => progress((done + f * j.work) / sum)); done += j.work; j.V = want.map(([, t]) => { const i = stepOf(s, t); return Math.abs(s.out.t[i] - t) < 1e-6 * Math.max(1, t) ? s.out.V[i] * 1e3 : A.interpolate(s.out.t, s.out.V, t) * 1e3; }); j.s = Date.now() - t0; j.n = s.out.t.length - 1; j.peak = s.out.V[big(s.out.V)] * 1e3; j.balance = A.conservation(s); if (j === list.at(-1)) j.sim = s; }
    const verdicts = [], names = [...want.map(w => `Voltage, ${w[0]}`), 'Largest voltage'], valueOf = (j, i) => (i < want.length ? j.V[i] : j.peak);
    for (const [w, keys] of plan) { const J = keys.map(k => jobs.get(k)); names.forEach((name, i) => { const v = J.map(j => valueOf(j, i)), z = A.refinement(v, F.map(f => 1 / f)); verdicts.push([VARY[w][0], name, z.text, v.at(-1), z.changes.at(-1), z.order, z.extrapolated, z.band]); });
      R.table(`Refining ${VARY[w][0]}`, ['Times finer', 'Cells', 'Time steps', 'Mechanics steps per doubling', ...names.map(x => `${x} (mV)`), 'Salt balance', 'Calculation time (s)', 'Memory, estimated (MB)'], J.map((j, i) => [F[i], countsOf(j.q).filter((x, k) => x > 1 || k).join(' × '), j.n, j.steps, ...names.map((_, k) => valueOf(j, k)), j.balance.salt.error, j.s / 1000, j.cost.bytes / 1e6])); }
    R.table('What the study shows', ['Refined', 'Quantity', 'Reading', 'Finest (mV)', 'Last change (mV)', 'Observed order', 'Extrapolated (mV)', 'Estimated band (mV)'], verdicts, 'Band: 1.25 times the distance to the extrapolated value. It is an estimate from these runs, not a bound of the error.');
    R.figure('Voltage against refinement', ...names.map((name, i) => ({ x: { label: 'Relative step (1 / times finer)' }, y: { label: `${name} (mV)` }, series: plan.map(([w, keys], k) => ({ name: VARY[w][1], slot: k, kind: 'simulated', line: true, markers: true, x: F.map(f => 1 / f), y: keys.map(key => valueOf(jobs.get(key), i)) })) })));
    if (verdicts.some(v => v.at(-1) !== A.CONVERGENCE.steady && v.at(-1) !== A.CONVERGENCE.noise)) R.warn('Not every number settles at a steady rate in this study. Read the table: such a voltage has no known error.'); if (!what.includes('all')) R.warn('Mesh and time steps were not refined together. At an electrode that lets liquid out, a finer mesh alone can settle at a wrong value: the qualification found up to 1 %.');
    R.warn('A steady trend is consistent with convergence but does not prove it, and it says nothing on real gels.'); meshLimit(R, q); trust(R, list.at(-1).q, list.at(-1).sim, list.at(-1).steps); inputsTable(R, p);
    R.method(...METHOD, 'Order from the last three levels; "steady" needs at least four levels whose orders agree within 0.5.', 'Ion time steps: 12 per ramp times the factor, growing by 0.2 / factor per step in the holds. Mechanics: steps per doubling times the factor.');
  },
};
/* choices for the example data: visible in the form like any other input */
export const demoLabForm = { mapT: '96 1296', kymo: true, x_conv: true, x_baro: true, path: 'line', s_shift: '0', s_from: '80', s_to: '2800', s_w: 'time', s_align: 'none', s_scale: 'no', v_mesh: true, factors: '1 2 3' };
export const LAB = [maps, split, score, conv].map(w => ({ ...w, library: SIM_LIBRARY_COMMIT }));
