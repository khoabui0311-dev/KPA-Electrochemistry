// Resistance and conductivity panel of the active sample.
import { h } from './dom.mjs';
import { METHODS, GEOMETRY, usedName } from './analysis.mjs';
import { quantityName, resultsOf } from './results.mjs';
import { stateOf } from './integrity.mjs';
import { show } from './scale.mjs';

const field = (id, label, unit, value, onchange, extra = {}) => h('label', { class: 'field' }, h('span', {}, label), h('input', { id, value, inputmode: 'decimal', autocomplete: 'off', onchange: e => onchange(e.target.value.trim()), ...extra }), h('span', { class: 'unit' }, unit));
export const sigmaText = (r, k = 1) => { const s = r.sigma * k; return `${s.toExponential(3).replace('-', '−')}${r.uRel === null ? '' : ` ± ${(s * r.uRel).toExponential(1).replace('-', '−')}`}`; };

/* on: {set(fn), useSelected(), copyGeometry(), calculate(), calculateAll()} */
export function analysisPanel(x, { stale, state, selectedRow, errors }, on) {
  const a = x.analysis, g = a.geometry, geo = GEOMETRY[g.kind], graph = ['auto', 'hf', 'arc'].includes(a.method);
  const setA = k => v => on.set(() => { a[k] = v; }), setG = k => v => on.set(() => { g[k] = v; });
  const row = x.rows.find(r => r.rowId === a.pointRow);
  return h('div', { id: 'analysis' },
    h('h3', {}, 'Resistance'),
    h('label', { class: 'field wide' }, h('span', {}, 'Method'), h('select', { id: 'method', value: a.method, onchange: e => setA('method')(e.target.value) }, Object.entries(METHODS).map(([k, m]) => h('option', { value: k }, m.name)))),
    h('p', { class: 'help' }, METHODS[a.method].help),
    a.method === 'arc' && h('label', { class: 'field wide' }, h('span', {}, 'Report'), h('select', { id: 'take', value: a.take, onchange: e => setA('take')(e.target.value) }, h('option', { value: 'total' }, 'low-frequency end (R_s + R_b)'), h('option', { value: 'diam' }, 'diameter (R_b)'))),
    a.method === 'manual' && field('manual-r', 'Resistance', 'Ω', a.manualR, setA('manualR')),
    a.method === 'point' && h('p', {}, h('button', { type: 'button', id: 'use-row', disabled: !selectedRow, onclick: on.useSelected }, 'Use selected row'), ` ${row ? `line ${row.line}: Z′ = ${show(row.re)} Ω` : 'no row chosen'}`),
    graph && [field('fmin', 'Lowest frequency', 'Hz', a.fmin, setA('fmin'), { placeholder: 'all' }), field('fmax', 'Highest frequency', 'Hz', a.fmax, setA('fmax'), { placeholder: 'all' })],
    a.method !== 'manual' && !(a.method === 'arc' && a.take === 'diam') && field('blank', 'Subtract cell resistance', 'Ω', a.blank, setA('blank'), { placeholder: 'none' }),
    h('h3', {}, 'Geometry'),
    h('label', { class: 'field wide' }, h('span', {}, 'Direction'), h('select', { id: 'geo-kind', value: g.kind, onchange: e => setG('kind')(e.target.value) }, h('option', { value: '' }, 'choose…'), Object.entries(GEOMETRY).map(([k, o]) => h('option', { value: k }, o.name)))),
    geo && [h('p', { class: 'help' }, `${geo.formula}. ${geo.assume}`),
      Object.entries(geo.fields).map(([k, [name, unit]]) => field(`geo-${k}`, name, unit, g[k], setG(k))),
      h('p', { class: 'help' }, 'Relative standard uncertainties (optional):'),
      Object.entries(geo.u).map(([k, name]) => field(`geo-${k}`, `± ${name}`, '%', g[k], setG(k))),
      h('button', { type: 'button', id: 'copy-geo', onclick: on.copyGeometry }, 'Copy geometry to…')],
    h('p', { class: 'actions' }, h('button', { type: 'button', id: 'calculate', class: 'primary', onclick: on.calculate, title: `Calculates only ${x.name}` }, 'Calculate'), h('button', { type: 'button', id: 'calculate-all', onclick: on.calculateAll }, 'Calculate several…')),
    errors && h('div', { class: 'msg error', id: 'calc-errors' }, errors.map(e => h('div', {}, e))),
    x.result && card(x.result, stale, state));
}
/* state: [heading, text] when the result needs a remark (integrity.stateText) */
export function card(r, stale, state, id = 'result') {
  const at = n => (id === 'result' ? n : `${id}-${n}`);
  const w = r.window, geo = r.geometry && GEOMETRY[r.geometry.kind];
  const line = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  return h('section', { id, class: `card${stale ? ' stale' : ''}` },
    state && h('p', { class: 'msg warn', id: at('stale') }, h('strong', {}, state[0]), state[1]),
    h('dl', {},
      line(r.quantity === 'total' ? 'R' : `R (${quantityName(r)})`, h('strong', { id: at('out-r') }, `${show(r.R)}${r.Rse ? ` ± ${show(r.Rse)}` : ''} Ω`)),
      line('Found by', [usedName(r), ' ', h('span', { class: `chip ${r.kind === 'fitted' ? 'fit' : ''}`, id: at('out-kind') }, r.kind)]),
      line('Detail', r.note),
      w && line('Window', `${w.fLow === null ? 'all points' : `${show(w.fLow)} to ${show(w.fHigh)} Hz`} (${w.points} points)`),
      r.blank ? line('Subtracted', `${show(r.blank)} Ω`) : null,
      r.rejected && line('Rejected', `${show(r.rejected.R)} Ω (${usedName(r.rejected)})`),
      r.sigma !== null ? [line('σ', [h('strong', { id: at('out-scm') }, `${sigmaText(r)} S/cm`), h('br'), h('span', { id: at('out-sm') }, `${sigmaText(r, 100)} S/m`)]),
        line('Geometry', `${geo.name.toLowerCase()}: ${Object.entries(geo.fields).map(([k, [n, u]]) => `${n.toLowerCase()} ${r.geometry[k]} ${u}`).join(', ')}`),
        line('Uncertainty', r.uRel === null ? 'not given' : `${(100 * r.uRel).toFixed(1)} % from ${r.uFrom.join(', ')}, taken as independent. The ± of σ covers the geometry only: the uncertainty of R${r.Rse ? ` (${(100 * r.Rse / r.R).toPrecision(2)} % from the fit)` : ''} is not included`), r.quantity === 'circuit' && line('± of R', r.Rse === null ? 'not available' : `${(100 * r.Rse / r.R).toPrecision(2)} % (one standard error of the fit, only if this circuit is right)`)]
        : line('σ', h('span', { id: at('sigma-error') }, `not calculated. ${r.sigmaError}`))),
    r.warnings.map(t => h('p', { class: 'msg warn' }, t)),
    h('p', { class: 'help' }, `${r.flagged ? 'Check this value before using it. ' : ''}An estimate from the chosen method, not a validated measurement. ${r.tool}, ${new Date(r.computedAt).toLocaleString()}.`));
}

