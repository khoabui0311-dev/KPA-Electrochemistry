// The import dialog for technique data: which column is what, in which unit, with a live preview of the numbers as used.
import { h, fill, afterPointer, keepFocus } from '../dom.mjs';
import { DELIMITERS, REASONS } from '../importer.mjs';
import { show } from '../scale.mjs';
import { KINDS, UNITS, WORKING, readColumns, suggestMapping, suggestLayout, statedMeta, statedUnit, groupsIn } from './columns.mjs';
import { importContext } from '../ui/import_context.mjs';
import { META, metaFor, checkField } from './workflow.mjs';

const PREVIEW = 100;
export const workingUnit = (def, r, role) => (def.q === 'current' ? r.basis[role] : def.q === 'load' ? { P: 'kPa', F: 'N', S: '%', D: 'µm', A: 'V' }[r.basis[role]] : WORKING[def.q]) || '';

export function metaFields(keys, meta, set, prefix, from = {}) {
  return keys.map(k => { const f = META[k], bad = checkField(f, meta[k]).bad, id = `${prefix}-${k}`;
    return h('label', { class: `field${bad ? ' bad' : ''}` }, h('span', {}, f.label), f.type === 'select' ? h('select', { id, value: meta[k] ?? '', onchange: e => set(k, e.target.value) }, h('option', { value: '' }, 'choose…'), f.options.map(([v, t]) => h('option', { value: v }, t))) : h('input', { id, value: meta[k] ?? '', inputmode: 'decimal', onchange: e => set(k, e.target.value.trim()) }), h('span', { class: 'unit' }, f.unit || ''), (bad || from[k]) && h('small', { class: 'hint' }, bad || from[k])); });
}
/* reuse: mapping and meta are those of the file before, shown because something about this file must be confirmed.
   sheet, notes: the worksheet the text comes from, and what to know about it. -> {mapping, meta, same}, {stop: true} or null */
