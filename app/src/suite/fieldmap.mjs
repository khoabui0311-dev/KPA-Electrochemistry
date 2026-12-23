// Field maps of the simulation: what is stored, how it is drawn and written. One rectangle per cell of the solver, its size
// from the mesh and its value from the solver: nothing is smoothed, interpolated or thinned. No DOM.
import { FIELDS } from '../../lib/kpa_pzsim_analysis.mjs';

/* shown unit = stored unit (SI) x factor */
const SHOW = { cp: ['mol/L', 1e-3], cm: ['mol/L', 1e-3], psi: ['mV', 1e3], p: ['kPa', 1e-3], rho: ['mol/L', 1e-3], w: ['µm/s', 1e6] };
export const showUnit = key => SHOW[key] || [FIELDS[key][1] === '1' ? '' : FIELDS[key][1], 1];
export const LIMIT = { maps: 24, cells: 250000 };
const fin = Number.isFinite, p3 = v => (v === 0 ? '0' : String(+v.toPrecision(3)));
const r9 = v => +v.toPrecision(9);                                       // enough to give a single-precision value back exactly

/* a section or kymograph of KPA-PZSIM-02 -> the stored map. scale: { lo, hi, from } in the unit of the solver */
export function mapOf(s, { scale, marks = [], title, limit = '' }) {
  const small = Math.max(...s.y.edges) < 1e-4, len = (a, time) => (time ? { unit: 's', f: 1 } : small && Math.max(...a) < 1e-3 ? { unit: 'µm', f: 1e6 } : { unit: 'mm', f: 1e3 }), X = len(s.x.edges, s.view === 'time'), Y = len(s.y.edges, false);
  return { ...(limit ? { limit } : {}), title, field: s.field, name: s.name, unit: s.unit, kind: s.kind, view: s.view, plane: s.plane, time: s.t ?? null, step: s.step ?? null, load: s.q ?? null, voltage: s.V ?? null, mesh: s.mesh, scale,
    x: { label: s.x.name, unit: X.unit, edges: Array.from(s.x.edges, v => r9(v * X.f)) }, y: { label: s.y.name, unit: Y.unit, edges: Array.from(s.y.edges, v => r9(v * Y.f)) }, values: Array.from(s.values, v => (fin(v) ? r9(v) : null)), cells: s.cells ? Array.from(s.cells) : null, marks: marks.map(m => ({ ...m, from: r9(m.from * X.f), to: r9(m.to * X.f) })) };
}
/* a map read from a file: every part it needs is there and fits together */
export function isMap(m) {
  const text = v => typeof v === 'string', edges = a => a && text(a.label) && text(a.unit) && Array.isArray(a.edges) && a.edges.length > 1 && a.edges.every((v, i) => fin(v) && (!i || v > a.edges[i - 1]));
  return !!m && text(m.title) && (m.limit === undefined || text(m.limit)) && Object.hasOwn(FIELDS, m.field) && text(m.plane) && ['seq', 'div'].includes(m.kind) && edges(m.x) && edges(m.y) && Array.isArray(m.values) && m.values.length <= LIMIT.cells && m.values.length === (m.x.edges.length - 1) * (m.y.edges.length - 1) && m.values.every(v => v === null || fin(v))
    && !!m.scale && fin(m.scale.lo) && fin(m.scale.hi) && text(m.scale.from) && !!m.mesh && Array.isArray(m.mesh.counts) && Array.isArray(m.marks) && m.marks.every(k => ['top', 'bottom'].includes(k.side) && fin(k.from) && fin(k.to) && text(k.label));
}

/* ---------- colours ---------- */
/* a magnitude: one hue, light to dark; a signed change: blue below zero, grey at zero, red above */
const SEQ = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'], NEG = ['#efefef', '#9dc8f7', '#338ced', '#1757ac', '#0e3d7e'], POS = ['#efefef', '#f9b4b0', '#ec4647', '#b3282b', '#74141a'], N = 64;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (ramp, u) => { const x = Math.min(1, Math.max(0, u)) * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x)), a = rgb(ramp[i]), b = rgb(ramp[i + 1]); return `#${a.map((v, k) => Math.round(v + (b[k] - v) * (x - i)).toString(16).padStart(2, '0')).join('')}`; };
/* limits of the scale: a signed change is drawn the same distance to both sides of zero, so grey always means zero */
export function limits({ kind }, { lo, hi }) { if (kind === 'div') { const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1; return [-m, m]; } return hi > lo ? [lo, hi] : [lo - (Math.abs(lo) || 1) * 1e-6, hi + (Math.abs(hi) || 1) * 1e-6]; }
export const colour = (kind, u) => (kind === 'div' ? (u < 0.5 ? mix(NEG, 1 - 2 * u) : mix(POS, 2 * u - 1)) : mix(SEQ, u));
const binOf = (v, [a, b]) => Math.min(N - 1, Math.max(0, Math.floor((v - a) / (b - a) * N)));

