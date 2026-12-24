// One figure as SVG text, for the screen and for files. No DOM. Lengths are in points (1/72 inch), so the size on paper is
// exact; colours, markers and ticks are those of the screen plots, and points are placed by GI-GEOMETRY-01.
import { dataToImagePoint } from '../lib/kpa_plot_geometry.mjs';
import { limits, equalAxes, ticks, tickText, siText } from './scale.mjs';
import { styleOf, markerPath } from './style.mjs';

export const PT = 72 / 25.4;                                                  // points per mm
export const STYLE = { widthMm: 85, heightMm: 70, font: 'Arial, Helvetica, sans-serif', fontPt: 8, linePt: 1, markerPt: 2.2, lines: true, markers: true, grid: false, legend: true, background: true };
// eslint-disable-next-line no-control-regex
export const xml = v => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const el = (tag, a, body = '') => `<${tag}${Object.entries(a).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` ${k}="${xml(typeof v === 'number' ? +v.toFixed(3) : v)}"`).join('')}>${body}</${tag}>`;
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/* 0.0025 -> 2.5×10⁻³; for quantities whose unit takes no prefix */
const powerText = v => { if (v >= 0.01 && v < 1e4) return String(+v.toPrecision(3)); const [m, e] = (+v.toPrecision(3)).toExponential().split('e'); return `${m === '1' ? '' : `${m}×`}10${e < 0 ? '⁻' : ''}${[...String(Math.abs(e))].map(c => SUP[c]).join('')}`; };
const textWidth = (t, pt) => [...String(t)].reduce((w, c) => w + (/[ilIj.,:;'| ()−-]/.test(c) ? 0.34 : /[mwMW%Ω]/.test(c) ? 0.88 : 0.58), 0) * pt;

/* text in lines of at most len points; words longer than a line are cut */
const wrapped = (t, pt, len) => { const out = ['']; for (let w of String(t).split(/\s+/)) { while (textWidth(w, pt) > len) { let n = 1; while (textWidth(w.slice(0, n + 1), pt) <= len) n++; if (out.at(-1)) out.push(''); out[out.length - 1] = w.slice(0, n); out.push(''); w = w.slice(n); } const s = out.at(-1) ? `${out.at(-1)} ${w}` : w; if (textWidth(s, pt) <= len) out[out.length - 1] = s; else out.push(w); } return out.filter(Boolean); };

/* spec: {panels: [{x: {label, scale, lim}, y: {label, scale, lim}, equal, zero, weight, series: [...]}], metadata, remarks: [text written under the panels]}
   series: {id, name, slot, points: [{x, y, rowId, breakBefore, open, err}], line, markers, dash, width, legend, plain (many markers on one place: no white outline)}
   lim: [min, max] with null for automatic. -> {svg, width, height (pt), panels: [{box, X, Y, clipped, dropped}]} */
export function figure(spec, options = {}) {
  const st = { ...STYLE, ...options }, w = st.widthMm * PT, h = st.heightMm * PT, fs = st.fontPt, out = [], done = [];
  if (!(w > 0 && h > 0)) throw new Error('The figure needs a width and a height.');
  // legend above the panels, wrapped to the width
  const entries = [], seen = new Set();
  if (st.legend) for (const p of spec.panels) for (const s of p.series) if (s.legend !== false && s.points.length && !seen.has(s.name)) { seen.add(s.name); entries.push(s); }
  let lx = 0, ly = 0; const items = entries.map(s => { const cut = Math.floor(w / (0.58 * fs)) - 6, name = s.name.length > cut ? `${s.name.slice(0, Math.max(3, cut - 1))}…` : s.name, iw = 22 + textWidth(name, fs) + 10; if (lx && lx + iw > w - 8) { lx = 0; ly += fs * 1.35; } const at = { s, name, x: 4 + lx, y: ly + fs }; lx += iw; return at; });
  const top = items.length ? ly + fs * 1.7 : fs * 0.6;
  const weights = spec.panels.map(p => p.weight || 1), all = weights.reduce((a, b) => a + b, 0);
  const small = fs * 0.85, remarks = (spec.remarks || []).flatMap(t => wrapped(t, small, w - 10)), foot = remarks.length ? remarks.length * small * 1.25 + fs * 0.5 : 0, free = h - top - foot;
  let y0 = top, shared = 0;
  spec.panels.forEach((p, k) => {
    const ph = free * weights[k] / all, pts = p.series.flatMap(s => s.points);
    const own = (axis, key) => {
      const lim = axis.lim || [null, null], v = pts.flatMap(q => (key === 'y' && q.err ? [q.y - q.err, q.y + q.err] : [q[key]])).filter(q => Number.isFinite(q) && (axis.scale !== 'log' || q > 0));
      if (key === 'y' && p.zero) v.push(0);
      const a = limits(v, axis.scale || 'linear');
      return [lim[0] ?? a[0], lim[1] ?? a[1]];
    };
    let X = own(p.x, 'x'), Y = own(p.y, 'y');
    for (const [n, a, b] of [['x', X, p.x], ['y', Y, p.y]]) if (!(a[1] > a[0]) || (b.scale === 'log' && !(a[0] > 0))) throw new Error(`The ${n} axis needs a lower limit below its upper limit${b.scale === 'log' ? ' and above zero' : ''}.`);
    const label = (v, a) => (a.scale === 'log' && a.power ? powerText(v) : a.scale === 'log' && v >= 1e-6 && v < 1e10 ? siText(v) : tickText(+v.toPrecision(8)));
    const count = len => Math.max(3, len / (fs * 5.5));
    const yt = ticks(Y, p.y.scale || 'linear', count(ph * 0.75) + 1), left = shared || fs * 2.1 + Math.max(...yt.map(v => textWidth(label(v, p.y), fs)), fs * (spec.panels.length > 1 ? 2.4 : 1));
    shared = left;                                                             // panels above each other share their left edge
    const box = [left, y0 + fs * 0.7, w - fs * 1.2, y0 + ph - fs * 3.1];
    if (box[2] - box[0] < 30 || box[3] - box[1] < 25) throw new Error('The figure is too small for its text' + (remarks.length ? ' (with the remarks on the results shown)' : '') + ': make it larger or the font smaller.');
    const fixed = [p.x.lim, p.y.lim].some(l => l && l.some(v => v !== null && v !== undefined));
    if (p.equal && !fixed) [X, Y] = equalAxes(X, Y, box);
    const ax = { min: X[0], max: X[1], scale: p.x.scale || 'linear' }, ay = { min: Y[0], max: Y[1], scale: p.y.scale || 'linear', ...(p.y.power ? { power: true } : {}) }, at = (x, y) => dataToImagePoint({ x, y }, box, ax, ay);
    const g = [], id = `${spec.id || 'fig'}-clip${k}`;
    for (const v of ticks(X, ax.scale, count(box[2] - box[0]))) { const q = at(v, Y[0]); if (st.grid) g.push(el('line', { x1: q.x, x2: q.x, y1: box[1], y2: box[3], stroke: '#e3e5e8', 'stroke-width': 0.4 })); g.push(el('line', { x1: q.x, x2: q.x, y1: box[3], y2: box[3] - 3, stroke: '#000', 'stroke-width': 0.6 }), el('text', { x: q.x, y: box[3] + fs * 1.15, 'text-anchor': 'middle' }, xml(label(v, ax)))); }
    for (const v of p.equal && !fixed ? ticks(Y, ay.scale, count(ph * 0.75) + 1) : yt) { const q = at(X[0], v); if (st.grid) g.push(el('line', { x1: box[0], x2: box[2], y1: q.y, y2: q.y, stroke: '#e3e5e8', 'stroke-width': 0.4 })); g.push(el('line', { x1: box[0], x2: box[0] + 3, y1: q.y, y2: q.y, stroke: '#000', 'stroke-width': 0.6 }), el('text', { x: box[0] - 3, y: q.y + fs * 0.35, 'text-anchor': 'end' }, xml(label(v, ay)))); }
    if (ay.scale === 'linear' && Y[0] < 0 && Y[1] > 0) { const q = at(X[0], 0); g.push(el('line', { x1: box[0], x2: box[2], y1: q.y, y2: q.y, stroke: '#888', 'stroke-width': 0.5 })); }
    g.push(el('rect', { x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1], fill: 'none', stroke: '#000', 'stroke-width': 0.8 }), el('clipPath', { id }, el('rect', { x: box[0], y: box[1], width: box[2] - box[0], height: box[3] - box[1] })),
      el('text', { x: (box[0] + box[2]) / 2, y: y0 + ph - fs * 0.8, 'text-anchor': 'middle' }, xml(p.x.label)), el('text', { transform: `translate(${(fs * 1.05).toFixed(2)} ${((box[1] + box[3]) / 2).toFixed(2)}) rotate(-90)`, 'text-anchor': 'middle' }, xml(p.y.label)));
    let clipped = 0, dropped = 0;
    const layers = p.series.map(s => {
      const look = styleOf(s.slot), line = s.line ?? st.lines, marks = s.markers ?? st.markers, d = [], m = [];
      let pen = false;
      for (const q of s.points) {
        if (![q.x, q.y].every(Number.isFinite) || (ax.scale === 'log' && !(q.x > 0)) || (ay.scale === 'log' && !(q.y > 0))) { dropped++; pen = false; continue; }
        const c = at(q.x, q.y);
        if (q.x < X[0] || q.x > X[1] || q.y < Y[0] || q.y > Y[1]) { if (marks || line && s.markers !== false) clipped++; }
        d.push(`${pen && !q.breakBefore ? 'L' : 'M'}${c.x.toFixed(3)} ${c.y.toFixed(3)}`); pen = true;
        if (q.err > 0 && marks) { const a = at(q.x, ay.scale === 'log' ? Math.max(q.y - q.err, Y[0]) : q.y - q.err), b = at(q.x, q.y + q.err); m.push(el('path', { d: `M${a.x.toFixed(3)} ${a.y.toFixed(3)}L${b.x.toFixed(3)} ${b.y.toFixed(3)}`, stroke: look.color, 'stroke-width': 0.6, class: 'err' })); }
        if (marks) { const open = q.open || look.open; m.push(el('path', { d: markerPath(look.marker, c.x, c.y, st.markerPt), fill: open ? '#fff' : look.color, stroke: open ? look.color : '#fff', 'stroke-width': open ? 0.8 : s.plain ? 0 : 0.3, 'data-row': q.rowId, 'data-cx': c.x, 'data-cy': c.y })); }
      }
      return el('g', { 'data-series': s.id, 'data-name': s.name }, (line && d.length > 1 ? el('path', { class: 'line', d: d.join(''), fill: 'none', stroke: s.color || look.color, 'stroke-width': st.linePt * (s.width || 1), 'stroke-dasharray': s.dash === undefined ? look.dash : s.dash }) : '') + m.join(''));
    });
    g.push(el('g', { 'clip-path': `url(#${id})` }, layers.join('')));
    out.push(el('g', { class: 'panel' }, g.join('')));
    done.push({ box, X: ax, Y: ay, clipped, dropped });
    y0 += ph;
  });
  for (const { s, name, x, y } of items) {
    const look = styleOf(s.slot), line = s.line ?? st.lines, marks = s.markers ?? st.markers, cy = y - fs * 0.32;
    out.push(el('g', { class: 'legend' }, (line ? el('line', { x1: x, x2: x + 18, y1: cy, y2: cy, stroke: s.color || look.color, 'stroke-width': st.linePt * (s.width || 1), 'stroke-dasharray': s.dash === undefined ? look.dash : s.dash }) : '') + (marks ? el('path', { d: markerPath(look.marker, x + 9, cy, st.markerPt), fill: s.open ?? look.open ? '#fff' : look.color, stroke: look.color, 'stroke-width': 0.6 }) : '') + el('text', { x: x + 21, y }, xml(name))));
  }
  remarks.forEach((t, i) => out.push(el('text', { class: 'remark', x: 5, y: h - foot + fs * 0.25 + small * (1 + 1.25 * i), 'font-size': small, fill: '#b00020' }, xml(t))));
  const metadata = spec.metadata ? `<metadata>${xml(JSON.stringify({ ...spec.metadata, panels: done.map(d => ({ box_pt: d.box, x: d.X, y: d.Y, pointsOutsideAxes: d.clipped, pointsNotDrawable: d.dropped })) }))}</metadata>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${+st.widthMm.toFixed(3)}mm" height="${+st.heightMm.toFixed(3)}mm" viewBox="0 0 ${+w.toFixed(3)} ${+h.toFixed(3)}" font-family="${xml(st.font)}" font-size="${fs}" fill="#000">${metadata}${st.background ? el('rect', { width: w, height: h, fill: '#fff' }) : ''}${out.join('')}</svg>`;
  return { svg, width: w, height: h, panels: done };
}
