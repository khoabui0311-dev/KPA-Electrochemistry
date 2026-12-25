// Dialogs around files with several tables: which sheets to read, what happened to each file of a batch, what to export.
import { h, fill } from '../dom.mjs';
import { sheetNotes } from './xlsx.mjs';
import { FORMATS, collect, exportFile } from './export_data.mjs';

function dialog(label, cls, build) {
  return new Promise(resolve => {
    const dlg = h('dialog', { class: cls, 'aria-label': label }), close = v => { dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    fill(dlg, build(close)); document.body.append(dlg); dlg.showModal();
  });
}
/* -> names of the ticked sheets, or null. Nothing is ticked beforehand: the app does not know which sheets are data. */
export const chooseSheets = (name, sheets, technique = '') => dialog(`Sheets of ${name}`, 'import', close => {
  const ok = h('button', { type: 'button', id: 'sheets-ok', class: 'primary', disabled: true, onclick: () => close(boxes.filter(b => b.el.checked).map(b => b.name)) }, 'Next');
  const update = () => { const n = boxes.filter(b => b.el.checked).length; ok.disabled = !n; ok.textContent = n ? `Next: ${n} sheet${n > 1 ? 's' : ''}` : 'Next'; };
  const boxes = sheets.filter(s => !s.error).map(s => ({ name: s.name, visible: s.state === 'visible', el: h('input', { type: 'checkbox', 'data-sheet': s.name, 'aria-label': `Read ${s.name}`, onchange: update }) }));
  return [h('h2', {}, `${technique ? `Import into ${technique}: which` : 'Which'} sheets of ${name}?`), h('p', { class: 'help' }, `Each ticked sheet is imported on its own${technique ? ` into ${technique}` : ''}; you check its columns, units and signs next.`),
    h('div', { class: 'preview' }, h('table', { id: 'sheet-list' }, h('thead', {}, h('tr', {}, ['', 'Sheet', 'Rows', 'Columns', 'First cells', 'Remarks'].map(t => h('th', { class: /^(Sheet|First|Rem)/.test(t) ? 'left' : '' }, t)))),
      h('tbody', {}, sheets.map(s => h('tr', { class: s.error ? 'nondata' : '' }, h('td', {}, boxes.find(b => b.name === s.name)?.el), h('td', { class: 'left' }, s.name), h('td', {}, s.rows ?? ''), h('td', {}, s.cols ?? ''),
        h('td', { class: 'left' }, s.error ? '' : (s.text.split('\n').find(Boolean) || '').split('\t').filter(Boolean).slice(0, 5).join(' | ').slice(0, 80)),
        h('td', { class: 'left wrap' }, s.error || [...sheetNotes(s), s.formulas > 0 && `${s.formulas} formulas (not calculated)`].filter(Boolean).join(' '))))))),
    h('div', { class: 'buttons' }, h('button', { type: 'button', id: 'sheets-all', onclick: () => { boxes.forEach(b => { b.el.checked = b.visible; }); update(); } }, 'All visible'), h('span', { class: 'grow' }), h('button', { type: 'button', id: 'sheets-cancel', onclick: () => close(null) }, 'Cancel'), ok)];
});

/* rows: [{label, state, text}] */
export const showReport = rows => dialog('Import report', 'import', close => [h('h2', {}, 'What happened to each file'),
  h('div', { class: 'preview' }, h('table', { id: 'import-report' }, h('thead', {}, h('tr', {}, ['File', 'Result', 'Remarks'].map(t => h('th', { class: 'left' }, t)))), h('tbody', {}, rows.map(r => h('tr', { class: r.state === 'refused' ? 'quarantined' : '' }, h('td', { class: 'left' }, r.label), h('td', { class: 'left' }, r.state), h('td', { class: 'left wrap' }, r.text)))))),
  h('div', { class: 'buttons' }, h('span', { class: 'grow' }), h('button', { type: 'button', id: 'report-close', class: 'primary', onclick: () => close(null) }, 'Close'))]);
/* a button next to the status text, when there is more to say than one line */
export function offerReport(rows) {
  if (rows.length < 2 && !rows.some(r => r.state === 'refused' || r.text)) return;
  document.getElementById('status').append(' ', h('button', { type: 'button', class: 'mini', id: 'import-details', onclick: () => showReport(rows) }, 'Details…'));
}

/* tech: {id, name} of the open technique */
export function dataExportDialog(project, tech, { download, setStatus }) {
  return dialog('Export data', 'import', close => {
    const o = { scope: 'ticked', fmt: 'book', data: true, results: true }, msg = h('p', { class: 'msg error', id: 'xd-error', hidden: true }), count = h('span', { class: 'grow', id: 'xd-count' }), holds = h('ul', { id: 'xd-contents', 'aria-live': 'polite', tabindex: 0, 'aria-label': 'What the file will hold' }), also = h('p', { class: 'msg warn', id: 'xd-also', hidden: true });
    const plan = () => collect(project, { tech: o.scope === 'project' ? null : tech.id, only: o.scope === 'ticked', data: o.data, results: o.results });
    const go = h('button', { type: 'button', id: 'xd-ok', class: 'primary', onclick: async () => {
      go.disabled = true;
      try { const { sheets } = plan(), f = await exportFile(sheets, o.fmt, project.name); download(f.name, f.data, /zip$/.test(f.name) ? 'application/zip' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); close(true); setStatus(`Saved to your download folder as ${f.name}.`); }
      catch (e) { msg.textContent = `Not exported: ${e.message}`; msg.hidden = false; go.disabled = false; }
    } }, 'Export');
    const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const update = () => {
      msg.hidden = also.hidden = true;
      try {
        const c = plan(), { data, results } = c.contents, apart = [...new Set(results.flatMap(r => r.apart))], gone = [...new Set(results.flatMap(r => r.gone))], few = l => `${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more (listed above)` : ''}`;
        count.textContent = `${some(c.data, 'dataset')}, ${some(results.reduce((n, r) => n + r.n, 0), 'result')}`;
        fill(holds, data.length > 0 && h('li', {}, h('b', {}, `Data of ${some(data.length, 'dataset')}: `), data.join(', ')), results.map(r => h('li', {}, h('b', {}, `${r.what}${r.n > 1 ? ` (${r.n})` : ''}: `), r.of.join(', ') || 'settings only')), !data.length && !results.length && h('li', {}, 'Nothing.'));
        also.textContent = [apart.length && `Results also name what is ${tech.id === 'eis' ? 'not plotted' : 'not ticked here'}: ${few(apart)}. "Data of" limits the data only; untick the results to leave all results out.`, gone.length && `Results also name data that are no longer in the project: ${few(gone)}.`].filter(Boolean).join(' '); also.hidden = !also.textContent;
        go.disabled = !(c.data + c.results);
      } catch (e) { count.textContent = ''; fill(holds); msg.textContent = e.message; msg.hidden = false; go.disabled = true; }
    };
    const select = (id, label, k, options) => h('label', {}, label, h('select', { id, value: o[k], onchange: e => { o[k] = e.target.value; update(); } }, Object.entries(options).map(([v, t]) => h('option', { value: v }, t)))), tick = (id, label, k) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', id, checked: o[k], onchange: e => { o[k] = e.target.checked; update(); } }), label);
    setTimeout(update);
    return [h('h2', {}, 'Export data for publication or another program'), h('div', { class: 'fields' }, select('xd-scope', 'Data of', 'scope', { ticked: `${tech.name}: ${tech.id === 'eis' ? 'plotted data' : 'data ticked for calculations'}`, tech: `${tech.name}: all data`, project: 'The whole project' }), select('xd-format', 'As', 'fmt', FORMATS)), tick('xd-data', 'Data: values as used, in the units of the app', 'data'), tick('xd-results', 'All results of this technique or project, with their state and warnings', 'results'),
      h('p', { class: 'help', id: 'xd-holds' }, 'The file will hold:'), holds, also,
      h('p', { class: 'help' }, 'A sheet "Provenance" names the file, checksum, columns, units and signs of every dataset; results name their source files too. Exported data can be imported again. This is not a saved project: to go on working later, use Save project.'), msg,
      h('div', { class: 'buttons' }, count, h('button', { type: 'button', id: 'xd-cancel', onclick: () => close(null) }, 'Cancel'), go)];
  });
}
