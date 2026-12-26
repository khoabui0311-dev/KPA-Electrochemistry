// Nyquist and Bode plots (SVG). Coordinates: GI-GEOMETRY-01; |Z| and phase: EIS-01.
import { s as svg, h, fill } from './dom.mjs';
import { spectrum as toEis, bode } from '../lib/kpa_eis.mjs';
import { dataToImagePoint } from '../lib/kpa_plot_geometry.mjs';
import { limits, equalAxes, ticks, ohmUnit, tickText, siText } from './scale.mjs';
import { styleOf, markerPath } from './style.mjs';
import { simplify } from './simplify.mjs';

/* the points of a spectrum for one plot, in acquisition order: {rowId, x, y, breakBefore}. An unusable row breaks the line. */
export function points(rows, kind) {
  const out = [];
  let gap = false;
  for (const r of rows) {
    if (r.status !== 'ok') { gap = true; continue; }
    if (kind === 'nyquist') out.push({ rowId: r.rowId, x: r.re, y: -r.im + 0, breakBefore: gap });
    else if (r.f > 0) out.push({ rowId: r.rowId, f: r.f, re: r.re, im: r.im, breakBefore: gap });
    else continue;
    gap = false;
  }
  if (kind === 'nyquist' || !out.length) return out;
  const b = bode(toEis(out.map(p => p.f), out.map(p => p.re), out.map(p => p.im)));
  return out.map((p, i) => ({ rowId: p.rowId, x: b.f[i], y: kind === 'mod' ? b.mod[i] : b.phase[i], breakBefore: p.breakBefore })).filter(p => kind !== 'mod' || p.y > 0);
}

/* a calculated curve [{f, re, im}] as plot points */
export const curvePoints = (list, kind) => list.map(p => (kind === 'nyquist' ? { x: p.re, y: -p.im } : { x: p.f, y: kind === 'mod' ? Math.hypot(p.re, p.im) : Math.atan2(p.im, p.re) * 180 / Math.PI }));

const KINDS = {
  nyquist: { title: 'Nyquist', x: { scale: 'linear' }, y: { scale: 'linear' }, xLabel: u => `Z′ (${u})`, yLabel: u => `−Z″ (${u})`, zero: true },
  mod: { title: 'Bode: modulus', x: { scale: 'log' }, y: { scale: 'log' }, xLabel: () => 'Frequency (Hz)', yLabel: u => `|Z| (${u})` },
  phase: { title: 'Bode: phase', x: { scale: 'log' }, y: { scale: 'linear' }, xLabel: () => 'Frequency (Hz)', yLabel: () => 'Phase of Z (°)' },
};
let uid = 0;
/* a line with many points carries no markers; points without a line are always drawn, or they would not be seen at all */
export const showsMarkers = (q, n) => q.markers !== false && (n <= 400 || q.line === false);
const ALL = 4000;                                        // up to here every point is drawn

