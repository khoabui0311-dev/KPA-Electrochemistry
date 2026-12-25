// Peaks of a CV by the definition the user chose, the same for both peaks of a pair. The numbers come from KPA-CV-01
// (Kin.peakAt); its findPeak is not used, because it changes between two definitions of E_p with the slope of the
// background and the spacing of the points. What the data cannot give is refused with a reason, never replaced.
import { Kin } from '../../lib/kpa_cv.mjs';
import { refuse } from './workflow.mjs';

export const DEF = { top: 'top of the measured curve', base: 'highest point above the baseline' };
const own = f => !!f.own, ranged = f => f.base === 'range', pot = (k, label, show, req = true) => ({ k, label, unit: 'V', type: 'num', ...(req ? { req } : { ph: 'whole sweep' }), show });
export const PEAK_FIELDS = (auto = () => true) => [
  { k: 'def', label: 'E_p is the', type: 'select', req: true, def: '', options: Object.entries(DEF), show: auto, help: 'Used for both peaks. On a sloping background the two differ: the slope moves the top of the curve, a baseline takes the slope away. State your choice with the result.' },
  { k: 'lo', label: 'Search peaks from', unit: 'V', type: 'num', ph: 'whole sweep' }, { k: 'hi', label: 'Search peaks to', unit: 'V', type: 'num', ph: 'whole sweep' },
  { k: 'own', label: 'Another range for the reduction peak', type: 'bool', def: false }, pot('loC', 'Reduction peak from', own, false), pot('hiC', 'Reduction peak to', own, false),
  { k: 'base', label: 'Baseline', type: 'select', req: true, def: 'linear', options: [['linear', 'line through the first 10 % of the searched range'], ['range', 'line through the potentials I give'], ['none', 'zero current']], help: 'i_p is the height above it at E_p. A line must lie where no peak has begun, before the peak in the direction of the sweep.' },
  pot('bA0', 'Line, sweep up: from', ranged), pot('bA1', 'Line, sweep up: to', ranged), pot('bC0', 'Line, sweep down: from', ranged), pot('bC1', 'Line, sweep down: to', ranged)];

/* the potentials of the measured points of a sweep, in a range */
const measured = (br, lo, hi) => { let n = 0; for (const p of br.pieces) for (const e of p.E) if (e >= lo && e <= hi) n++; return n; };
/* distance of the measured points on both sides of a potential */
function spacing(br, at) { let best = NaN; for (const p of br.pieces) { let a = -Infinity, b = Infinity; for (const e of p.E) { if (e <= at && e > a) a = e; if (e > at && e < b) b = e; } if (Number.isFinite(b - a) && !(b - a <= best)) best = b - a; } return best; }

/* one peak. br: a sweep of Dunn.prepare; f: its current; dir: 1 oxidation (sweep up), -1 reduction; at: {E, snap} for a peak near a
   given potential. -> the peak of KPA-CV-01 with {valid, why, win, line, half: [i_p with either half of the baseline range], spacing} */
export function peakOf(br, f, dir, sg, p, at = null) {
  const red = dir < 0, lo = Math.max((red && p.own ? p.loC : p.lo) ?? -Infinity, br.lo), hi = Math.min((red && p.own ? p.hiC : p.hi) ?? Infinity, br.hi), win = [lo, hi], no = (why, more = {}) => ({ valid: false, why, win, line: null, half: null, ...more });
  if (!(hi > lo)) return no('the search range lies outside the data');
  const mode = p.base === 'none' ? 'none' : 'linear', tenth = 0.1 * (hi - lo);
  let line = p.base === 'none' ? null : p.base === 'range' ? (red ? [p.bC0, p.bC1] : [p.bA0, p.bA1]) : red ? [hi - tenth, hi] : [lo, lo + tenth];
  if (line) {
    if (!(line[1] > line[0])) refuse(`The baseline range of the sweep ${red ? 'down' : 'up'} is empty: "from" must be below "to".`);
    if (line[0] < br.lo - 1e-9 || line[1] > br.hi + 1e-9) return no('the baseline range lies outside the data');
    line = [Math.max(line[0], br.lo), Math.min(line[1], br.hi)];
    if (measured(br, ...line) < 3) return no('fewer than 3 measured points in the baseline range', { line });
  }
  /* the tool fits its line on the first part of the range it gets, so the range starts with the baseline and ends with the search */
  const call = (l, E, snap, g = f) => { const L = !l || !red ? (l ? l[0] : lo) : Math.min(lo, l[0]), H = !l || red ? (l ? l[1] : hi) : Math.max(hi, l[1]); return Kin.peakAt(g, L, H, dir, sg, l ? mode : 'none', l ? (l[1] - l[0]) / (H - L) : 0.1, E, snap); };
  let center = (lo + hi) / 2, width = (hi - lo) / 2, edge = 0.01 * (hi - lo);
  if (at) { if (!(at.E >= lo && at.E <= hi)) return no('the given potential lies outside the search range', { line }); center = at.E; width = at.snap; edge = 0; }
  const outside = E => !at && (E < lo + edge || E > hi - edge), none = p.def === 'top' ? 'the measured curve has no top inside the search range (it is highest at its end): end the range before the current rises again, or use the height above the baseline' : 'the current above the baseline is highest at the end of the search range';
  const missing = at ? `there is no maximum within ${+(1000 * at.snap).toPrecision(3)} mV of the given potential (0 mV takes the potential itself)` : none;
  let E = at && !at.snap ? at.E : null;
  if (E === null && p.def === 'top') {
    let big = 1; for (const q of br.pieces) for (const v of q.I) big = Math.max(big, 2 * Math.abs(v));      // a top is a top at any offset: the tool wants it above zero
    const t = call(null, center, width, e => f(e) + dir * sg * big); if (!t.valid || !t.snapped || outside(t.E)) return no(missing, { line }); E = t.E;
  }
  const find = l => (E === null ? call(l, center, width) : call(l, E, 0)), r = find(line);
  if (E === null && r.E !== undefined && (outside(r.E) || (r.valid && !r.snapped))) return no(missing, { line });
  if (!r.valid) return no(at ? 'the given point is not above the baseline' : 'no current above the baseline', { line });
  if (line && (red ? line[0] <= r.E : line[1] >= r.E)) return no(`the baseline range reaches the peak at ${r.E.toFixed(3)} V: it must end before the peak, in the direction of the sweep`, { line });
  let half = null;
  if (line) { const m = (line[0] + line[1]) / 2; half = [[line[0], m], [m, line[1]]].map(l => { const q = find(l); return q.valid && (E !== null || q.snapped) ? { h: q.h, E: q.E } : null; }); }
  return { ...r, valid: true, win, line, half, spacing: spacing(br, r.E) };
}
/* how far i_p moves when only one half of the baseline range is used, in % of i_p; Infinity where one half gives no peak */
export const swing = q => (!q.valid || !q.half ? null : q.half.some(h => !h) ? Infinity : 100 * Math.max(...q.half.map(h => Math.abs(h.h - q.h))) / q.h);

