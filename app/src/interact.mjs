// Mouse work on a plot: drag = zoom box, Shift+drag = move, wheel = zoom, double-click = reset, click = pick a measured
// point (GI-PICK-01, points only: a place on the line between two rows is not a measurement).
import { h, s as svg } from './dom.mjs';
import { nearestCurve } from '../lib/kpa_curve_picking.mjs';
import { imagePointToData, dragExceeded, axisValueAtFraction } from '../lib/kpa_plot_geometry.mjs';

const RADIUS = 12;

/* on: {pick(seriesId, rowId), describe(seriesId, rowId) -> text lines} */
export function interact(plot, on) {
  const el = plot.svg, tip = h('div', { class: 'tip', hidden: true });
  plot.el.append(tip);
  const pos = e => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const near = p => (plot.screen ? nearestCurve(p, plot.screen, { mode: 'point', radius: RADIUS }) : null);
  const range = () => ({ x: [plot.X.min, plot.X.max], y: [plot.Y.min, plot.Y.max] });
  const setView = v => {
    // refuse views the numbers cannot show (zoomed far below the precision of the data)
    const good = ([a, b], ax) => Number.isFinite(a) && Number.isFinite(b) && b - a > 1e-9 * Math.max(Math.abs(a), Math.abs(b)) && (ax.scale !== 'log' || a > 0);
    if (good(v.x, plot.X) && good(v.y, plot.Y)) { plot.view = v; plot.changed?.(v); plot.draw(); }
  };
  const reset = () => { plot.view = null; plot.changed?.(null); plot.draw(); };
  /* view from fractions of the present axes */
  const byFraction = (x0, x1, y0, y1) => setView({ x: [axisValueAtFraction(x0, plot.X), axisValueAtFraction(x1, plot.X)], y: [axisValueAtFraction(y0, plot.Y), axisValueAtFraction(y1, plot.Y)] });
  const zoom = (k, p) => {
    const [l, t, r, b] = plot.box, fx = p ? (p.x - l) / (r - l) : 0.5, fy = p ? (b - p.y) / (b - t) : 0.5;
    byFraction(fx - fx * k, fx + (1 - fx) * k, fy - fy * k, fy + (1 - fy) * k);
  };
  const inside = p => plot.box && p.x >= plot.box[0] && p.x <= plot.box[2] && p.y >= plot.box[1] && p.y <= plot.box[3];

  let drag = null;
  el.addEventListener('pointerdown', e => {
    const p = pos(e);
    if (e.button !== 0 || !inside(p)) return;
    drag = { p, pan: e.shiftKey, from: range(), X: plot.X, Y: plot.Y, moved: false };
    el.setPointerCapture(e.pointerId);
    tip.hidden = true;
  });
  el.addEventListener('pointermove', e => {
    const p = pos(e);
    if (!drag) return hover(p);
    if (!drag.moved && !dragExceeded(drag.p, p, 4)) return;
    drag.moved = true;
    const [l, t, r, b] = plot.box;
    if (drag.pan) {
      const dx = (drag.p.x - p.x) / (r - l), dy = (p.y - drag.p.y) / (b - t);
      setView({ x: [axisValueAtFraction(dx, drag.X), axisValueAtFraction(1 + dx, drag.X)], y: [axisValueAtFraction(dy, drag.Y), axisValueAtFraction(1 + dy, drag.Y)] });
      return;
    }
    const q = { x: Math.min(r, Math.max(l, p.x)), y: Math.min(b, Math.max(t, p.y)) };
    drag.q = q;
    drag.rect?.remove();
    el.append(drag.rect = svg('rect', { class: 'band', x: Math.min(drag.p.x, q.x), y: Math.min(drag.p.y, q.y), width: Math.abs(q.x - drag.p.x), height: Math.abs(q.y - drag.p.y) }));
  });
  el.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    d.rect?.remove();
    if (!d.moved) { const hit = near(pos(e)); if (hit) on.pick(hit.seriesId, hit.rowId); return; }
    if (d.pan || Math.abs(d.q.x - d.p.x) < 5 || Math.abs(d.q.y - d.p.y) < 5) return;
    const a = imagePointToData(d.p, plot.box, plot.X, plot.Y), b = imagePointToData(d.q, plot.box, plot.X, plot.Y);
    setView({ x: [Math.min(a.x, b.x), Math.max(a.x, b.x)], y: [Math.min(a.y, b.y), Math.max(a.y, b.y)] });
  });
  el.addEventListener('pointercancel', () => { drag?.rect?.remove(); drag = null; });
  el.addEventListener('pointerleave', () => { tip.hidden = true; });
  el.addEventListener('dblclick', reset);
  el.addEventListener('wheel', e => { const p = pos(e); if (!inside(p)) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.25 : 0.8, p); }, { passive: false });

  function hover(p) {
    const hit = inside(p) ? near(p) : null;
    el.classList.toggle('over', !!hit);
    tip.hidden = !hit;
    if (!hit) return;
    tip.replaceChildren(...on.describe(hit.seriesId, hit.rowId).map((t, i) => h(i ? 'div' : 'strong', {}, t)));
    const left = hit.screen.x > plot.width / 2;
    tip.style.left = left ? 'auto' : `${hit.screen.x + 16}px`;
    tip.style.right = left ? `${plot.width - hit.screen.x + 16}px` : 'auto';
    tip.style.top = `${Math.max(24, hit.screen.y)}px`;
  }
  const b = (label, title, fn) => h('button', { type: 'button', title, 'aria-label': `${plot.k.title}: ${title}`, class: 'mini', onclick: fn }, label);
  plot.el.querySelector('figcaption').append(h('span', { class: 'gap' }), b('+', 'Zoom in', () => zoom(0.7)), b('−', 'Zoom out', () => zoom(1 / 0.7)), b('Reset', 'Show all points (or double-click the plot)', reset),
    h('button', { type: 'button', class: 'mini wide-button', title: 'Full width, or back; the zoom stays', 'aria-label': `${plot.k.title}: full width`, 'aria-pressed': 'false', onclick: e => { plot.setWide(!plot.wide); e.currentTarget.setAttribute('aria-pressed', String(plot.wide)); } }, '⤢'));
}
