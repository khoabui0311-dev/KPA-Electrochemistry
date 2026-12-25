// All results of one technique on one page: what each was made from and whether it still holds, and the values of results of
// the same calculation next to each other. Stored values are shown as they are; nothing is calculated, ranked or chosen.
import { h } from '../dom.mjs';
import { show } from '../scale.mjs';
import { limitName } from './simulation.mjs';

const when = r => r.computedAt.slice(0, 19).replace('T', ' ');
export const nameOf = r => (r.kept ? r.label || 'kept' : 'latest');
const val = v => (typeof v === 'number' ? show(v) : v === null || v === undefined ? '–' : String(v));
const stateChips = (r, stale, compares) => [h('span', { class: `chip${stale ? ' old' : ''}` }, stale ? 'out of date' : r.kept ? 'kept' : 'current'), r.simulated && h('span', { class: 'chip sim' }, compares ? 'measured and simulated' : 'simulated, not measured'), h('span', { class: 'chip' }, 'exploratory'), r.limit && h('span', { class: 'chip old' }, limitName(r))];

/* rows of quantities, one column per result; a quantity is the same only with the same name, unit and curve */
export function sideBySide(results) {
  const keys = new Map();
  results.forEach((r, i) => { const seen = new Map(); for (const q of r.values) { const base = JSON.stringify([q.of, q.name, q.unit]), k = seen.get(base) || 0; seen.set(base, k + 1); const key = `${base}#${k}`; if (!keys.has(key)) keys.set(key, { of: q.of, name: q.name, unit: q.unit, cells: results.map(() => null) }); keys.get(key).cells[i] = q; } });
  return [...keys.values()];
}
/* list: [{wf, title, results: [{r, stale}], errors}] in the order of the calculations; open(wf id, result id) */
export function compareView(list, open) {
  const some = list.filter(g => g.results.length || g.errors);
  return h('div', { id: 'compare-view' }, h('h2', {}, 'Compare results'),
    !some.length ? h('p', { class: 'help' }, 'No results yet. Open a calculation above, check its settings and calculate.') : h('div', { class: 'table-wrap' }, h('table', { id: 'compare-table' }, h('thead', {}, h('tr', {}, ['Calculation', 'State', 'Made from', 'Calculated (UTC)', 'Warnings'].map(t => h('th', { class: 'left' }, t)))),
      h('tbody', {}, some.flatMap(g => [...g.results.map(({ r, stale }) => h('tr', {}, h('td', { class: 'left' }, h('button', { type: 'button', class: 'link', onclick: () => open(g.wf?.id, r.id) }, `${r.title} · ${nameOf(r)}`)), h('td', { class: 'left' }, stateChips(r, stale, g.wf?.compares)), h('td', { class: 'left wrap' }, r.inputs.datasets.map(d => r.names[d.id] || d.id).join(', ') || 'settings only'), h('td', { class: 'left' }, when(r)), h('td', {}, r.warnings.length || ''))),
        g.errors && h('tr', { class: 'refused' }, h('td', { class: 'left' }, h('button', { type: 'button', class: 'link', onclick: () => open(g.wf.id) }, g.title)), h('td', { class: 'left' }, h('span', { class: 'chip bad' }, 'refused')), h('td', { class: 'left wrap', colspan: 3 }, g.errors.join(' ')))])))),
    some.filter(g => g.results.length > 1).map(g => h('details', { open: true, class: 'side-by-side' }, h('summary', {}, `${g.title}: ${g.results.length} results side by side`),
      !g.results.some(x => x.r.values.length) ? h('p', { class: 'help' }, 'This calculation gives its numbers in tables, not as single values. Open each result above to read them.') : [h('p', { class: 'help' }, 'Values as stored. Results can rest on other data or settings: open them before you compare.'),
      h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', { class: 'left' }, 'Quantity'), h('th', { class: 'left' }, 'Unit'), g.results.map(({ r, stale }) => h('th', { class: 'left' }, nameOf(r), h('small', {}, `${when(r)}${stale ? ' · out of date' : ''}${r.limit ? ` · ${limitName(r)}` : ''}`))))),
        h('tbody', {}, sideBySide(g.results.map(x => x.r)).map(q => h('tr', {}, h('td', { class: 'left' }, [q.of, q.name].filter(Boolean).join(': ')), h('td', { class: 'left' }, q.unit), q.cells.map(c => h('td', {}, c && [`${val(c.value)}${c.se === null || c.se === undefined ? '' : ` ± ${val(c.se)}`}`, c.note && h('small', { class: 'remark' }, c.note)])))))))])));
}
