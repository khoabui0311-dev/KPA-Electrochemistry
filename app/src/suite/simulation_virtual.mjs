// A virtual experiment: the same gel cell pressed several times, with only one thing changed from run to run.
// Engine: KPA-PZSIM-01, unchanged. All results are model predictions, not measurements.
import * as A from '../../lib/kpa_pzsim_analysis.mjs';
import { scalesOf } from '../../lib/kpa_pzsim.mjs';
import { refuse } from './workflow.mjs';
import { SIM_LIBRARY_COMMIT } from '../version.mjs';
import { CELL, METHOD, toCase, inputsTable, unresolved } from './simulation.mjs';
import { solveLab, trust } from './simulation_lab.mjs';
import { sceneOf } from './scene.mjs';

const TOOL = 'KPA-PZSIM-01, KPA-PZSIM-02', g3 = v => +v.toPrecision(3);
/* key: [name, unit, first values, how to change it in the lab] */
export const FACTORS = {
  rest: ['Rest between presses', 's', '5 30 60 300 1200', 'Only the waiting time changes; press in random order.'], hold: ['Hold', 's', '10 30 120 600', 'Only the time under load changes.'], ramp: ['Time of a press', 's', '0.2 0.5 2 5', 'Only the speed of the press changes.'], level: ['Stress', 'kPa', '5 10 20', 'Record the force: a displacement gives another stress in each gel.'],
  kap: ['Permeability κ', 'm²', '1e-17 3e-17 1e-16 3e-16 1e-15', 'More polymer or crosslinker usually lowers κ, but changes E and D as well: measure all three for each gel.'], E: ['Young’s modulus', 'kPa', '50 100 200', 'More crosslinker usually raises E, but changes κ as well.'], eta: ['Viscosity of the liquid', 'Pa·s', '0.02 0.05 0.2', 'Temperature or water content change it, together with D.'],
  dp: ['Diffusion coefficient, cation', 'µm²/s', '5 10 20 40', 'Another cation also has another size.'], dm: ['Diffusion coefficient, anion', 'µm²/s', '5 10 20 40', 'Another anion also has another size.'], c0: ['Salt in the liquid', 'mol/L', '0.3 1 3', 'It also changes the viscosity.'], L: ['Gel thickness', 'mm', '0.5 1 2', 'In this model the times of the processes inside the gel grow with a length squared and that of an electrode does not. In a real gel both can act at once: one change does not name the cause.'],
  cdl: ['Double-layer capacitance', 'µF/cm²', '5 10 20', 'Change the electrode; impedance gives the value.'], rp: ['Leak resistance of the electrode', 'Ω·cm²', '1e4 1e5 1e6', 'Change the electrode material; impedance gives the value.'],
};
/* the same choices as questions */
const ASK = { none: 'What happens when I press the gel?', rest: 'How long must the gel rest?', hold: 'What if I hold it longer?', ramp: 'What if I press faster or slower?', level: 'What if I press harder?', kap: 'What if liquid flows more easily in the gel?', E: 'What if the gel is stiffer?', L: 'What if the gel is thicker?', eta: 'What if the liquid is more viscous?', dp: 'What if the positive ions move faster?', dm: 'What if the negative ions move faster?', c0: 'What if there is more salt?', cdl: 'What if the electrode stores more charge?', rp: 'What if the electrode leaks less?' };
/* the few inputs that are shown first, in plain words; the names in brackets are those of the other calculations */
const PLAIN = { L: ['Thickness of the gel'], E: ['Stiffness (Young’s modulus)', 'Higher: stiffer.'], kap: ['How easily liquid flows (permeability κ)', 'Lower: a tighter network. 1e-17 is slow, 1e-15 is fast.'], levels: ['How hard you press (stress)'], hold: ['How long you hold'], rest: ['How long it rests after'] };
const FORM = CELL.map(f => (PLAIN[f.k] ? { ...f, label: PLAIN[f.k][0], ...(PLAIN[f.k][1] ? { help: PLAIN[f.k][1] } : {}), ...(f.k === 'levels' ? { def: '10' } : {}) } : f));
const LISTED = 'levels', KEYS = Object.keys(FACTORS);
/* what is read from one run, in mV; ratio of release to press as measured in a recording */
export function readRun(q, s, n) {
  const C = 2 * q.ramp + q.hold + q.rest, V = t => A.interpolate(s.out.t, s.out.V, t) * 1e3, rows = [];
  for (let i = 0; i < n; i++) { const a = q.rest0 + i * C, b = a + q.ramp + q.hold, V0 = V(a); let peak = V(a + q.ramp) - V0; s.out.t.forEach((t, j) => { if (t > a && t <= b * (1 + 1e-12)) { const d = s.out.V[j] * 1e3 - V0; if (Math.abs(d) > Math.abs(peak)) peak = d; } }); const end = V(b) - V0; rows.push({ a, V0, peak, end, back: V(b + q.ramp) - V(b) }); }
  return rows;
}
/* how a number changes over the runs, in words */
export function changeOf(v, floor) {
  const a = v.map(Math.abs), lo = Math.min(...a), hi = Math.max(...a); if (!(hi > floor)) return 'about zero in every run'; if (v.some(x => x > floor) && v.some(x => x < -floor)) return 'changes its sign'; if (hi < 1.1 * lo) return 'hardly changes (less than 10 %)';
  const up = v.every((x, i) => !i || Math.abs(x) >= Math.abs(v[i - 1])), down = v.every((x, i) => !i || Math.abs(x) <= Math.abs(v[i - 1])), by = lo > floor ? `${g3(hi / lo)} times` : 'from about zero'; return up ? `grows, ${by}` : down ? (lo > floor ? `falls, ${by}` : 'falls to about zero') : `changes by ${by}, not in one direction`;
}
const missing = R => R.table('What this model cannot show', ['Effect', 'Why'], [['A release that is not the reverse of a press', 'The gel answers almost linearly and its contact with the electrodes does not change.'], ['A network that recovers slowly', 'It is elastic: there is no viscoelasticity. Slow recovery here comes only from liquid and ions.'], ['Polymer or crosslinker content', 'They are not inputs. Measure κ, E and the diffusion coefficients of each gel and enter those.'], ['Drift of the electrodes', 'They start at equilibrium.']], 'If the real test shows one of these, the model is missing something. That is a result too.');
/* one press, told step by step */
function one(p, R, extra, progress) {
  const q = toCase({ ...p, [LISTED]: [p.levels[0]] }, extra), s = solveLab(q, {}, progress), [r] = readRun(q, s, 1), after = A.interpolate(s.out.t, s.out.V, r.a + 2 * q.ramp + q.hold + q.rest) * 1e3 - r.V0, part = v => (Math.abs(r.peak) > 1e-9 ? 100 * v / r.peak : null); trust(R, q, s, 8);
  R.value('Voltage when you press', r.peak, 'mV', { note: 'simulated' }).value('Left at the end of the hold', part(r.end), '%', { note: `of that voltage, after ${q.hold} s` }).value('Left after the rest', after, 'mV', { note: `from the start, ${q.rest} s after letting go` });
  R.scene([sceneOf(q, s, '')]); missing(R); R.warn('A simulation of a gel with exactly these inputs. It does not show that your gel behaves so: compare with a real sample.'); inputsTable(R, p); R.method(...METHOD, 'One press with the first stress of the list.');
}
const virtual = {
  id: 'sim-virtual', form: 'sim', title: 'Press a gel and see what happens', tool: TOOL, kinds: null, simulated: true, verb: 'Run the experiment', about: 'Choose a question. The app presses a simulated gel and shows what happens inside it, and what a real test could show.',
  fields: [{ type: 'head', label: 'Your question' }, { k: 'vary', label: 'I want to know', type: 'select', wide: true, req: true, def: 'none', options: Object.entries(ASK) }, ...KEYS.map(k => ({ k: `v_x_${k}`, label: 'Try these values', unit: FACTORS[k][1], type: 'nums', pos: true, req: true, def: FACTORS[k][2], help: FACTORS[k][3], show: f => f.vary === k })), { k: 'vn', label: 'Presses, one after the other', type: 'num', int: true, min: 1, max: 10, req: true, def: '5', show: f => f.vary !== 'none' }, ...FORM],
  run({ extra, progress }, p, R) {
    if (p.lkind !== 'cycles') refuse('Choose the load “press and release” for a virtual experiment.'); if (p.vary === 'none') return one(p, R, extra, progress); const key = p.vary, [name, unit, , lab] = FACTORS[key], x = [...new Set(p[`v_x_${key}`])].sort((a, b) => a - b); if (x.length < 2) refuse('Enter at least two different values.'); if (x.length > 8) refuse('Enter at most 8 values.');
    if (key !== 'level' && (p[key] === undefined || p[key] === null)) refuse(`${name} is not used with these settings of the cell${key === 'rp' ? ': choose an interface with a leak' : ''}.`);
    const make = v => toCase({ ...p, ...(key === 'level' ? {} : { [key]: v }), [LISTED]: Array(p.vn).fill(key === 'level' ? v : p.levels[0]) }, extra), runs = x.map(v => ({ v, q: make(v) }));
    runs.forEach((r, i) => { r.s = solveLab(r.q, {}, f => progress((i + f) / runs.length)); r.rows = readRun(r.q, r.s, p.vn); r.d = A.drainageLayer(r.s)?.cells ?? Infinity; });
    const first = r => r.rows[0], last = r => r.rows.at(-1), left = r => (last(r).V0 - first(r).V0), top = Math.max(...runs.map(r => Math.abs(first(r).peak))), floor = 1e-3 * top, many = p.vn > 1, u = unit ? ` (${unit})` : '', small = r => Math.abs(first(r).peak) <= floor, share = r => (small(r) ? null : 100 * left(r) / first(r).peak), fall = r => (small(r) ? null : 100 * (1 - first(r).end / first(r).peak)), ends = f => { const a = runs.map(f).filter(v => v !== null); return a.length ? `${g3(a[0])} to ${g3(a.at(-1))}` : ''; };
    const bad = runs.map(r => unresolved(r.q)).find(Boolean), worst = runs.reduce((a, b) => (b.d < a.d ? b : a)); trust(R, worst.q, worst.s, 8); if (bad && !R.limit) R.unresolved(bad);
    R.value('Peak of the first press', changeOf(runs.map(r => first(r).peak), 1e-9), '', { note: `${ends(r => first(r).peak)} mV, simulated, for ${name} ${x[0]} to ${x.at(-1)} ${unit}` }); if (many) R.value('OCV left over before the last press', changeOf(runs.map(left), floor), '', { note: `${ends(share)} % of the first peak, simulated` });
    R.table('What changes', ['Reading', `When ${name} goes from ${x[0]} to ${x.at(-1)} ${unit}`, 'Lowest value first'], [['Peak of the first press (mV)', changeOf(runs.map(r => first(r).peak), 1e-9), ends(r => first(r).peak)], ['Lost during the first hold (% of the peak)', changeOf(runs.map(r => fall(r) ?? 0), 0.5), ends(fall)], ...(many ? [['OCV left over before the last press (% of the first peak)', changeOf(runs.map(r => share(r) ?? 0), 0.5), ends(share)], ['Last peak against the first', changeOf(runs.map(r => (small(r) ? 1 : last(r).peak / first(r).peak)), 1e-9), ends(r => (small(r) ? null : last(r).peak / first(r).peak))]] : []), ['Jump at the first release against the press', changeOf(runs.map(r => (small(r) ? 1 : first(r).back / first(r).peak)), 1e-9), ends(r => (small(r) ? null : first(r).back / first(r).peak))]], `In the lab: ${lab}`);
    R.table('Runs', [`${name}${u}`, 'First peak (mV)', 'End of the first hold (mV)', 'Lost during the hold (%)', 'Jump at the first release (mV)', ...(many ? ['OCV before the last press (mV)', 'Left over (% of the first peak)', 'Last peak (mV)'] : []), 'Drainage time (s)', 'Salt diffusion time (s)'], runs.map(r => { const s = scalesOf(r.q); return [r.v, first(r).peak, first(r).end, fall(r), first(r).back, ...(many ? [last(r).V0, share(r), last(r).peak] : []), s.tPoro, s.tDiff]; }), 'Peaks count from the voltage just before the press.');
    missing(R); R.scene([runs[0], runs.at(-1)].map(r => sceneOf(r.q, r.s, `${name}: ${r.v}${unit ? ` ${unit}` : ''}`)));
    const curve = (r, i, from = 0, to = Infinity, zero = 0) => { const k = r.s.out.t.map((t, j) => j).filter(j => r.s.out.t[j] >= from - 1e-9 && r.s.out.t[j] <= to); return { name: `${r.v} ${unit}`, slot: i, kind: 'simulated', line: true, markers: false, x: k.map(j => r.s.out.t[j] - from), y: k.map(j => r.s.out.V[j] * 1e3 - zero) }; };
    R.figure('Simulated voltage of every run', { x: { label: 'Time (s)' }, y: { label: 'Voltage (mV)' }, series: runs.map((r, i) => curve(r, i)) }, { x: { label: 'Time after the first press (s)' }, y: { label: 'First press (mV)' }, series: runs.map((r, i) => curve(r, i, first(r).a, first(r).a + 2 * r.q.ramp + 1.5 * r.q.hold)) });
    const log = x.at(-1) / x[0] >= 20 ? { scale: 'log' } : {}, dots = f => [{ name: 'simulated', slot: 0, kind: 'simulated', line: true, markers: true, x, y: runs.map(f) }];
    R.figure('Effect of the change', { x: { label: `${name}${u}`, ...log }, y: { label: 'First peak (mV)' }, series: dots(r => first(r).peak) }, ...(many ? [{ x: { label: `${name}${u}`, ...log }, y: { label: 'Left over (% of the first peak)' }, zero: true, series: dots(r => share(r) ?? 0) }] : []));
    R.warn('These runs show directions, for a gel with exactly these inputs. They do not show that your gel behaves so: compare with the same test on a real sample.'); if (new Set(p.levels).size > 1 && key !== 'level') R.warn(`All presses use the first stress, ${p.levels[0]} kPa; the others in the list are not used here.`);
    if (['kap', 'E', 'eta', 'dp', 'dm', 'c0'].includes(key)) R.warn('Only one input was changed. In a real gel, a change of its composition changes several at once.'); inputsTable(R, p);
    R.method(...METHOD, `${p.vn} equal press${many ? 'es' : ''} in each run; ${name} is replaced by each value, everything else stays as in the inputs.`, 'The accuracy tables are those of the run with the fewest cells in the drained layer.');
  },
};
export const VIRTUAL = [virtual].map(w => ({ ...w, library: SIM_LIBRARY_COMMIT }));
