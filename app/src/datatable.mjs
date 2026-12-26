// The data table of one spectrum: every row of the file that belongs to it, as read and as used.
import { h, fill } from './dom.mjs';
import { REASONS } from './importer.mjs';
import { points } from './plots.mjs';
import { show } from './scale.mjs';

/* cells: Map line -> original cells; header: column names of the file */
export function renderTable(el, { spectrum: x, header, cells, selected, dim }, onPick) {
  const mod = new Map(points(x.rows, 'mod').map(p => [p.rowId, p.y])), phase = new Map(points(x.rows, 'phase').map(p => [p.rowId, p.y]));
  const body = h('tbody', {}, x.rows.map(r => {
    const m = r.status === 'ok' ? mod.get(r.rowId) ?? Math.hypot(r.re, r.im) : null, ph = r.status === 'ok' ? phase.get(r.rowId) ?? Math.atan2(r.im, r.re) * 180 / Math.PI : null;
    const c = cells?.get(r.line) || [];
    return h('tr', { 'data-row': r.rowId, class: [r.status, r.rowId === selected ? 'selected' : '', dim?.has(r.rowId) ? 'dim' : ''].filter(Boolean).join(' '), 'aria-selected': String(r.rowId === selected), title: r.status === 'ok' ? null : REASONS[r.reason], onclick: () => onPick(r.rowId) },
      h('td', {}, r.line), h('td', { class: 'out' }, show(r.f)), h('td', { class: 'out' }, show(r.re)), h('td', { class: 'out' }, show(r.im)), h('td', { class: 'out' }, show(m)), h('td', { class: 'out' }, show(ph)),
      h('td', {}, r.status === 'ok' ? 'ok' : REASONS[r.reason]), header.map((_, i) => h('td', { class: 'raw' }, c[i] ?? '')));
  }));
  const wrap = h('div', { class: 'table-wrap', tabindex: 0, 'aria-label': `Data of ${x.name}`, onkeydown: e => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !x.rows.length) return;
    e.preventDefault();
    const at = x.rows.findIndex(r => r.rowId === selected), next = x.rows[Math.min(x.rows.length - 1, Math.max(0, at + step))];
    onPick(next.rowId);
  } }, h('table', { id: 'data-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Line'), ['f (Hz)', 'Re(Z) (Ω)', 'Im(Z) (Ω)', '|Z| (Ω)', 'Phase (°)'].map(t => h('th', { class: 'out' }, t)), h('th', {}, 'Row'), header.map(t => h('th', { class: 'raw' }, t, h('small', {}, 'in file'))))), body));
  const top = el.querySelector('.table-wrap')?.scrollTop ?? 0, had = el.contains(document.activeElement);
  fill(el, wrap);
  wrap.scrollTop = top;
  if (had) wrap.focus({ preventScroll: true });
  const row = selected && body.querySelector('.selected');
  if (row) { const a = row.offsetTop, H = wrap.clientHeight; if (a < wrap.scrollTop + 40) wrap.scrollTop = a - 60; else if (a + row.offsetHeight > wrap.scrollTop + H) wrap.scrollTop = a - H / 2; }
}
