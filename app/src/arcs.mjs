// Which arc is which. In R1-p(R2,CPE1)-p(R3,CPE2) the two arcs can change places without changing the curve, so a fit may
// call the membrane R2 in one spectrum and R3 in the next. This module names every arc by the frequency of its top, asks the
// user where the membrane arc lies, and compares. It never exchanges parameters and never picks an arc.
import { topFrequency } from './arc_check.mjs';

export const placeName = (k, n) => (+k === 1 ? 'the highest-frequency arc' : +k === n ? 'the lowest-frequency arc' : `arc ${k} from the high-frequency side`);
/* c: circuit as read by readCircuit; f: settings {pars}. -> {arcs: [{R, el (CPE1 or C1), cpe, group}], open(use), twins}
   group: arcs that can change places; open(use): ticked resistors whose name does not say which arc they are */
export function arcsOf(c, f) {
  const name = u => c.params.find(p => p.u === u).name, arcs = [];
  let group = 0;
  const twins = [], shape = n => (n.t === 'e' ? n.k.replace('CPE', 'C') : `${n.t}(${n.c.map(shape).sort().join()})`), inside = n => (n.t === 'e' ? [name(n.u)] : n.c.flatMap(inside));
  const walk = n => {
    if (n.t === 'e') return;
    if (n.t === 's') {
      const mine = [];
      for (const q of n.c) if (q.t === 'p' && q.c.length === 2 && q.c.every(e => e.t === 'e')) {
        const R = q.c.find(e => e.k === 'R'), C = q.c.find(e => e.k === 'CPE' || e.k === 'C');
        if (R && C) mine.push({ R: name(R.u), el: name(C.u), cpe: C.k === 'CPE', group: null });
      }
      // a fixed resistance or capacitance that differs from arc to arc tells them apart; the same or none does not
      const fixed = a => [a.R, a.cpe ? `${a.el}.Q` : a.el].map(k => (f.pars[k]?.fix ? String(+f.pars[k].init) : '')).join();
      if (mine.length > 1) { group++; for (const a of mine) if (mine.some(b => b !== a && fixed(b) === fixed(a))) a.group = group; }
      arcs.push(...mine);
      // larger blocks of the same shape can change places too, but have no single R and C to name them by
      const big = n.c.filter(q => q.t === 'p' && !(q.c.length === 2 && q.c.every(e => e.t === 'e')));
      for (const q of big) for (const o of big) if (q !== o && shape(q) === shape(o)) twins.push([inside(q), inside(o)]);
    } else if (n.c.length === 2 && n.c.every(e => e.t === 'e')) {                    // the whole circuit is one arc
      const R = n.c.find(e => e.k === 'R'), C = n.c.find(e => e.k === 'CPE' || e.k === 'C');
      if (R && C && n === c.tree) arcs.push({ R: name(R.u), el: name(C.u), cpe: C.k === 'CPE', group: null });
    }
    n.c.forEach(walk);
  };
  walk(c.tree);
  // all arcs of a group ticked: only their sum is used, and that does not depend on the names
  const open = use => arcs.filter(a => a.group && use.includes(a.R) && arcs.some(b => b.group === a.group && !use.includes(b.R))).map(a => a.R).sort();
  return { arcs, open, twins };
}
/* the arcs of a fit: [{R, el, value, f (Hz), se (relative error of f), inside, place, of, group, stated}], highest frequency first */
export function arcResults(c, inputs, params, window) {
  const P = new Map(params.map(p => [p.key, p])), { arcs } = arcsOf(c, inputs);
  const out = arcs.map(a => {
    const R = P.get(a.R), Q = P.get(a.cpe ? `${a.el}.Q` : a.el), n = a.cpe ? P.get(`${a.el}.n`) : { value: 1, se: null, fixed: true };
    // n at its limit 1 is held there by the fit and has no error of its own
    const f = topFrequency(R.value, Q.value, n.value), held = a.cpe && !n.fixed && n.value > 0.9999, part = (p, d) => (p.fixed || (held && p === n) ? 0 : p.se === null ? NaN : d * p.se / p.value);
    const se = Math.hypot(part(R, 1 / n.value), part(Q, 1 / n.value), part(n, Math.log(R.value * Q.value) / n.value));
    return { R: a.R, el: a.el, value: R.value, f, se: Number.isFinite(se) ? se : null, inside: f >= window.fLow && f <= window.fHigh, group: a.group, stated: inputs.place?.[a.R] || null };
  }).sort((a, b) => b.f - a.f);
  for (const a of out) { const g = a.group ? out.filter(b => b.group === a.group) : [a]; a.of = g.length; a.place = g.indexOf(a) + 1; }
  return out;
}
const hz = v => `${+v.toPrecision(3)} Hz`, say = a => `${a.R} is the arc at ${hz(a.f)} (${+a.value.toPrecision(4)} Ω)`;
/* -> {ok, notes (why the assignment cannot be used), doubts (it can, but look), check: the doubts concern which arc it is} */
export function identityOf(c, inputs, results) {
  const notes = [], doubts = [], ticked = q => q.filter(k => inputs.use.includes(k));
  let check = false;
  for (const [q, o] of arcsOf(c, inputs).twins) if (ticked(q).length && !ticked(o).length) { check = true; doubts.push(`The part with ${q.join(', ')} and the part with ${o.join(', ')} can change places in this circuit without changing the curve: check by their values that ${ticked(q).join(' and ')} belongs to the membrane, in every sample.`); }
  for (const R of arcsOf(c, inputs).open(inputs.use)) {
    const a = results.find(q => q.R === R), group = results.filter(q => q.group === a.group), all = `${group.map(say).join('; ')}.`;
    if (!a.stated) notes.push(`These arcs can change places in this circuit without changing the curve, so the name ${R} does not say which one is the membrane. Here ${all} State next to ${R} where the membrane arc lies, then fit again.`);
    else if (+a.stated !== a.place) { const b = group[+a.stated - 1]; notes.push(`You stated that the membrane is ${placeName(a.stated, a.of)}, but here ${all} ${b ? `Tick ${b.R} instead of ${R} (and state its place)` : 'Tick the resistor you mean'}, or type starting values, then fit again. Nothing was exchanged for you.`); }
    else {
      const near = group.filter(b => b !== a).find(b => a.se === null || b.se === null || Math.abs(Math.log(a.f / b.f)) <= 2 * Math.hypot(a.se, b.se));
      if (near) check = true;
      if (near) doubts.push(`The tops of ${R} (${hz(a.f)}) and ${near.R} (${hz(near.f)}) are not told apart by these points (two standard errors): which arc is the membrane is uncertain.`);
    }
  }
  for (const a of results) if (inputs.use.includes(a.R) && !a.inside) doubts.push(`The top of the arc ${a.R} (${hz(a.f)}) lies outside the measured frequencies: its size is extrapolated.`);
  return { ok: !notes.length, notes, doubts, check };
}
/* every resistance of a circuit, for the comparison between temperatures: [{R, kind, what, value, f}]
   series: in series with everything; arc: R beside C or CPE; Randles: R and Warburg beside C or CPE; Warburg: the R of Wo, Ws;
   nested: any other place, for which no R and frequency of its own can be given.
   f = 1/(2π(RQ)^(1/n)), for Wo and Ws 1/(2πτ): the block's own parameters, not a top seen in the spectrum */
