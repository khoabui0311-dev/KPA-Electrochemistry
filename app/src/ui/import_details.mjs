// How the data of this project were read, at any time after the import and also after opening a saved project. The words are
// those of the sheet "Provenance"; nothing is worked out or changed here.
import { h, fill } from '../dom.mjs';
import { SOURCE_HEAD, spectrumSource, datasetSource } from '../io/export_data.mjs';
import { REASONS } from '../importer.mjs';
import { dataOf } from '../suite/datasets.mjs';
import { ranges } from '../suite/studio.mjs';

function problems(rows) {                                                      // [[line, reason]] -> lines of each reason
  const by = new Map(); for (const [l, why] of rows) by.set(why, [...(by.get(why) || []), l]);
  return [...by].map(([why, l]) => `${REASONS[why] || why}: line ${ranges(l)}`);
}
/* techName(id) -> name. -> {id, name, tech, rows: [[label, value]], problems, warnings} */
export function describeSource(p, x, techName) {
  const eis = Array.isArray(x.rows), row = eis ? spectrumSource(p, x, null) : datasetSource(p, x, null), r = eis ? null : dataOf(p, x);
  return { id: x.id, name: x.name, tech: eis ? 'EIS' : Object.keys(x.techs).map(techName).join(', ') || 'none', file: row[3], sheet: row[6],
    rows: SOURCE_HEAD.map((k, i) => [k, row[i]]).slice(2).filter(([, v]) => v !== null && v !== undefined && v !== ''),
    problems: problems(eis ? x.rows.filter(q => q.status !== 'ok').map(q => [q.line, q.reason]) : r.line.map((l, i) => [l, r.reason[i]]).filter(([, w]) => w)), warnings: eis ? x.warnings : r.warnings };
}
const card = (d, open) => h('details', { open, class: 'source', 'data-source': d.id }, h('summary', {}, d.name, h('small', {}, ` ${d.tech} · ${d.file}${d.sheet ? ` › ${d.sheet}` : ''}`)),
  h('dl', {}, h('dt', {}, 'Technique'), h('dd', {}, d.tech), d.rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, k.startsWith('Columns') ? String(v).split('; ').map(t => h('div', {}, t)) : String(v))])),
  d.problems.map(t => h('p', { class: 'msg warn' }, `Not usable: ${t}`)), d.warnings.map(t => h('p', { class: 'msg warn' }, t)));

/* only: one dataset or spectrum; without it all of the project and what happened to the files of this session (log: [{at, tech, rows}]) */
export function importDetails(p, techName, { only = null, log = [] } = {}) {
  const back = document.activeElement?.id, list = (only ? [only] : [...p.spectra, ...p.datasets]).map(x => describeSource(p, x, techName)), dlg = h('dialog', { class: 'import', id: 'sources', 'aria-label': 'Import details' });
  const close = () => { dlg.remove(); if (back) document.getElementById(back)?.focus({ preventScroll: true }); };
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  fill(dlg, h('h2', {}, only ? `How "${only.name}" was read` : `Import details of "${p.name}"`),
    h('div', { class: 'sources' }, !list.length && h('p', { class: 'help' }, 'No data in this project yet.'), list.map(d => card(d, !!only || list.length === 1)),
      !only && log.length > 0 && [h('h3', {}, 'Files of this session (not saved with the project)'), h('table', { id: 'session-files' }, h('thead', {}, h('tr', {}, ['Time', 'Technique', 'File', 'Result', 'Remarks'].map(t => h('th', { class: 'left' }, t)))),
        h('tbody', {}, log.flatMap(g => g.rows.map(r => h('tr', { class: r.state === 'refused' ? 'quarantined' : '' }, [g.at, g.tech, r.label, r.state].map(t => h('td', { class: 'left' }, t)), h('td', { class: 'left wrap' }, r.text))))))]),
    h('div', { class: 'buttons' }, h('button', { type: 'button', id: 'sources-close', class: 'primary', onclick: close }, 'Close')));
  document.body.append(dlg); dlg.showModal();
}
