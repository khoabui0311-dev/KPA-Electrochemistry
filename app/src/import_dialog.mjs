// The import dialog: how the file is read, with a live preview. Resolves with the settings, or null when cancelled.
import { h, fill, afterPointer, keepFocus } from './dom.mjs';
import { importContext } from './ui/import_context.mjs';
import { suggest, suggestColumns, review, DELIMITERS, F_UNITS, Z_UNITS, REASONS } from './importer.mjs';

const UNIT_TEXT = { ohm: 'Ω', mohm: 'mΩ', kohm: 'kΩ', Mohm: 'MΩ' };
const fmt = v => (v === null ? '' : String(+v.toPrecision(7)));
const PREVIEW = 200;

/* settings with editing = false: those of the file before, shown because something about this file must be confirmed.
   sheet, notes: the worksheet the text comes from, and what to know about it. -> {settings, same}, {stop: true} or null */
export function importDialog({ name, text, settings = null, batch = 0, editing = false, sheet, notes = [], file = name }) {
  let s = structuredClone(settings || suggest(text, sheet)), same = !!settings && !editing && batch > 0, r;
  return new Promise(resolve => {
    const body = h('div'), dlg = h('dialog', { class: 'import', 'aria-label': `Import ${name}` }, body);
    const close = v => { dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });

    const redraw = () => { if (dlg.isConnected) keepFocus(draw); };
    const set = fn => { fn(); afterPointer(redraw); };
    const select = (id, label, value, options, onchange, bad) => h('label', { class: bad ? 'bad' : '' }, label,
      h('select', { id, value: value ?? '', onchange: e => set(() => onchange(e.target.value)) }, h('option', { value: '' }, 'choose…'), options.map(([v, t]) => h('option', { value: v }, t))));
    const tick = (id, text, checked, onchange) => h('label', { class: 'tick' }, h('input', { id, type: 'checkbox', checked, onchange: e => set(() => onchange(e.target.checked)) }), text);

    function draw() {
      r = review(text, s);
      const t = r.table, bad = f => r.problems.some(p => p.field === f);
      const cols = (t ? t.header : []).map((c, i) => [i, `${i + 1}: ${c || '(no name)'}`]);
      const col = role => v => { s[role].col = v === '' ? null : +v; if (role !== 'cycle' && s[role].col !== null) Object.assign(s[role], fresh(role, s[role].col)); };
      const relayout = () => { const keep = s.headerLine; s = suggestColumns(text, { delimiter: s.delimiter, headerLine: keep, sheet: s.sheet }); };
      const zUnits = Object.keys(Z_UNITS).map(u => [u, UNIT_TEXT[u]]);
      const scroll = body.querySelector('.preview')?.scrollTop || 0;
      fill(body,
        h('h2', {}, `${editing ? 'Edit mapping' : 'Import into EIS'}: ${name}`),
        importContext('im-context', { technique: 'EIS (impedance)', file, sheet: s.sheet, uses: [
          s.nyquistOnly && s.f.col === null ? null : ['Frequency', s.f], ['Re(Z)', s.re], ['Im(Z)', s.im, { neg: 'holds −Im(Z)', im: 'holds Im(Z)' }[s.im.sign] || 'sign not chosen'], s.cycle.col !== null && ['Cycle number', s.cycle, '', true]].filter(Boolean)
          .map(([q, c, remark, plain]) => [q, c.col === null ? null : t?.header[c.col] || `column ${c.col + 1}`, UNIT_TEXT[c.unit] || c.unit, remark, plain]) }),
        t && h('p', { class: 'meta' }, [t.meta.format, t.meta.technique, t.meta.started && `started ${t.meta.started}`, `${t.lines} lines`].filter(Boolean).join(' · ')),
        t && t.preamble.length > 0 && h('details', {}, h('summary', {}, `File header (${t.preamble.length} lines)`), h('pre', {}, t.preamble.join('\n'))),
        h('div', { class: 'fields' },
          s.sheet === undefined && select('im-delim', 'Separator', s.delimiter, Object.entries(DELIMITERS), v => { if (v) { s.delimiter = v; if (s.headerLine === null) s.headerLine = 1; relayout(); } }),
          h('label', { class: bad('headerLine') ? 'bad' : '' }, s.sheet === undefined ? 'Column names on line' : 'Column names in row', h('input', { id: 'im-header', type: 'number', min: 0, value: s.headerLine ?? '', onchange: e => set(() => { s.headerLine = e.target.value === '' ? null : Math.trunc(+e.target.value); try { relayout(); } catch { /* review() reports it */ } }) })),
          select('im-decimal', 'Decimal separator', s.decimal, [['.', 'point (1.5)'], [',', 'comma (1,5)']], v => { s.decimal = v || null; }, bad('decimal'))),
        h('div', { class: 'fields' },
          select('im-f', 'Frequency', s.f.col, cols, col('f'), bad('f') && s.f.col === null),
          select('im-f-unit', 'Unit', s.f.unit, Object.keys(F_UNITS).map(u => [u, u]), v => { s.f.unit = v || null; }, bad('f') && s.f.col !== null),
          select('im-re', 'Re(Z)', s.re.col, cols, col('re'), bad('re') && s.re.col === null),
          select('im-re-unit', 'Unit', s.re.unit, zUnits, v => { s.re.unit = v || null; }, bad('re') && s.re.col !== null),
          select('im-im', 'Im(Z)', s.im.col, cols, col('im'), bad('im') && s.im.col === null),
          select('im-im-unit', 'Unit', s.im.unit, zUnits, v => { s.im.unit = v || null; }, bad('im') && s.im.col !== null && !s.im.unit),
          select('im-sign', 'The column holds', s.im.sign, [['im', 'Im(Z)'], ['neg', '−Im(Z)']], v => { s.im.sign = v || null; }, bad('im') && !s.im.sign),
          select('im-cycle', 'Cycle number', s.cycle.col, cols, v => { col('cycle')(v); delete s.cycle.label; }),
          (r.cycleLabels || s.cycle.label) && select('im-cycle-as', 'Read the cycle column as', s.cycle.label ? 'label' : 'number', [['number', 'number (1.1 = 1.10)'], ['label', 'text (1.1 and 1.10 apart)']], v => { if (v === 'label') s.cycle.label = true; else delete s.cycle.label; })),
        (s.f.col === null || s.nyquistOnly) && tick('im-nof', 'This file has no frequency column (Nyquist plot only)', s.nyquistOnly, v => { s.nyquistOnly = v; if (v) s.f = { col: null, unit: null }; }),
        (s.splitRestarts || r.spectra.some(x => x.restarts.length)) && tick('im-split', 'Split into spectra where the frequency restarts', s.splitRestarts, v => { s.splitRestarts = v; }),
        h('div', { class: 'messages', id: 'im-messages' },
          r.problems.map(p => h('p', { class: 'msg error' }, p.text)),
          r.confirms.map(c => h('div', { class: 'msg warn' }, c.text, ' ', tick(`im-ack-${c.id}`, 'Yes, use my choice', c.done, v => { s.acknowledged = v ? [...s.acknowledged, c.id] : s.acknowledged.filter(x => x !== c.id); }))),
          [...notes, ...r.warnings].map(w => h('p', { class: 'msg warn' }, w))),
        t && preview(t),
        h('div', { class: 'buttons' },
          h('span', { id: 'im-count', class: 'grow' }, r.problems.length ? '' : `${r.spectra.length} spectr${r.spectra.length === 1 ? 'um' : 'a'}: ${r.nOk} rows used, ${r.nBad} not usable${r.nBlank ? `, ${r.nBlank} blank` : ''}`),
          batch > 0 && !editing && tick('im-same', `Use these settings for the next ${batch} file${batch > 1 ? 's' : ''} with the same columns`, same, v => { same = v; }),
          batch > 0 && !editing && h('button', { type: 'button', id: 'im-stop', onclick: () => close({ stop: true }) }, 'Cancel all remaining'),
          h('button', { type: 'button', id: 'im-cancel', onclick: () => close(null) }, 'Cancel'),
          h('button', { type: 'button', id: 'im-ok', class: 'primary', disabled: !r.ready, onclick: () => { r = review(text, s); if (r.ready) close({ settings: s, same }); else redraw(); } }, editing ? 'Apply' : 'Import into EIS')));
      const p = body.querySelector('.preview'); if (p) p.scrollTop = scroll;
    }
    // the unit and sign written in the file for a newly chosen column
    function fresh(role, c) {
      const probe = suggestColumns(text, { delimiter: s.delimiter, headerLine: s.headerLine, sheet: s.sheet, only: { [role]: c } });
      return role === 'im' ? { unit: probe.im.unit, sign: probe.im.sign } : { unit: probe[role].unit };
    }
    function preview(t) {
      const used = { [s.f.col]: 'f', [s.re.col]: 'Re', [s.im.col]: s.im.sign === 'neg' ? '−Im' : 'Im', [s.cycle.col]: 'cycle' };
      const rows = t.records.map((rec, i) => [rec, r.rows[i]]);
      // unusable rows are always shown, also beyond the first lines
      const show = rows.filter(([, x], i) => i < PREVIEW || x?.status === 'quarantined').slice(0, 2 * PREVIEW);
      return h('div', { class: 'preview' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Line'), t.header.map((c, i) => h('th', { class: used[i] ? 'used' : '' }, c, used[i] && h('small', {}, used[i]))), h('th', { class: 'out' }, 'f (Hz)'), h('th', { class: 'out' }, 'Re(Z) (Ω)'), h('th', { class: 'out' }, 'Im(Z) (Ω)'), h('th', {}, 'Row'))),
        h('tbody', {}, show.map(([rec, x]) => h('tr', { class: x?.status || '' }, h('td', {}, rec.line), t.header.map((_, i) => h('td', { class: used[i] ? 'used' : '' }, rec.cells[i] ?? '')),
          h('td', { class: 'out' }, fmt(x?.f ?? null)), h('td', { class: 'out' }, fmt(x?.re ?? null)), h('td', { class: 'out' }, fmt(x?.im ?? null)),
          h('td', {}, x?.status === 'ok' ? 'ok' : (x?.reason ? REASONS[x.reason] : 'waiting') + (rec.cells.length > t.header.length ? `: ${rec.cells.slice(t.header.length).join(' ')}` : ''))))),
        ), show.length < rows.length && h('p', { class: 'meta' }, `Preview: ${show.length} of ${rows.length} lines. All lines are imported.`));
    }
    document.body.append(dlg);
    draw();
    dlg.showModal();
  });
}

/* Paste dialog: resolves with {name, text} or null. */
export function pasteDialog(technique) {
  return new Promise(resolve => {
    const area = h('textarea', { id: 'paste-text', rows: 14, cols: 80, placeholder: 'Paste cells from Excel, Origin or EC-Lab here, with the column names if possible' });
    const name = h('input', { id: 'paste-name', value: 'Pasted data' });
    const close = v => { dlg.remove(); resolve(v); };
    const dlg = h('dialog', { 'aria-label': 'Paste data' }, h('h2', {}, technique ? `Paste data into ${technique}` : 'Paste data'), h('div', { class: 'fields' }, h('label', {}, 'Name', name)), area,
      h('div', { class: 'buttons' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancel'),
        h('button', { type: 'button', id: 'paste-ok', class: 'primary', onclick: () => { if (area.value.trim()) close({ name: name.value.trim() || 'Pasted data', text: area.value }); else area.focus(); } }, 'Next')));
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    document.body.append(dlg);
    dlg.showModal();
    area.focus();
  });
}