export function partsOf(c, params) {
  const P = new Map(params.map(p => [p.key, p.value])), name = n => c.params.find(p => p.u === n.u).name, out = [], isC = n => n.k === 'C' || n.k === 'CPE';
  const walk = (n, inParallel, C) => {
    if (n.t === 'e') {
      const R = name(n);
      if (n.k === 'Wo' || n.k === 'Ws') out.push({ R, kind: 'Warburg', what: `R of ${R}`, value: P.get(`${R}.R`), f: 1 / (2 * Math.PI * P.get(`${R}.τ`)) });
      else if (n.k === 'R' && !inParallel) out.push({ R, kind: 'series', what: 'in series', value: P.get(R), f: null });
      else if (n.k === 'R') { const k = C && name(C.of), f = C && topFrequency(P.get(R), P.get(C.of.k === 'CPE' ? `${k}.Q` : k), C.of.k === 'CPE' ? P.get(`${k}.n`) : 1); out.push({ R, kind: C ? C.kind : 'nested', what: C ? (C.kind === 'arc' ? `arc with ${k}` : `block with ${C.with.join(', ')} and ${k}`) : 'inside a nested part', value: P.get(R), f: C ? f : null }); }
      return;
    }
    if (n.t === 's') { n.c.forEach(q => walk(q, inParallel, C)); return; }
    const of = n.c.length === 2 && n.c.find(isC), b = of && n.c.find(q => q !== of), chain = b ? (b.t === 's' ? b.c : [b]) : [];
    const own = chain.filter(q => q.k === 'R').length === 1 && chain.every(q => q.t === 'e' && ['R', 'W', 'Wo', 'Ws', 'L'].includes(q.k)), more = chain.filter(q => q.k !== 'R').map(q => (q.t === 'e' ? name(q) : ''));
    n.c.forEach(q => walk(q, true, own && q === b ? { of, kind: more.length ? 'Randles' : 'arc', with: more } : null));
  };
  walk(c.tree, false, null);
  return out;
}
const usable = a => a.value > 0 && a.value < Infinity && (a.f === null || (a.f > 0 && a.f < Infinity));
/* why the chosen resistances of two fits cannot be compared, or null. s: {circuit, use, parts}. Every ticked resistor counts */
export function unresolved(p, q) {
  const on = s => s.parts.filter(a => s.use.includes(a.R)), off = s => s.parts.filter(a => !s.use.includes(a.R)), A = on(p), B = on(q), kinds = l => [...new Set(l.map(a => a.kind))].sort().join();
  const same = p.circuit === q.circuit && [...p.use].sort().join() === [...q.use].sort().join(), count = (s, k) => s.parts.filter(a => (a.kind === 'series') === k).length, series = l => l.filter(a => a.kind === 'series').length;
  if (A.length !== p.use.length || B.length !== q.use.length || ![...A, ...B].every(usable)) return 'a chosen resistor has no usable value or frequency';
  if (kinds(A) !== kinds(B)) return 'the chosen resistors stand in different places of the circuit';
  // a series resistance has no frequency: it is the same quantity only beside the same number of other parts
  if (series(A) && (series(A) !== series(B) || count(p, true) !== count(q, true) || count(p, false) !== count(q, false))) return 'the chosen series resistance stands beside different other parts';
  // a nested resistor cannot be placed. That matters unless the same whole is chosen both times, so that nothing is left to confuse
  const nested = [...p.parts, ...q.parts].some(a => a.kind === 'nested'), whole = same && [p, q].every(s => off(s).every(a => a.kind === 'series'));
  return nested && !whole && [...A, ...B].some(a => a.kind !== 'series') ? 'the circuit holds a nested resistor that has no frequency of its own' : null;
}
/* the cheapest pairing of two lists of arcs (cost(i, j)); of the longer list some stay alone. Small lists: at most ten arcs */
function pairing(n, m, cost) {
  let best = new Map([[0, 0]]);                                                // set of the used j -> least cost, n <= m
  for (let i = 0; i < n; i++) { const next = new Map(); for (const [used, s] of best) for (let j = 0; j < m; j++) if (!(used >> j & 1)) { const k = used | 1 << j, v = s + cost(i, j); if (!(next.get(k) <= v)) next.set(k, v); } best = next; }
  return Math.min(...best.values());
}
/* neighbouring temperatures: does the chosen arc continue as an arc that was not chosen? list: [{arcs, use}] in order of
   temperature. Pairs the arcs by their distance (log frequency and log resistance), once freely and once so that chosen arcs
   meet chosen arcs only; reported where the free pairing is closer. Looks at the arcs, not at their names: a fixed value makes
   a name unique within one fit, but does not say that it is the same arc at the next temperature.
   -> [[p, q, chosen arc of p, chosen arc of q, the arc of q that p's arc continues as]] */
export function swaps(list) {
  const out = [], d = (a, b) => Math.log(a.f / b.f) ** 2 + Math.log(a.value / b.value) ** 2, on = (s, a) => s.use.includes(a.R);
  const known = list.filter(s => s.arcs?.some(a => on(s, a)));
  for (let i = 1; i < known.length; i++) {
    const p = known[i - 1], q = known[i], [s, l] = p.arcs.length <= q.arcs.length ? [p, q] : [q, p], pair = cost => pairing(s.arcs.length, l.arcs.length, (a, b) => cost(s.arcs[a], l.arcs[b]));
    if (!(pair(d) < pair((a, b) => (on(s, a) === on(l, b) ? d(a, b) : Infinity)) * (1 - 1e-9))) continue;
    const near = (a, all) => all.reduce((m, b) => (d(a, b) < d(a, m) ? b : m)), A = p.arcs.filter(a => on(p, a)), B = q.arcs.filter(a => on(q, a));
    out.push([p, q, A, B, A.map(a => near(a, q.arcs))]);
  }
  return out;
}