/* how each peak was found. list: [{id: [first cells], pa, pc}] */
export function peakTable(R, p, D, first, list) {
  const word = p.peaks === 'hand' && p.snap === 0 ? 'the potential you gave' : DEF[p.def], all = list.flatMap(({ id, pa, pc }) => [[id, 'oxidation', pa], [id, 'reduction', pc]]), num = v => (Number.isFinite(v) ? v : null);
  R.table('How each peak was found', [...first, 'Peak', 'E_p is the', 'E_p (V)', `i_p (${D.u})`, 'Searched from (V)', 'Searched to (V)', 'Baseline', 'Baseline from (V)', 'Baseline to (V)', `i_p, first half of the baseline range (${D.u})`, `i_p, second half (${D.u})`, 'Point spacing at the peak (mV)', 'Not given because'],
    all.map(([id, name, q]) => [...id, name, word, q.valid ? q.E : null, q.valid ? q.h * D.f : null, num(q.win[0]), num(q.win[1]), p.base === 'none' ? 'zero current' : 'straight line', q.line?.[0] ?? null, q.line?.[1] ?? null, ...[0, 1].map(k => (q.half?.[name === 'reduction' ? 1 - k : k] ? q.half[name === 'reduction' ? 1 - k : k].h * D.f : null)), q.valid ? num(1000 * q.spacing) : null, q.valid ? '' : q.why]),
    'First half: the one the sweep meets first. A baseline that is straight where it is fitted gives the same i_p from both halves. E_p cannot be known better than about half the spacing of the points.');
  R.value('Definition of E_p', word, '', { note: 'chosen by you, the same for both peaks' });
  const moves = all.map(([id, name, q]) => ({ id, name, s: swing(q) })).filter(q => q.s !== null), worst = moves.reduce((m, q) => (q.s > (m?.s ?? -1) ? q : m), null);
  if (worst) {
    const where = `${worst.id.filter(x => x !== '').join(', ')}, ${worst.name}`;
    R.value('Largest change of i_p with half of the baseline range', num(worst.s), '%', { note: worst.s === Infinity ? `${where}: one half gives no peak at all` : where });
    if (worst.s >= 1) R.warn(`The baseline decides the peak ${p.def === 'base' ? 'height and position' : 'height'}: with only one half of its range ${worst.s === Infinity ? 'there is no peak' : `i_p changes by up to ${+worst.s.toPrecision(2)} %`} (${where}; every peak in "How each peak was found"). Choose a baseline range where the current is a straight line, before the peak begins.`);
  }
  R.method(p.peaks === 'hand' ? (p.snap === 0 ? 'Peak: at the given potential.' : `Peak: ${DEF[p.def]} within the given distance of the given potential.`) : `Peak: ${DEF[p.def]} inside the search range, for both peaks alike. Where there is none the peak is left out; the other definition is not tried.`,
    'i_p is the height above the baseline at E_p.', p.base === 'none' ? 'Baseline: zero current.' : `Baseline: straight line through ${p.base === 'range' ? 'the potentials you gave' : 'the first 10 % of the searched range of each sweep'}, extended under the peak.`);
}
