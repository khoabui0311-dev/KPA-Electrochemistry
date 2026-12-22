// Resistance and conductivity panel of the active sample.
import { h } from './dom.mjs';
import { METHODS, GEOMETRY, usedName } from './analysis.mjs';
import { show } from './scale.mjs';

const field = (id, label, unit, value, onchange, extra = {}) => h('label', { class: 'field' }, h('span', {}, label), h('input', { id, value, inputmode: 'decimal', autocomplete: 'off', onchange: e => onchange(e.target.value.trim()), ...extra }), h('span', { class: 'unit' }, unit));
export const sigmaText = (r, k = 1) => { const s = r.sigma * k; return `${s.toExponential(3).replace('-', '−')}${r.uRel === null ? '' : ` ± ${(s * r.uRel).toExponential(1).replace('-', '−')}`}`; };

/* on: {set(fn), useSelected(), copyGeometry(), calculate(), calculateAll()} */
export function analysisPanel(x, { stale, selectedRow, errors }, on) {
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
      h('button', { type: 'button', id: 'copy-geo', onclick: on.copyGeometry }, 'Copy geometry to all ticked samples')],
    h('p', { class: 'actions' }, h('button', { type: 'button', id: 'calculate', class: 'primary', onclick: on.calculate }, 'Calculate'), h('button', { type: 'button', id: 'calculate-all', onclick: on.calculateAll }, 'Calculate all ticked')),
    errors && h('div', { class: 'msg error', id: 'calc-errors' }, errors.map(e => h('div', {}, e))),
    x.result && card(x.result, stale));
}
function card(r, stale) {
  const w = r.window, geo = r.geometry && GEOMETRY[r.geometry.kind];
  const line = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  return h('section', { id: 'result', class: `card${stale ? ' stale' : ''}` },
    stale && h('p', { class: 'msg warn', id: 'stale' }, h('strong', {}, 'Out of date. '), 'The data or settings changed after this result was calculated. Press Calculate to update it.'),
    h('dl', {},
      line(r.quantity === 'diam' ? 'R (arc diameter)' : 'R', h('strong', { id: 'out-r' }, `${show(r.R)} Ω`)),
      line('Found by', [usedName(r), ' ', h('span', { class: `chip ${r.kind === 'fitted' ? 'fit' : ''}`, id: 'out-kind' }, r.kind)]),
      line('Detail', r.note),
      w && line('Window', `${w.fLow === null ? 'all points' : `${show(w.fLow)} to ${show(w.fHigh)} Hz`} (${w.points} points)`),
      r.blank ? line('Subtracted', `${show(r.blank)} Ω`) : null,
      r.rejected && line('Rejected', `${show(r.rejected.R)} Ω (${usedName(r.rejected)})`),
      r.sigma !== null ? [line('σ', [h('strong', { id: 'out-scm' }, `${sigmaText(r)} S/cm`), h('br'), h('span', { id: 'out-sm' }, `${sigmaText(r, 100)} S/m`)]),
        line('Geometry', `${geo.name.toLowerCase()}: ${Object.entries(geo.fields).map(([k, [n, u]]) => `${n.toLowerCase()} ${r.geometry[k]} ${u}`).join(', ')}`),
        line('Uncertainty', r.uRel === null ? 'not given' : `${(100 * r.uRel).toFixed(1)} % from ${r.uFrom.join(', ')}, taken as independent; the uncertainty of R is not included`)]
        : line('σ', h('span', { id: 'sigma-error' }, `not calculated. ${r.sigmaError}`))),
    r.warnings.map(t => h('p', { class: 'msg warn' }, t)),
    h('p', { class: 'help' }, `${r.flagged ? 'Check this value before using it. ' : ''}An estimate from the chosen method, not a validated measurement. ${r.tool}, ${new Date(r.computedAt).toLocaleString()}.`));
}