/* the results of all samples; on: {activate(id), exportCsv(sep)} */
export function resultsTable(project, { activeId, refused = [] }, on) {
  const list = project.spectra.flatMap(x => resultsOf(project, x).map(o => ({ x, ...o })));
  if (!list.length && !refused.length) return h('p', { class: 'empty small' }, 'No results yet. Choose a method and geometry on the right, then Calculate.');
  return h('div', { class: 'table-wrap' }, h('table', { id: 'results-table' },
    h('thead', {}, h('tr', {}, ['Sample', 'Status', 'R (Ω)', 'R is', 'Found by', 'Kind', 'Geometry', 'σ (S/cm)', 'σ (S/m)', '± σ, geometry only'].map(t => h('th', {}, t)))),
    h('tbody', {}, list.map(({ x, r, key, stale: old }) => {
      const st = stateOf(project, key, r, old, r.flagged);
      return h('tr', { class: [x.id === activeId ? 'selected' : '', old ? 'old' : ''].join(' ').trim(), onclick: () => on.activate(x.id) },
        h('td', { class: 'left' }, x.name),
        h('td', { class: 'left' }, st.ok ? st.label : h('span', { class: 'chip old', title: [...st.why, ...r.warnings, r.sigmaError].filter(Boolean).join('\n') }, st.label)),
        h('td', {}, show(r.R)), h('td', { class: 'left' }, quantityName(r)), h('td', { class: 'left' }, usedName(r)), h('td', { class: 'left' }, r.kind), h('td', { class: 'left' }, r.geometry ? GEOMETRY[r.geometry.kind].name : '–'),
        h('td', {}, r.sigma === null ? '–' : r.sigma.toExponential(3).replace('-', '−')), h('td', {}, r.sigma === null ? '–' : r.sigmaSm.toExponential(3).replace('-', '−')), h('td', {}, r.uRel === null ? 'not given' : `${(100 * r.uRel).toFixed(1)} %`));
    }), refused.map(({ x, what, text }) => h('tr', { class: 'refused', onclick: () => on.activate(x.id) }, h('td', { class: 'left' }, x.name), h('td', { class: 'left' }, h('span', { class: 'chip bad' }, `${what} refused`)), h('td', { class: 'left wrap', colspan: 8 }, text))))));
}
