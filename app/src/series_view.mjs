// The "Temperature" sheet: which spectrum was measured at which temperature, and the fits of one series.
import { h } from './dom.mjs';
import { SOURCES, groupsOf, temperature, TK, temperaturePanel, arrheniusAt, vtfAt, deviation, TEMP_FIGURES, arcJumps, oneArcNote, seriesInputs, CONFIRM } from './series.mjs';
import { starNote } from './results.mjs';
import { figure } from './figure.mjs';
import { svgNode } from './fit_view.mjs';
import { show } from './scale.mjs';

const sci = (v, d = 3) => (v === null || v === undefined ? '–' : v.toExponential(d).replace(/-/g, '−')), pm = (v, e, d = 4) => `${show(+v.toPrecision(d))}${e ? ` ± ${show(+e.toPrecision(2))}` : ''}`;

/* on: {group(id, text), temp(id, change), groupSeveral(text), fromNames(), choose(group), set(k, v), calculate()} */
export function seriesSheet(project, { group, series: o, stale, edited, state, errors, isStale, isSigmaStale }, on) {
  const s = o?.settings, r = o?.result, names = new Map(project.spectra.map(x => [x.id, x.name]));
  const sel = (id, k, options) => h('select', { id, value: s[k], onchange: e => on.set(k, e.target.value) }, options.map(([v, t]) => h('option', { value: v }, t)));
  const num = (id, k, ph = '') => h('input', { class: 'num', id, value: s[k], placeholder: ph, onchange: e => on.set(k, e.target.value.trim()) });
  const jumps = group ? arcJumps(project, group) : [], star = group ? starNote(project, r?.inputs.settings.source === s.source ? r.inputs : seriesInputs(project, group)) : '';
  const val = (res, old) => (!res ? '–' : res.sigma === null ? 'no σ' : `${sci(res.sigma)}${old ? ' (old)' : ''}`);
  return h('div', { class: 'sheet', id: 'temp-sheet' },
    h('div', { class: 'line' }, h('label', {}, 'New series ', h('input', { id: 'temp-group-name', placeholder: 'sample and conditions' })), h('button', { type: 'button', id: 'temp-group', onclick: () => on.groupSeveral(document.getElementById('temp-group-name').value) }, 'Choose its samples…'), h('button', { type: 'button', id: 'temp-names', title: 'For names such as "membrane_60C" or "353K"; fills only empty fields', onclick: on.fromNames }, 'Read temperatures from names'), h('button', { type: 'button', id: 'temp-program', title: 'When the spectra were measured one after another while an oven went through its steps', onclick: on.program }, 'Oven program or log…')),
    h('div', { class: 'cols' },
      h('div', { class: project.spectra.length > 12 ? 'many' : '' }, h('table', { id: 'temp-members' }, h('thead', {}, h('tr', {}, ['Use', 'Sample', 'Series', 'Temperature', '', 'σ, panel (S/cm)', 'σ, fit (S/cm)'].map(t => h('th', {}, t)))),
        h('tbody', {}, project.spectra.map(x => {
          const T = temperature(x.temp);
          return h('tr', { class: x.group && x.group === group ? 'selected' : '' }, h('td', {}, h('input', { type: 'checkbox', id: `temp-use-${x.id}`, checked: x.temp.use, 'aria-label': `Use ${x.name}`, onchange: e => on.temp(x.id, { use: e.target.checked }) })), h('td', { class: 'left' }, x.name),
            h('td', {}, h('input', { id: `temp-group-${x.id}`, value: x.group, 'aria-label': `Series of ${x.name}`, size: 14, onchange: e => on.group(x.id, e.target.value) })),
            h('td', {}, h('input', { class: 'num', id: `temp-value-${x.id}`, value: x.temp.value, 'aria-label': `Temperature of ${x.name}`, title: T.error || (T.empty ? 'type the measured temperature' : `${show(T.C)} °C = ${show(T.C + TK)} K`), onchange: e => on.temp(x.id, { value: e.target.value.trim() }) })),
            h('td', { class: 'left' }, h('select', { id: `temp-unit-${x.id}`, value: x.temp.unit, 'aria-label': `Unit of ${x.name}`, onchange: e => on.temp(x.id, { unit: e.target.value }) }, h('option', { value: 'C' }, '°C'), h('option', { value: 'K' }, 'K')), T.error && h('span', { class: 'doubt' }, ` ${T.error}`)),
            h('td', {}, val(x.result, x.result && isStale(x))), h('td', {}, val(x.fitSigma, x.fitSigma && isSigmaStale(x))));
        })))),
      group ? h('div', {},
        h('div', { class: 'line' }, h('label', {}, 'Series ', h('select', { id: 'temp-series', value: group, onchange: e => on.choose(e.target.value) }, groupsOf(project).map(g => h('option', { value: g }, g)))), h('label', {}, 'conductivity from ', sel('temp-source', 'source', [['', 'choose…'], ...Object.entries(SOURCES)]))),
        h('div', { class: 'line' }, 'Fit from', num('temp-min', 'tmin', 'all'), 'to', num('temp-max', 'tmax', 'all'), '°C', h('label', {}, 'branch ', sel('temp-branch', 'branch', [['all', 'all'], ['heating', 'heating'], ['cooling', 'cooling']]))),
        h('div', { class: 'line' }, h('label', {}, 'Arrhenius ', sel('temp-arr', 'arrForm', [['lnS', 'ln σ = ln σ₀ − Ea/RT'], ['sT', 'ln σT = ln σ₀ − Ea/RT']])), h('label', {}, 'VTF ', sel('temp-vtf', 'vtfForm', [['sqrt', 'σ = A·T^−½·exp(−B/(T−T₀))'], ['none', 'σ = A·exp(−B/(T−T₀))']]))),
        h('div', { class: 'line' }, h('label', {}, 'T₀ ', sel('temp-t0mode', 't0Mode', [['free', 'fitted'], ['fixed', 'fixed value'], ['tg', 'Tg minus offset']])), s.t0Mode === 'fixed' && [num('temp-t0', 't0'), 'K'], s.t0Mode === 'tg' && ['Tg', num('temp-tg', 'tg'), '°C, offset', num('temp-offset', 'offset'), 'K']),
        (s.steady || project.spectra.some(x => x.group === group && Number.isFinite(x.temp.at))) && h('div', { class: 'line' }, h('label', {}, 'use ', sel('temp-steady', 'steady', [['', 'every ticked spectrum'], ['auto', 'stable points, found automatically']])), s.steady && ['the last', num('temp-nmin', 'nmin'), 'spectra of each step']),
        h('details', {}, h('summary', {}, 'Repeated temperatures'), h('div', { class: 'line' }, 'Neighbours within', num('temp-tol', 'tolT'), '°C are one point; three or more are used only if they scatter and drift less than', num('temp-scatter', 'scatter'), '%')),
        jumps.length > 0 && h('div', { class: 'msg warn', id: 'temp-arcs' }, h('strong', {}, CONFIRM), jumps.map(j => h('div', {}, j.text)), h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'temp-arcs-ok', checked: s.arcsOk === jumps.key, onchange: e => on.set('arcsOk', e.target.checked ? jumps.key : '') }), `I looked at these fits: the chosen ${jumps.some(j => j.unresolved) ? 'resistors' : 'arcs'} are the membrane at each temperature. The series then says so.`)),
        h('p', { class: 'actions' }, h('button', { type: 'button', id: 'temp-run', class: 'primary', onclick: on.calculate }, 'Calculate series')),
        star && h('p', { class: 'msg warn', id: 'temp-star' }, star),
        errors && h('div', { class: 'msg error', id: 'temp-errors' }, errors.map(e => h('div', {}, e))),
        r && resultCard(r, stale, edited, state, names, oneArcNote(project, group))) : h('p', { class: 'help' }, 'Type the same series name for spectra of one sample under one set of conditions, and the temperature of each. Temperatures are what you declare; the app does not read them from the instrument. For an oven that went through its steps by itself, use "Oven program or log…".')),
    r && h('div', { class: `figs figure${stale ? ' oldfig' : ''}`, id: 'temp-figures' }, Object.keys(TEMP_FIGURES).map(kind => {
      const { panel, missing } = temperaturePanel(kind, [{ group, slot: 0, result: r, edited }]);
      return h('div', { 'data-figure': kind }, h('h3', {}, TEMP_FIGURES[kind]), panel?.series.some(q => q.points.length) ? svgNode(figure({ id: `t-${kind}`, panels: [panel] }, { widthMm: 110, heightMm: 78, font: 'system-ui, sans-serif', grid: true }).svg) : null, panel && !panel.series.length && h('p', { class: 'help' }, missing.join(' ')));
    })));
}
function resultCard(r, stale, edited, state, names, note) {
  const line = (k, v) => [h('dt', {}, k), h('dd', {}, v)], a = r.arr, v = r.vtf;
  return h('section', { class: `card${stale ? ' stale' : ''}`, id: 'temp-result' }, state && h('p', { class: 'msg warn', id: 'temp-stale' }, h('strong', {}, state[0]), state[1]),
    h('table', { id: 'temp-points' }, h('thead', {}, h('tr', {}, ['T (°C)', 'T (K)', 'σ (S/cm)', 'σ (S/m)', '± geometry, repeats', 'Arrhenius −fit', 'VTF −fit', ''].map(t => h('th', {}, t)))),
      h('tbody', {}, r.points.map(p => h('tr', { title: p.members.map(id => names.get(id) || id).join(', ') }, h('td', {}, show(p.C)), h('td', {}, show(p.C + TK)), h('td', {}, sci(p.sigma)), h('td', {}, sci(p.sigma === null ? null : p.sigma * 100)), h('td', {}, p.uRel ? `${(100 * p.uRel).toPrecision(2)} %` : '–'),
        [[a, arrheniusAt], [v, vtfAt]].map(([m, at]) => h('td', {}, m.withheld || edited || !p.used ? '–' : `${deviation(p.sigma, at(m, p.C)).toFixed(2)} %`.replace('-', '−'))), h('td', { class: 'left' }, p.failed ? `not used: ${p.failed}` : p.used ? '' : 'outside the fit'))))),
    h('dl', {}, r.range && line('Fit range', `${show(r.range[0])} to ${show(r.range[1])} °C, ${r.distinct} temperatures`),
      a.withheld ? line('Arrhenius', h('span', { id: 'arr-withheld' }, `not given: ${a.withheld}.`)) : line('Arrhenius', [h('strong', { id: 'arr-ea' }, `Ea = ${pm(a.Ea / 1000, a.seEa && a.seEa / 1000)} kJ/mol`), ` = ${pm(a.EaEV, a.seEaEV)} eV; σ₀ = ${sci(a.s0)} ${a.form === 'sT' ? 'S K/cm' : 'S/cm'}; r² = ${a.r2.toFixed(5)}`]),
      v.withheld ? line('VTF', h('span', { id: 'vtf-withheld' }, `not given: ${v.withheld}.`)) : line('VTF', [h('strong', { id: 'vtf-b' }, `B = ${pm(v.B, v.seB)} K`), `; T₀ = ${pm(v.T0, v.seT0)} K${v.free ? '' : ' (fixed)'}; A = ${sci(v.A)} ${v.form === 'sqrt' ? 'S K^½/cm' : 'S/cm'}; r² = ${v.r2.toFixed(5)}. B is not an activation energy.`])),
    r.evidence && (r.evidence.arr !== null || r.evidence.vtf !== null) && h('p', { class: 'meta', id: 'temp-evidence' }, `Evidence (AICc, lower is better): Arrhenius ${r.evidence.arr === null ? '–' : r.evidence.arr.toFixed(1)}, VTF ${r.evidence.vtf === null ? '–' : r.evidence.vtf.toFixed(1)}. The app shows both fits and chooses neither.`),
    r.warnings.map(t => h('p', { class: 'msg warn' }, t)), note && h('p', { class: 'msg', id: 'temp-one-arc' }, h('strong', {}, 'Interpretation. '), note),
    h('p', { class: 'help' }, `Least squares on ln σ, every temperature with the same weight. Arrhenius assumes one constant activation energy; VTF assumes motion coupled to the polymer above T₀. ± is one standard error of the fit and does not contain the errors of R, geometry or temperature. Curves are drawn only between the fitted temperatures. ${r.tool}.`));
}