/* ---------- drawing ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function ticks(a, b, n) { const span = b - a, raw = span / n, e = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * e).find(k => k >= raw * 0.999) || 10 * e, out = []; for (let v = Math.ceil(a / step - 1e-9) * step; v <= b + 1e-9 * span; v += step) out.push(+v.toPrecision(12) || 0); return out; }
/* o: { w, h (px), font, size (px), line, lines: outline the cells, xLabel, yLabel, metadata, outer: {width, height} } -> { svg, plot, at(px, py) -> cell or null } */
export function drawMap(m, o = {}) {
  const w = o.w || 480, h = o.h || 300, fs = o.size || 11, lw = o.line || 1, [unit, f] = showUnit(m.field), lim = limits(m, m.scale), nx = m.x.edges.length - 1, X = m.x.edges, Y = m.y.edges;
  const yt = ticks(Y[0], Y.at(-1), 4), wide = Math.max(...yt.map(v => p3(v).length)), cb = ticks(lim[0] * f, lim[1] * f, 4), cw = Math.max(...cb.map(v => p3(v).length), 3);
  const L = fs * (2.6 + 0.62 * wide), T = fs * 2.9, B = fs * 3.4, bar = fs * 1.1, gap = fs * 1.3, R = gap + bar + fs * (1 + 0.62 * cw) + fs * 1.5, pw = w - L - R, ph = h - T - B, sx = v => L + (v - X[0]) / (X.at(-1) - X[0]) * pw, sy = v => T + ph - (v - Y[0]) / (Y.at(-1) - Y[0]) * ph, q = v => +v.toFixed(2);
  if (pw < 4 * fs || ph < 3 * fs) return { errors: ['The figure is too small for its labels.'] };
  const paths = new Map(); let empty = 0;
  for (let k = 0; k < m.values.length; k++) { const v = m.values[k]; if (v === null) { empty++; continue; } const i = k % nx, j = (k - i) / nx, b = binOf(v, lim), d = `M${q(sx(X[i]))} ${q(sy(Y[j + 1]))}H${q(sx(X[i + 1]))}V${q(sy(Y[j]))}H${q(sx(X[i]))}Z`; if (paths.has(b)) paths.get(b).push(d); else paths.set(b, [d]); }
  const text = (x, y, s, a = 'middle', more = '') => `<text x="${q(x)}" y="${q(y)}" text-anchor="${a}"${more}>${esc(s)}</text>`, bx = L + pw + gap, by = u => T + ph - u * ph, xl = o.xLabel || `${m.x.label} (${m.x.unit})`, yl = o.yLabel || `${m.y.label} (${m.y.unit})`;
  const mark = k => { const y = k.side === 'top' ? T - fs * 0.35 : T + ph + fs * 0.35; return `<line x1="${q(sx(Math.max(X[0], k.from)))}" x2="${q(sx(Math.min(X.at(-1), k.to)))}" y1="${q(y)}" y2="${q(y)}" stroke="#191919" stroke-width="${q(fs * 0.3)}"><title>${esc(k.label)}</title></line>`; };
  const out = [text(L, fs * 1.2, `${m.name}${unit ? ` (${unit})` : ''}`, 'start', ' font-weight="600"'), text(L, fs * 2.2, stamp(m), 'start', ` fill="#666666" font-size="${q(fs * 0.88)}"`),
    `<g class="cells" shape-rendering="crispEdges"${o.lines ? ` stroke="#191919" stroke-opacity=".35" stroke-width="${q(lw * 0.4)}"` : ''}>${[...paths].map(([b, d]) => `<path fill="${colour(m.kind, (b + 0.5) / N)}" d="${d.join('')}"/>`).join('')}</g>`,
    `<rect x="${q(L)}" y="${q(T)}" width="${q(pw)}" height="${q(ph)}" fill="none" stroke="#9aa0a6" stroke-width="${lw}"/>`, ...m.marks.map(mark),
    ...ticks(X[0], X.at(-1), Math.max(2, Math.min(6, Math.floor(pw / (fs * 6))))).map(v => `<path d="M${q(sx(v))} ${q(T + ph)}v${q(fs * 0.35)}" stroke="#9aa0a6" stroke-width="${lw}"/>${text(sx(v), T + ph + fs * 1.6, p3(v))}`), ...yt.map(v => `<path d="M${q(L)} ${q(sy(v))}h${q(-fs * 0.35)}" stroke="#9aa0a6" stroke-width="${lw}"/>${text(L - fs * 0.6, sy(v) + fs * 0.35, p3(v), 'end')}`),
    text(L + pw / 2, T + ph + fs * 2.9, xl), text(0, 0, yl, 'middle', ` transform="translate(${q(fs)} ${q(T + ph / 2)}) rotate(-90)"`),
    `<g class="scale" shape-rendering="crispEdges">${Array.from({ length: N }, (_, b) => `<rect x="${q(bx)}" y="${q(by((b + 1) / N))}" width="${q(bar)}" height="${q(ph / N + 0.5)}" fill="${colour(m.kind, (b + 0.5) / N)}"/>`).join('')}</g>`,
    ...cb.map(v => text(bx + bar + fs * 0.4, by((v / f - lim[0]) / (lim[1] - lim[0])) + fs * 0.35, p3(v), 'start')), ...(empty ? [text(L + pw / 2, T + ph / 2, `${empty} cells without a value`)] : [])];
  const meta = o.metadata ? `<metadata>${esc(JSON.stringify(o.metadata))}</metadata>` : '', size = o.outer || { width: w, height: h };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="map" width="${size.width}" height="${size.height}" viewBox="0 0 ${q(w)} ${q(h)}" role="img" aria-label="${esc(m.title)}" font-family="${esc(o.font || 'system-ui, sans-serif')}" font-size="${q(fs)}" fill="#191919">${meta}<rect width="100%" height="100%" fill="#ffffff"/>${out.join('')}</svg>`;
  const find = (e, v) => { if (!(v >= e[0] && v <= e.at(-1))) return -1; let a = 0, b = e.length - 1; while (b - a > 1) { const c = (a + b) >> 1; if (e[c] <= v) a = c; else b = c; } return a; };
  return { svg, w, h, plot: { x: L, y: T, w: pw, h: ph }, at(px, py) { const i = find(X, X[0] + (px - L) / pw * (X.at(-1) - X[0])), j = find(Y, Y[0] + (T + ph - py) / ph * (Y.at(-1) - Y[0])); return i < 0 || j < 0 ? null : j * nx + i; } };
}
const g4 = v => String(+v.toPrecision(4));
/* time and mesh, always on the figure */
export const stamp = m => [m.time !== null && `t = ${g4(m.time)} s`, `mesh ${m.mesh.counts.filter((v, i) => v > 1 || i).join(' × ')}`, m.limit && m.field === 'psi' ? `simulated, ${m.limit}` : 'simulated, exploratory'].filter(Boolean).join(' · ');
/* one cell in words, with the value as the solver gave it */
export function describeCell(m, k) {
  const nx = m.x.edges.length - 1, i = k % nx, j = (k - i) / nx, [unit, f] = showUnit(m.field), v = m.values[k];
  return `${m.name} ${v === null ? 'no value' : `${+(v * f).toPrecision(6)}${unit ? ` ${unit}` : ''}`} · ${m.x.label.toLowerCase()} ${g4(m.x.edges[i])} to ${g4(m.x.edges[i + 1])} ${m.x.unit}, ${m.y.label.toLowerCase()} ${g4(m.y.edges[j])} to ${g4(m.y.edges[j + 1])} ${m.y.unit}`;
}
/* how much the drawing stretches the thickness: said under every map, as a cell of 5 x 1 mm is not drawn to scale */
export function stretch(m, o = {}) { if (m.view === 'time' || m.view === 'axis' || m.x.unit !== m.y.unit) return null; const d = drawMap(m, o); return d.errors ? null : (d.plot.h / (m.y.edges.at(-1) - m.y.edges[0])) / (d.plot.w / (m.x.edges.at(-1) - m.x.edges[0])); }

/* rows for a table file: every cell with its edges and the unrounded value in the unit of the solver */
export function mapRows(m) {
  const nx = m.x.edges.length - 1, u = a => `${a.label} (${a.unit})`;
  return [['Map', m.title], ['Quantity', m.name], ['Where', m.plane], ...(m.time === null ? [] : [['Time (s)', m.time], ['Load (Pa)', m.load], ['Voltage of the cell (V)', m.voltage, ...(m.limit ? [m.limit] : [])]]), ['Mesh', m.mesh.counts.join(' x ')], ['Colour scale', `${m.scale.lo} to ${m.scale.hi} ${m.unit}`, m.scale.from], ['Data', 'SIMULATED; one row per cell of the solver, nothing interpolated'],
    [`${u(m.x)} from`, 'to', `${u(m.y)} from`, 'to', `${m.name}${m.unit === '1' ? '' : ` (${m.unit})`}`, ...(m.cells ? ['Cell of the solver'] : [])], ...m.values.map((v, k) => { const i = k % nx, j = (k - i) / nx; return [m.x.edges[i], m.x.edges[i + 1], m.y.edges[j], m.y.edges[j + 1], v, ...(m.cells ? [m.cells[k]] : [])]; })];
}
