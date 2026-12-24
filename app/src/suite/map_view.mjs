// The field maps of a result on the page: the drawing of fieldmap.mjs, and the exact value of the cell under the pointer.
import { h } from '../dom.mjs';
import { svgNode } from '../fit_view.mjs';
import { drawMap, describeCell, stretch } from './fieldmap.mjs';

const nodes = new WeakMap();                                               // a map is drawn once and kept while its result is
function card(m, lines) {
  const d = drawMap(m, { w: 480, h: 290, lines }), svg = svgNode(d.svg), read = h('p', { class: 'meta readout', 'aria-live': 'off' }), k = stretch(m, { w: 480, h: 290 }), nx = m.x.edges.length - 1, ny = m.y.edges.length - 1;
  const hint = `${m.plane}${k && Math.abs(k - 1) > 0.05 ? ` · not to scale: height ×${+k.toPrecision(2)}` : ''} · colours from ${m.scale.from}`; read.textContent = hint; let at = null;
  svg.removeAttribute('width'); svg.removeAttribute('height'); svg.setAttribute('tabindex', '0');
  const show = c => { at = c; read.textContent = c === null ? hint : describeCell(m, c); };
  svg.addEventListener('pointermove', e => { const r = svg.getBoundingClientRect(); show(d.at((e.clientX - r.left) / r.width * d.w, (e.clientY - r.top) / r.height * d.h)); });
  svg.addEventListener('pointerleave', () => show(null)); svg.addEventListener('blur', () => show(null));
  svg.addEventListener('keydown', e => { const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!go) return; e.preventDefault(); const c = at ?? 0, i = Math.min(nx - 1, Math.max(0, c % nx + go[0])), j = Math.min(ny - 1, Math.max(0, Math.floor(c / nx) + go[1])); show(at === null ? 0 : j * nx + i); });
  return h('figure', { class: 'map-card', 'data-field': m.field, 'data-view': m.view }, svg, read);
}
export function mapCards(maps) {
  let box = nodes.get(maps);
  if (!box) {
    const grid = h('div', { class: 'figs maps' }), draw = lines => grid.replaceChildren(...maps.map(m => card(m, lines)));
    draw(false); box = h('div', { id: 'maps' }, h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'map-cells', onchange: e => draw(e.target.checked) }), 'Outline the cells of the solver'), grid, h('p', { class: 'help' }, 'Point at a cell, or use the arrow keys, for its value. All cells are in the CSV file.')); nodes.set(maps, box);
  }
  return box;
}
