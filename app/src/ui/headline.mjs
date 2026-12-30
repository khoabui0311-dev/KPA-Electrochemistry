// The one to four numbers a reader looks for first, taken from the stored values and tables of a result as they are.
// Nothing is calculated here: several datasets are shown as the lowest and highest of their column.
import { h } from '../dom.mjs';
import { show } from '../scale.mjs';

/* a text: a value whose name starts with it; [table, column, name]: a column of a table */
const HEAD = {
  'cv-cycles': [['Cycles and peaks', 'ΔE_p', 'Peak separation ΔE_p'], ['Cycles and peaks', 'E_½', 'E_½'], ['Cycles and peaks', 'i_pa (', 'Oxidation peak'], ['Cycles and peaks', 'i_pc (', 'Reduction peak']],
  'cv-dunn': [['Contributions', 'Surface (%', 'Surface share'], ['Contributions', 'Diffusion (100', 'Diffusion share'], 'Median R² of the fit'],
  'cv-trasatti': ['Outer charge', 'Total charge', 'Inner charge', 'Outer share'], 'cv-kinetics': ['D', 'k⁰', 'k_s', 'b-value of the peak currents'],
  'cv-storage': [['Storage', 'Cell capacitance', 'Cell capacitance'], ['Storage', 'Capacitance (', 'Capacitance'], ['Storage', 'Capacity', 'Capacity'], ['Storage', 'Energy', 'Energy'], ['Storage', 'Power', 'Power']],
  'gcd-rate': [['Results at each current', 'Discharge capacity', 'Discharge capacity'], ['Results at each current', 'Cell capacitance', 'Cell capacitance'], ['Results at each current', 'Capacitance', 'Capacitance'], ['C-rate and utilization', 'Utilization', 'Utilization'], ['C-rate and utilization', 'C-rate', 'C-rate'], ['Results at each current', 'Coulombic', 'Coulombic efficiency'], ['Results at each current', 'ESR', 'ESR']],
  'gcd-cycling': ['Retention', 'Mean coulombic', 'Capacity fade per cycle', 'Complete cycles'], 'gcd-self': [['Self-discharge', 'Voltage loss', 'Voltage change']],
  'cat-lsv': [['Results', 'η at ', null], ['Results', 'Tafel slope', 'Tafel slope'], ['Results', 'j₀', 'j₀']], 'cat-cdl': ['Double-layer', 'Roughness', 'Electrochemically active'], 'cat-stab': [['Drift', 'Change', 'Change'], ['Drift', 'Drift', 'Drift'], ['Drift', 'Duration', 'Duration']], 'cat-fe': ['Sum of the products'],
  'ely-cell': [['At the chosen currents', 'U (V)', 'Cell voltage'], ['At the chosen currents', 'Energy efficiency, E_tn', 'Efficiency (E_tn)'], ['At the chosen currents', 'Energy (kWh', 'Energy'], ['At the chosen currents', 'Ohmic', 'Ohmic loss']], 'ely-dur': [['Durability', 'Rise', 'Voltage rise'], ['Durability', 'Duration', 'Duration']],
  'rfb-cycling': ['Mean energy', 'Mean coulombic', 'Utilization', 'Capacity fade per cycle'], 'rfb-pol': [['Polarization', 'Peak power', 'Peak power'], ['Polarization', 'ASR, discharge', 'ASR, discharge'], ['Polarization', 'OCV', 'OCV']], 'rfb-ocv': ['E⁰ (', 'Slope m', 'Apparent n, both'], 'rfb-pseudo': ['E⁰ (', 'Slope m', 'Charged part'], 'rfb-self': [['Self-discharge', 'Crossover (mA', 'Crossover'], ['Self-discharge', 'Capacity loss', 'Capacity loss'], ['Self-discharge', 'Voltage loss', 'Voltage change']],
  'film-4band': [['Films', 'σ (S/cm)', 'Conductivity σ'], ['Films', 'Sheet', 'Sheet resistance'], ['Films', 'R (', 'Resistance']],
  'pz-events': ['Sensitivity', 'Rise time', 'Decay time', 'Time constant'], 'pz-whole': ['Peak per load', 'Rise time', 'Decay time', 'Plateau'], 'pz-lockin': [['Lock-in', '|H|', 'Response |H|'], ['Lock-in', 'Phase', 'Phase lag'], ['Lock-in', 'Frequency', 'Frequency']], 'pz-align': ['Time shift', 'Correlation', 'Events matched'],
  'pz-bv': ['Exchange current', 'Transfer coefficient', 'Limiting', 'Series resistance'], 'pz-cv': ['Diffusion coefficient', 'Rate constant', 'α used'],
  'pz-sync': ['Peak of the voltage', 'Peak of the load', 'Largest displacement', 'Largest change of the unloaded'], 'pz-press': ['Presses', 'Peak above', 'OCV before the last', 'Rest between'], 'pz-raw': ['Model chosen', 'Relaxation time', 'Error on the holdout', 'Error on the comparison'], 'sim-virtual': ['Voltage when you press', 'Left at the end', 'Left after', 'Peak of the first', 'OCV left over'],
  'sim-run': ['Largest voltage', 'Voltage at the end'], 'sim-mech': ['Young’s', 'Permeability'],
};
const unitOf = c => (/\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/.exec(c) || [])[1] || (/\((%)/.exec(c) || [])[1] || '';
/* -> [{name, value (text), unit, note}] */
export function headOf(id, r) {
  const out = [];
  for (const q of HEAD[id] || []) {
    if (out.length === 4) break;
    if (typeof q === 'string') {
      const v = r.values.find(x => (q.length < 4 || q === 'k_s' ? x.name === q : x.name.startsWith(q)) && x.value !== null && x.value !== '' && !x.of); if (!v) continue;
      out.push({ name: v.name, value: typeof v.value === 'number' ? show(v.value) : String(v.value), se: Number.isFinite(v.se) ? show(v.se) : '', unit: v.unit || '', note: v.note || '' }); continue;
    }
    const [title, start, name] = q, t = r.tables.find(x => x.title === title), k = t ? t.columns.findIndex(c => c.startsWith(start)) : -1; if (k < 0) continue;
    const l = t.rows.map(x => x[k]).filter(Number.isFinite); if (!l.length) continue;
    const a = Math.min(...l), b = Math.max(...l), n = t.rows.length;
    out.push({ name: name ?? t.columns[k].replace(/\s*\([^()]*\)$/, ''), value: show(a) === show(b) ? show(a) : `${show(+a.toPrecision(3))} … ${show(+b.toPrecision(3))}`, se: '', unit: unitOf(t.columns[k]).replace(/ of the measured area|100 − surface, /, ''), note: l.length < n ? `given for ${l.length} of ${n} rows` : n > 1 ? (show(a) === show(b) ? `the same in all ${n}` : `lowest and highest of ${n}`) : '' });
  }
  return out;
}
export function headline(id, r, stale) {
  const l = headOf(id, r);
  return l.length > 0 && h('div', { class: `headline${stale ? ' oldfig' : ''}`, id: 'headline' }, l.map(q => h('div', { class: 'stat' }, h('span', { class: 'stat-name' }, q.name), h('span', { class: 'stat-value' }, q.value, q.unit && h('small', {}, ` ${q.unit}`)), (q.se || q.note) && h('span', { class: 'stat-note' }, [q.se && `± ${q.se}`, q.note].filter(Boolean).join(' · ')))));
}