export function datasetDialog({ name, text, kinds, tech, mapping = null, meta = null, batch = 0, reuse = false, sheet, notes = [], techName = tech, file = name }) {
  const editing = !!mapping && !reuse;
  let m = structuredClone(mapping || null), typed = { ...meta }, stated = { meta: {}, from: {} }, same = reuse && batch > 0, r;
  if (!m) {
    // the kind whose needed columns the file names completely; otherwise the first of this technique
    const tries = kinds.map(k => suggestMapping(text, k, suggestLayout(text, sheet))), score = x => { const roles = Object.entries(KINDS[x.kind].roles); return roles.filter(([q, d]) => d.need && !(x.cols[q]?.col >= 0 && x.cols[q].col !== null)).length * -10 + roles.filter(([q]) => x.cols[q] && x.cols[q].col !== null).length; };
    m = tries.reduce((a, b) => (score(b) > score(a) ? b : a));
  }
  return new Promise(resolve => {
    const body = h('div'), dlg = h('dialog', { class: 'import', 'aria-label': `Import ${name}` }, body);
    const close = v => { dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    const redraw = () => { if (dlg.isConnected) keepFocus(draw); }, set = fn => { fn(); afterPointer(redraw); };
    const select = (id, label, value, options, on, bad) => h('label', { class: bad ? 'bad' : '' }, label, h('select', { id, value: value ?? '', onchange: e => set(() => on(e.target.value)) }, h('option', { value: '' }, 'choose…'), options.map(([v, t]) => h('option', { value: v }, t))));
    const tick = (id, label, checked, on) => h('label', { class: 'tick' }, h('input', { id, type: 'checkbox', checked, onchange: e => set(() => on(e.target.checked)) }), label);
    const again = (kind, layout) => { m = suggestMapping(text, kind, layout); typed = {}; };
    function draw() {
      r = readColumns(text, m); stated = statedMeta(name, text, m);
      const t = r.table, bad = f => r.problems.some(p => p.field === f), cols = (t ? t.header : []).map((c, i) => [i, `${i + 1}: ${c || '(no name)'}`]), K = KINDS[m.kind];
      const own = m.sheet === undefined ? {} : { sheet: m.sheet }, layout = { delimiter: m.delimiter, headerLine: m.headerLine, ...own }, now = { ...stated.meta, ...typed }, keys = metaFor(tech, m.kind), scroll = body.querySelector('.preview')?.scrollTop || 0;
      const groups = m.group && t ? groupsIn(text, m) : [], wait = m.group && r.confirms.some(c => !c.done && c.id.startsWith(`formula:${m.group.col}:`));
      fill(body, h('h2', {}, `${editing ? 'Edit mapping' : `Import into ${techName}`}: ${name}`),
        importContext('ds-context', { technique: `${techName}: ${K.name.toLowerCase()}`, file, sheet: m.sheet, uses: Object.entries(K.roles).filter(([q, def]) => def.need || (m.cols[q] && m.cols[q].col !== null)).map(([q, def]) => { const c = m.cols[q] || { col: null }; return [def.label, c.col === null ? null : t?.header[c.col] || `column ${c.col + 1}`, c.unit, c.flip ? 'sign reversed' : '', def.q === 'count']; }) }),
        t && h('p', { class: 'meta' }, [t.meta.format, t.meta.technique, t.meta.started && `started ${t.meta.started}`, `${t.lines} lines`].filter(Boolean).join(' · ')),
        t && t.preamble.length > 0 && h('details', {}, h('summary', {}, `File header (${t.preamble.length} lines)`), h('pre', {}, t.preamble.join('\n'))),
        h('div', { class: 'fields' }, select('ds-kind', 'What is measured', m.kind, kinds.map(k => [k, KINDS[k].name]), v => { if (v) again(v, layout); }),
          m.sheet === undefined && select('ds-delim', 'Separator', m.delimiter, Object.entries(DELIMITERS), v => { if (v) again(m.kind, { delimiter: v, headerLine: m.headerLine ?? 1 }); }),
          h('label', { class: bad('headerLine') ? 'bad' : '' }, m.sheet === undefined ? 'Column names on line' : 'Column names in row', h('input', { id: 'ds-header', type: 'number', min: 0, value: m.headerLine ?? '', onchange: e => set(() => { const v = e.target.value === '' ? null : Math.trunc(+e.target.value); try { again(m.kind, { delimiter: m.delimiter, headerLine: v, ...own }); } catch { m.headerLine = v; } }) })),
          select('ds-decimal', 'Decimal separator', m.decimal, [['.', 'point (1.5)'], [',', 'comma (1,5)']], v => { m.decimal = v || null; }, bad('decimal'))),
        h('div', { class: 'fields' }, Object.entries(K.roles).map(([role, def]) => { const c = m.cols[role] ||= { col: null, unit: null }; return [
          select(`ds-${role}`, `${def.label}${def.need ? '' : ' (if there is one)'}`, c.col, cols, v => { m.cols[role] = v === '' ? { col: null, unit: null } : { col: +v, unit: statedUnit(def.q, t, +v).key }; }, bad(role) && c.col === null),
          c.col !== null && def.q !== 'count' && select(`ds-${role}-unit`, 'Unit', c.unit, Object.keys(UNITS[def.q]).map(u => [u, u]), v => { c.unit = v || null; }, bad(role)),
          c.col !== null && def.flip && h('label', {}, 'Sign', h('select', { id: `ds-${role}-flip`, value: c.flip ? '1' : '', onchange: e => set(() => { c.flip = !!e.target.value; }) }, h('option', { value: '' }, 'as in the file'), h('option', { value: '1' }, 'reversed')))]; }),
          !editing && select('ds-group', 'Several curves in one file: separate by', m.group?.col, cols, v => { m.group = v === '' ? null : { col: +v }; })),
        m.group && h('p', { class: 'meta' }, editing ? `Only rows with "${m.group.value}" in column "${t?.header[m.group.col]}".` : wait ? 'The datasets are listed when you have confirmed the formulas of this column.' : `${groups.length} datasets: ${groups.slice(0, 12).join(', ')}${groups.length > 12 ? ', …' : ''}`),
        keys.length > 0 && !editing && h('div', { class: 'meta-fields' }, h('p', { class: 'help' }, 'About this measurement (can be left empty and filled in later; nothing is assumed):'), metaFields(keys.filter(k => !(m.group && ['rate', 'soc'].includes(k))), now, (k, v) => set(() => { typed[k] = v; }), 'ds-meta', stated.from)),
        h('div', { class: 'messages', id: 'ds-messages' }, r.problems.map(p => h('p', { class: 'msg error' }, p.text)),
          r.confirms.map(c => h('div', { class: 'msg warn' }, c.text, ' ', tick(`ds-ack-${c.id}`, 'Yes, use my choice', c.done, v => { m.ack = v ? [...m.ack, c.id] : m.ack.filter(x => x !== c.id); }))), [...notes, ...r.warnings].map(w => h('p', { class: 'msg warn' }, w))),
        t && preview(t),
        h('div', { class: 'buttons' }, h('span', { id: 'ds-count', class: 'grow' }, r.problems.length ? '' : `${r.n.ok} rows used, ${r.n.bad} not usable${r.n.blank ? `, ${r.n.blank} blank` : ''}`),
          batch > 0 && tick('ds-same', `Use this mapping for the next ${batch} file${batch > 1 ? 's' : ''} with the same columns`, same, v => { same = v; }),
          batch > 0 && h('button', { type: 'button', id: 'ds-stop', onclick: () => close({ stop: true }) }, 'Cancel all remaining'),
          h('button', { type: 'button', id: 'ds-cancel', onclick: () => close(null) }, 'Cancel'),
          h('button', { type: 'button', id: 'ds-ok', class: 'primary', disabled: !r.ready, onclick: () => { r = readColumns(text, m); if (r.ready) close({ mapping: m, meta: typed, same }); else redraw(); } }, editing ? 'Apply' : `Import into ${techName}`)));
      const p = body.querySelector('.preview'); if (p) p.scrollTop = scroll;
    }
    function preview(t) {
      const roles = Object.keys(r.cols), at = new Map(r.line.map((l, i) => [l, i])), used = Object.fromEntries(roles.map(q => [m.cols[q].col, KINDS[m.kind].roles[q].label]));
      const list = t.records.filter((x, i) => i < PREVIEW || r.reason[at.get(x.line)]).slice(0, 2 * PREVIEW);
      return h('div', { class: 'preview' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Line'), t.header.map((c, i) => h('th', { class: used[i] ? 'used' : '' }, c, used[i] && h('small', {}, used[i]))), roles.map(q => h('th', { class: 'out' }, `${KINDS[m.kind].roles[q].label} (${workingUnit(KINDS[m.kind].roles[q], r, q)})`.replace(' ()', ''))), h('th', {}, 'Row'))),
        h('tbody', {}, list.map(x => { const i = at.get(x.line), why = i === undefined ? null : r.reason[i]; return h('tr', { class: why ? 'quarantined' : i === undefined ? 'nondata' : '' }, h('td', {}, x.line), t.header.map((_, k) => h('td', { class: used[k] ? 'used' : '' }, x.cells[k] ?? '')), roles.map(q => h('td', { class: 'out' }, i === undefined ? '' : show(r.cols[q][i]))), h('td', {}, why ? REASONS[why] : i === undefined ? (x.units ? 'units line' : 'not in this dataset') : 'ok')); }))),
        list.length < t.records.length && h('p', { class: 'meta' }, `Preview: ${list.length} of ${t.records.length} lines. All lines are imported.`));
    }
    document.body.append(dlg); draw(); dlg.showModal();
  });
}
