// The "Circuit fit" sheet of the active sample.
import { h, s } from './dom.mjs';
import { PRESETS, ELEMENTS, readCircuit, guess, residuals } from './fit.mjs';
import { layout } from './topology.mjs';
import { figure } from './figure.mjs';
import { card } from './panel.mjs';
import { show } from './scale.mjs';

/* SVG text of our own figure module as an element */
export const svgNode = text => document.importNode(new DOMParser().parseFromString(text, 'image/svg+xml').documentElement, true);

function drawing(c, use) {
  const l = layout(c.tree, new Map(c.params.map(p => [p.u, p.name])));
  return s('svg', { class: 'topology', width: l.w, height: l.h, viewBox: `0 0 ${l.w} ${l.h}`, role: 'img', 'aria-label': `Circuit ${c.text}` }, l.wires.map(([x1, y1, x2, y2]) => s('line', { x1, y1, x2, y2 })),
    l.boxes.map(b => s('g', { class: use.includes(b.name) ? 'use' : '' }, s('title', {}, `${b.name}: ${ELEMENTS[b.kind]}`), s('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 3 }), s('text', { x: b.x + b.w / 2, y: b.y + b.h / 2 + 4, 'text-anchor': 'middle' }, b.name))));
}
export const residualSpec = (list, id = 'res') => ({ id, panels: [{ x: { label: 'Frequency (Hz)', scale: 'log' }, y: { label: '(fit − measured) / |Z| (%)', scale: 'linear' }, zero: true,
  series: [{ id: 're', name: 'Re(Z)', slot: 0, points: list.map(p => ({ x: p.f, y: p.re, rowId: p.rowId })), line: false }, { id: 'im', name: 'Im(Z)', slot: 1, points: list.map(p => ({ x: p.f, y: p.im, rowId: p.rowId })), line: false }] }] });

const verdict = (label, v, good, doubt) => [h('span', {}, label), h('span', {}, h('span', { class: v.ok ? 'good' : 'doubt' }, v.ok ? good : doubt), v.notes.length > 0 && h('span', {}, ` ${v.notes.join(' ')}`))];

/* on: {circuit(text), par(key, {init, fix}), use(name, on), field(k, v), exclude(), include(), fit(), fitAll(), cancel(), copy(), sigma()} */
export function fitSheet(x, { busy, errors, note, stale, sigmaStale, selectedRow }, on) {
  const f = x.fit, c = f.circuit ? readCircuit(f.circuit) : null, ok = c && !c.error, r = x.fitResult, g = ok ? guess(x) : {}, by = new Map((r?.circuit === f.circuit ? r.params : []).map(p => [p.key, p]));
  return h('div', { class: 'sheet', id: 'fit-sheet' }, h('div', { class: 'cols' },
    h('div', {},
      h('div', { class: 'line' }, h('label', {}, 'Circuit ', h('select', { id: 'fit-preset', value: PRESETS.some(([t]) => t === f.circuit) ? f.circuit : '', onchange: e => e.target.value && on.circuit(e.target.value) }, h('option', { value: '' }, 'choose or type…'), PRESETS.map(([t, name]) => h('option', { value: t }, name)))),
        h('input', { id: 'fit-circuit', value: f.circuit, 'aria-label': 'Circuit text', spellcheck: 'false', placeholder: 'R1-p(R2,CPE1)-CPE2', onchange: e => on.circuit(e.target.value) })),
      h('p', { class: 'help' }, '"-" is series, p(a,b) is parallel. Elements: R, C, L, CPE, W, Wo, Ws. They are numbered by position.'),
      note && h('p', { class: 'msg warn', id: 'fit-note' }, note),
      c?.error && h('p', { class: 'msg error', id: 'fit-circuit-error' }, c.error),
      ok && drawing(c, f.use),
      ok && h('table', { id: 'fit-params' }, h('thead', {}, h('tr', {}, ['Membrane', 'Parameter', 'Start value', 'Fixed', r && !stale ? 'Fitted' : 'Fitted (old)', '± standard error'].map((t, i) => (i < 4 || by.size ? h('th', {}, t) : null)))),
        h('tbody', {}, c.params.map(p => {
          const set = f.pars[p.key] || {}, q = by.get(p.key), res = c.resistors.includes(p.name) && (p.el === 'R' || p.j === 0);
          return h('tr', {}, h('td', {}, res && h('input', { type: 'checkbox', id: `use-${p.name}`, checked: f.use.includes(p.name), 'aria-label': `${p.name} is part of the membrane resistance`, onchange: e => on.use(p.name, e.target.checked) })),
            h('td', { class: 'left', title: ELEMENTS[p.el] }, `${p.key}${p.unit ? ` (${p.unit})` : ''}`),
            h('td', {}, h('input', { class: 'num', id: `start-${p.key}`, value: set.init || '', placeholder: g[p.key] ? g[p.key].toPrecision(3) : 'auto', 'aria-label': `Start value of ${p.key}`, onchange: e => on.par(p.key, { init: e.target.value.trim() }) })),
            h('td', {}, h('input', { type: 'checkbox', id: `fix-${p.key}`, checked: !!set.fix, 'aria-label': `Keep ${p.key} fixed`, onchange: e => on.par(p.key, { fix: e.target.checked }) })),
            by.size ? [h('td', { id: `fit-${p.key}` }, q ? show(q.value) : ''), h('td', {}, !q ? '' : q.fixed ? 'fixed' : q.se === null ? 'not determined' : `${show(q.se)} (${(100 * q.se / q.value).toPrecision(2)} %)`)] : null);
        }))),
      ok && c.resistors.length > 0 && h('p', { class: 'help' }, 'Tick under "Membrane" the resistor or resistors that belong to the membrane. The app does not choose for you: a series resistor can be the cell, the cable or the membrane.'),
      h('div', { class: 'line' }, [['fmin', 'From'], ['fmax', 'to']].map(([k, t]) => h('label', {}, `${t} `, h('input', { class: 'num', id: `fit-${k}`, value: f[k], placeholder: 'all', onchange: e => on.field(k, e.target.value.trim()) }), k === 'fmax' ? ' Hz' : '')),
        h('button', { type: 'button', id: 'fit-exclude', disabled: !selectedRow, title: 'Select a point in a plot or a row in the data table first', onclick: on.exclude }, selectedRow && f.exclude.includes(selectedRow) ? 'Use selected point again' : 'Leave out selected point'),
        f.exclude.length > 0 && h('button', { type: 'button', id: 'fit-include', onclick: on.include }, `Use all points (${f.exclude.length} left out)`)),
      h('p', { class: 'actions' }, busy ? h('button', { type: 'button', id: 'fit-cancel', onclick: on.cancel }, `Stop (${busy})`) : [h('button', { type: 'button', id: 'fit-run', class: 'primary', disabled: !ok, onclick: on.fit }, 'Fit'), h('button', { type: 'button', id: 'fit-copy', disabled: !ok, onclick: on.copy }, 'Copy circuit to ticked samples'), h('button', { type: 'button', id: 'fit-all', onclick: on.fitAll }, 'Fit all ticked')]),
      errors && h('div', { class: 'msg error', id: 'fit-errors' }, errors.map(e => h('div', {}, e)))),
    h('div', {}, r ? [
      stale && h('p', { class: 'msg warn', id: 'fit-stale' }, h('strong', {}, 'Out of date. '), 'The data or fit settings changed after this fit. Press Fit to update it.'),
      h('div', { class: `verdicts${stale ? ' oldfig' : ''}`, id: 'fit-verdicts' }, h('span', {}, 'Circuit'), h('span', {}, `${r.circuit}, ${r.window.points} points, ${show(r.window.fLow)} to ${show(r.window.fHigh)} Hz`),
        r.search.evaluated ? [h('span', {}, 'Search'), h('span', {}, 'No fit: every value was fixed, the circuit was only calculated.')] : verdict('Search', r.search, 'ended inside its limits.', 'ended at a limit.'),
        verdict('Match', r.quality, `rms residual ${(100 * r.chi).toPrecision(3)} % of |Z|, within the limit ${(100 * r.limit).toPrecision(2)} %.`, 'the curve does not match the points.'), verdict('Parameters', r.ident, 'each is determined by the points.', 'not all are determined.')),
      h('p', { class: 'help' }, 'A good match does not prove the circuit: other circuits can give the same curve. The limit is three times the scatter of the points (at least 0.6 %). Standard errors assume that the circuit is right.'),
      h('div', { class: `figure${stale ? ' oldfig' : ''}`, id: 'fit-residuals' }, svgNode(figure(residualSpec(residuals(r, x), 'resid'), { widthMm: 125, heightMm: 58, font: 'system-ui, sans-serif', grid: true }).svg)),
      h('p', { class: 'actions' }, h('button', { type: 'button', id: 'fit-sigma', disabled: stale || !r.use.length, onclick: on.sigma }, 'Calculate conductivity from the fit'), !r.use.length && h('span', { class: 'help' }, 'Tick the membrane resistor and fit again first.')),
      x.fitSigma && card(x.fitSigma, sigmaStale, 'fit-result')] : h('p', { class: 'help' }, 'No fit yet. The fitted curve appears in the plots above, the residuals here.'))));
}