export class Plot {
  constructor(kind, { height = 300 } = {}) {
    // kind: a name above, or a description {id, title, x: {scale}, y: {scale}, xLabel, yLabel, zero} of another plot
    this.k = typeof kind === 'object' ? kind : KINDS[kind]; this.kind = kind = typeof kind === 'object' ? kind.id : kind; this.height = height; this.series = []; this.view = null; this.equal = kind === 'nyquist';
    this.clip = `clip${++uid}`;
    this.svg = svg('svg', { class: 'plot', role: 'img', 'aria-label': `${this.k.title} plot`, height });
    this.el = h('figure', { id: `plot-${kind}` }, h('figcaption', {}, h('span', {}, this.k.title)), this.svg);
    new ResizeObserver(() => { if (this.svg.clientWidth && this.svg.clientWidth !== this.width) this.draw(); }).observe(this.svg);
  }
  /* the whole width of the page, and higher; zoom and axes stay as they are */
  setWide(on) { this.base ||= this.height; this.wide = on; this.height = on ? Math.max(this.base, Math.min(620, Math.round(window.innerHeight * 0.68))) : this.base; this.svg.setAttribute('height', this.height); this.el.classList.toggle('wide', on); this.draw(); }
  /* another height for the narrow size, e.g. to fit the window */
  setHeight(v) { if (this.base === v && (this.wide || this.height === v)) return; this.base = v; if (!this.wide) { this.height = v; this.svg.setAttribute('height', v); this.draw(); } }
  /* series: [{id, slot, points, active}] */
  update(series, extra = {}) { this.series = series; Object.assign(this, extra); this.draw(); }
  auto() {
    const all = this.series.flatMap(q => q.points), x = all.map(p => p.x), y = all.map(p => p.y);
    if (this.k.zero && all.length) { y.push(0); for (const m of this.marks || []) x.push(m.x); }
    return { x: limits(x, this.k.x.scale), y: limits(y, this.k.y.scale) };
  }
  /* the points in and next to the view, on the screen: {all, line}. Of a long line only the points are left out that lie on the
     drawn line to a quarter of a pixel, so a loop keeps its shape; of many points without a line those on the same pixel */
  onScreen(list, q) {
    const log = [this.X.scale === 'log', this.Y.scale === 'log'], n = list.length, { min, max } = this.X, inside = p => p.x >= min && p.x <= max, all = []; let gap = false;
    for (let i = 0; i < n; i++) {
      const p = list[i]; if (p.breakBefore) gap = true;                       // a gap stays when its first point is left out
      if (!(log[0] && !(p.x > 0)) && !(log[1] && !(p.y > 0)) && (n <= ALL || inside(p) || (i && inside(list[i - 1])) || (i < n - 1 && inside(list[i + 1])))) { all.push({ ...this.at(p), rowId: p.rowId, breakBefore: gap }); gap = false; } else if (n > ALL) gap = true;
    }
    if (all.length <= ALL) return { all, line: all };
    if (q.line === false) { const seen = new Set(), line = all.filter(p => { const k = `${Math.round(p.x)} ${Math.round(p.y)}`; return !seen.has(k) && seen.add(k); }); return { all, line }; }
    /* first the lowest and highest point of every run in one half-pixel column, then the points on a line */
    const keep = []; for (let a = 0; a < all.length;) { let b = a, lo = a, hi = a; const c = Math.round(2 * all[a].x); while (b + 1 < all.length && !all[b + 1].breakBefore && Math.round(2 * all[b + 1].x) === c) { b++; if (all[b].y < all[lo].y) lo = b; if (all[b].y > all[hi].y) hi = b; } keep.push(...[...new Set([a, lo, hi, b])].sort((x, y) => x - y)); a = b + 1; }
    const run = keep.map(i => all[i]); return { all, line: simplify(run.map(p => p.x), run.map(p => p.y), 0.25, i => run[i].breakBefore).map(i => run[i]) };
  }
  draw() {
    const w = this.width = this.svg.clientWidth;
    if (!w) return;
    const box = this.box = [62, 8, w - 14, this.height - 40];
    if (box[2] <= box[0] + 20) return;
    let { x, y } = this.view || this.auto();
    if (this.equal) [x, y] = equalAxes(x, y, box);
    this.X = { min: x[0], max: x[1], scale: this.k.x.scale }; this.Y = { min: y[0], max: y[1], scale: this.k.y.scale };
    this.at = p => dataToImagePoint(p, box, this.X, this.Y);
    const g = [], ux = this.kind === 'nyquist' ? ohmUnit([...x, ...y]) : { f: 1, u: '' }, uy = { f: 1, u: 'Ω' };
    const small = this.kind === 'nyquist' ? ux : uy;                          // one unit on both Nyquist axes
    const xs = this.X.scale === 'log' ? ticks(x, 'log', Math.max(3, w / 90)) : ticks([x[0] / ux.f, x[1] / ux.f], 'linear', Math.max(3, w / 90)).map(v => v * ux.f);
    const ys = this.Y.scale === 'log' ? ticks(y, 'log', this.height / 55) : ticks([y[0] / small.f, y[1] / small.f], 'linear', Math.max(this.k.minTicks || 0, this.height / 55)).map(v => v * small.f);
    for (const v of xs) { const p = this.at({ x: v, y: y[0] }); g.push(svg('line', { class: 'grid', x1: p.x, x2: p.x, y1: box[1], y2: box[3] }), svg('text', { x: p.x, y: box[3] + 15, 'text-anchor': 'middle' }, this.X.scale === 'log' ? siText(v) : tickText(v / ux.f))); }
    for (const v of ys) { const p = this.at({ x: x[0], y: v }); g.push(svg('line', { class: 'grid', x1: box[0], x2: box[2], y1: p.y, y2: p.y }), svg('text', { x: box[0] - 6, y: p.y + 4, 'text-anchor': 'end' }, this.Y.scale === 'log' ? siText(v) : tickText(+(v / small.f).toPrecision(8)))); }
    if (this.Y.scale === 'linear' && y[0] < 0 && y[1] > 0) { const p = this.at({ x: x[0], y: 0 }); g.push(svg('line', { class: 'zero', x1: box[0], x2: box[2], y1: p.y, y2: p.y })); }
    g.push(svg('rect', { class: 'frame', x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] }),
      svg('text', { class: 'label', x: (box[0] + box[2]) / 2, y: this.height - 6, 'text-anchor': 'middle' }, this.k.xLabel(ux.u)),
      svg('text', { class: 'label', transform: `translate(14 ${(box[1] + box[3]) / 2}) rotate(-90)`, 'text-anchor': 'middle' }, this.k.yLabel(small.u)),
      svg('clipPath', { id: this.clip }, svg('rect', { x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] })));
    const data = svg('g', { 'clip-path': `url(#${this.clip})` });
    this.screen = [...this.series].sort((a, b) => !!a.active - !!b.active).map(q => {
      const look = styleOf(q.slot), st = { ...look, color: q.color || look.color, open: q.open ?? look.open, dash: q.dash === undefined ? look.dash : q.dash };
      const { all, line: pts } = this.onScreen(q.points, q), marks = showsMarkers(q, all.length);
      const d = pts.map((p, i) => `${i && !p.breakBefore ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');
      data.append(svg('g', { 'data-series': q.id },
        q.line !== false && svg('path', { d, fill: 'none', stroke: st.color, 'stroke-width': q.active ? 2 : 1.5, 'stroke-dasharray': st.dash }),
        q.name && svg('title', {}, q.name), marks && pts.map(p => svg('path', { d: markerPath(st.marker, p.x, p.y, q.active ? 4.5 : 3.8), fill: st.open ? '#fff' : st.color, stroke: st.open || q.plain ? st.color : '#fff', 'stroke-width': st.open ? 1.5 : q.plain ? 0 : 0.8, class: q.dim?.has(p.rowId) ? 'dim' : null, 'data-row': p.rowId }))));
      return { id: q.id, points: all.filter(p => p.rowId !== undefined).map(p => ({ ...p, visible: p.x >= box[0] && p.x <= box[2] && p.y >= box[1] && p.y <= box[3] })) };
    });
    for (const c of this.curves || []) {                                     // fitted curves: a plain dark line over the points
      const pts = c.points.filter(p => (this.X.scale !== 'log' || p.x > 0) && (this.Y.scale !== 'log' || p.y > 0)).map(p => this.at(p));
      data.append(svg('path', { class: 'fitline', 'data-fit': c.id, d: pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(''), fill: 'none', 'stroke-dasharray': c.stale ? '3 3' : null }, svg('title', {}, c.name)));
    }
    for (const m of this.marks || []) {                                      // resistance used for a result, on the Z′ axis
      if (m.x < x[0] || m.x > x[1] || y[0] > 0 || y[1] < 0) continue;
      const p = this.at({ x: m.x, y: 0 }), c = styleOf(m.slot).color;
      data.append(svg('g', { class: `mark${m.stale ? ' stale' : ''}` }, svg('title', {}, m.name), svg('path', { d: `M${p.x} ${p.y + 2}l7 13h-14Z`, fill: m.stale ? '#fff' : c, stroke: c, 'stroke-width': 1.5 })));
    }
    const sel = this.selected && this.screen.find(q => q.id === this.selected.id)?.points.find(p => p.rowId === this.selected.rowId);
    if (sel) data.append(svg('circle', { class: 'picked', cx: sel.x, cy: sel.y, r: 8 }));
    g.push(data);
    if (!this.series.some(q => q.points.length)) g.push(svg('text', { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, 'text-anchor': 'middle' }, this.k.empty || (this.kind === 'nyquist' ? 'No sample is plotted' : 'No sample with frequencies is plotted')));
    fill(this.svg, g);
  }
}
