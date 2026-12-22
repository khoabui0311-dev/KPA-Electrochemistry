// Axis limits, ticks and number text for the plots. No DOM.
export function limits(values, scale = 'linear') {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) if (Number.isFinite(v) && (scale === 'linear' || v > 0)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (lo > hi) return scale === 'log' ? [1, 10] : [0, 1];
  if (scale === 'log') { const pad = Math.max((Math.log10(hi) - Math.log10(lo)) * 0.04, 0.05); return [lo / 10 ** pad, hi * 10 ** pad]; }
  const pad = (hi - lo) * 0.05 || Math.abs(hi) * 0.1 || 1;
  return [lo - pad, hi + pad];
}
/* widen the narrower axis so one unit has the same length on both; box = [left, top, right, bottom] */
export function equalAxes(x, y, box) {
  const w = box[2] - box[0], hgt = box[3] - box[1], per = Math.max((x[1] - x[0]) / w, (y[1] - y[0]) / hgt);
  const grow = ([a, b], len) => { const c = (a + b) / 2, half = per * len / 2; return [c - half, c + half]; };
  return [grow(x, w), grow(y, hgt)];
}
export function ticks([lo, hi], scale = 'linear', count = 6) {
  if (scale === 'log') {
    const a = Math.log10(lo), b = Math.log10(hi);
    if (b - a >= 1) {
      const out = [], step = Math.max(1, Math.ceil((b - a) / (count + 3)));
      const mant = b - a < 2 ? [1, 2, 5] : [1];
      for (let e = Math.floor(a); e <= Math.ceil(b); e++) if (e % step === 0) for (const m of mant) { const v = m * 10 ** e; if (v >= lo && v <= hi) out.push(+v.toPrecision(3)); }
      return out;
    }
  }
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(m => m * mag >= raw) * mag;
  const out = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(+(k * step).toPrecision(12) + 0);
  return out;
}
/* the unit prefix for an ohm axis */
export function ohmUnit(ends) {
  const m = Math.max(...ends.map(Math.abs));
  return m >= 2e6 ? { f: 1e6, u: 'MΩ' } : m >= 2e3 ? { f: 1e3, u: 'kΩ' } : m < 0.2 ? { f: 1e-3, u: 'mΩ' } : { f: 1, u: 'Ω' };
}
export const tickText = v => (v === 0 ? '0' : Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3 ? v.toExponential().replace('e+', 'e') : String(+v.toPrecision(6))).replace('-', '−');
export const siText = v => { for (const [f, u] of [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ']]) if (v >= f * 0.9999) return `${+(v / f).toPrecision(3)}${u}`; return String(v); };
/* a value for reading: 5 significant digits */
export const show = v => (v === null || v === undefined || !Number.isFinite(v) ? '' : (v !== 0 && (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-3) ? v.toExponential(4) : String(+v.toPrecision(5))).replace('-', '−'));
