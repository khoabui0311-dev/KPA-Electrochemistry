// Dataset list: tick to plot, click to make active, double-click (or F2) to rename.
import { h, s, fill } from './dom.mjs';
import { styleOf, markerPath } from './style.mjs';

/* own: {open, dash, line: false, marker: false} of one curve, where it differs from the style of the slot */
export const swatch = (slot, own = {}) => {
  const st = { ...styleOf(slot), ...own };
  return s('svg', { class: 'swatch', width: 26, height: 14, 'aria-hidden': 'true' }, st.line !== false && s('line', { x1: 0, x2: 26, y1: 7, y2: 7, stroke: st.color, 'stroke-width': 2, 'stroke-dasharray': st.dash }), st.marker !== false && s('path', { d: markerPath(st.marker, 13, 7, 4.5), fill: st.open ? '#fff' : st.color, stroke: st.color, 'stroke-width': 1.5 }));
};

export function renderSidebar(el, { project, activeId, badge = () => null }, on) {
  const all = project.spectra.length > 0 && project.spectra.every(x => x.visible);
  fill(el,
    h('div', { class: 'side-head' }, h('h2', {}, `Samples (${project.spectra.length})`),
      project.spectra.length > 1 && h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'show-all', checked: all, onchange: e => on.showAll(e.target.checked) }), 'plot all')),
    h('ul', { id: 'datasets' }, project.spectra.map(x => {
      const bad = x.rows.filter(r => r.status !== 'ok').length, imp = project.imports.find(i => i.id === x.importId), file = project.files.find(f => f.id === imp.fileId);
      const start = () => rename(x, li, on);
      const li = h('li', { class: x.id === activeId ? 'active' : '', 'data-id': x.id },
        h('input', { type: 'checkbox', checked: x.visible, 'aria-label': `Plot ${x.name}`, onchange: e => on.show(x.id, e.target.checked) }),
        h('button', { type: 'button', class: 'pick', 'aria-pressed': String(x.id === activeId), title: `${x.name}\nFile: ${file.name}`, onclick: () => on.activate(x.id), ondblclick: start, onkeydown: e => { if (e.key === 'F2') start(); } },
          swatch(x.slot), h('span', { class: 'name' }, x.name),
          h('small', {}, `${x.rows.length - bad} points${bad ? ` · ${bad} unusable` : ''}${file.source === 'demo' ? ' · synthetic demo' : ''}`), badge(x)));
      return li;
    })));
}
function rename(x, li, on) {
  const input = h('input', { value: x.name, 'aria-label': 'New name', class: 'rename' });
  let done = false;
  const end = ok => { if (done) return; done = true; const v = input.value.trim(); on.rename(x.id, ok && v ? v : x.name); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
  input.addEventListener('blur', () => end(true));
  li.querySelector('.pick').replaceWith(input);
  input.focus(); input.select();
}
