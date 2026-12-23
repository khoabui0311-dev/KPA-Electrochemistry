// What a charge–discharge file proves about its steps. A switch is known when the file has a line on both sides of it at the same
// time. Otherwise it lies somewhere between two lines: every quantity is then given as its lowest and highest value over all
// possible switch times. No switch time is assumed and no point is added to the data.
//
// Limits rest on two statements, both shown with the result: in the unseen part of a step the current is that of its nearest line,
// and the voltage changes no faster than in the neighbouring half of that
// step, or than its rate grows there from interval to interval. Noise of the voltage is not part of the limits.
const fin = Number.isFinite;
export const KEYS = ['Q', 'Qch', 'CE', 'E', 'Ech', 'EE', 'VE', 'Vd', 'Vc', 'P', 'dV', 'tdis', 'dVir', 'ESR'];
const NEEDS = { Q: 'd', E: 'd', Vd: 'd', P: 'd', dV: 'd', tdis: 'd', Qch: 'c', Ech: 'c', Vc: 'c', CE: 'cd', EE: 'cd', VE: 'cd', dVir: 's', ESR: 's' };

/* fastest change of V in direction dir between the lines i and j (per second), or null without two times */
function rate(t, V, i, j, dir) { let r = null; for (let k = Math.max(1, i + 1); k <= j; k++) if (t[k] > t[k - 1]) { const x = (V[k] - V[k - 1]) / (t[k] - t[k - 1]); r = Math.max(r ?? 0, dir ? dir * x : Math.abs(x)); } return r; }
/* furthest change of V in direction dir within w seconds beyond line i (end = false) or line j (end = true) of a step: the fastest
   rate of the neighbouring half, growing on as it did between the last two intervals. -> function of w, or null */
function reach(t, V, i, j, dir, end) {
  const half = end ? rate(t, V, Math.min(j - 1, (i + j + 1) >> 1), j, dir) : rate(t, V, i, Math.max(i + 1, (i + j) >> 1), dir), top = half ?? rate(t, V, i, j, dir); if (top === null) return null;
  const d = []; for (let n = 1; n <= j - i && d.length < 2; n++) { const k = end ? j - n + 1 : i + n, dt = t[k] - t[k - 1]; if (dt > 0) d.push([dir * (V[k] - V[k - 1]) / dt, dt]); }
  const g = d.length === 2 ? Math.max(0, (d[0][0] - d[1][0]) / ((d[0][1] + d[1][1]) / 2)) : 0;
  return w => (w > 0 ? Math.max(0, top, d[0][0] + g * (d[0][1] + w) / 2) * w : 0);
}

/* the switch after line k of a file without a current column. The line with the extreme voltage belongs to the old step when the next
   change is faster than the new step itself (an IR drop); otherwise it may already belong to the new one. */
function byVoltage(t, V, k, dir, to, sure) {
  const n = t.length; if (k + 1 >= n) return { a: k, b: k, end: true };
  if (t[k + 1] === t[k]) return { a: k, b: k + 1 };
  const far = reach(t, V, k + 1, Math.min(n - 1, to), dir, false), seen = sure || far !== null && dir * (V[k + 1] - V[k]) > far(t[k + 1] - t[k]) * (1 + 1e-6);
  return seen || k === 0 ? { a: k, b: k + 1 } : { a: k - 1, b: k + 1, either: true };
}

/* one cycle: lines that certainly belong to each step, and the two lines between which each switch lies */
function steps(q, m, down) {
  const { t, V, Iarr: A } = q, n = t.length; let cs, ce, ds, de, S = {};
  if (A) {
    const max = A.reduce((x, i) => Math.max(x, Math.abs(i)), 0), way = i => (Math.abs(A[i]) > 0.02 * max ? Math.sign(A[i]) * q.sd : 0);   // 2 % as in the tool
    ds = way(m.i0) > 0 ? m.i0 : m.i0 + 1; de = m.i1; ce = m.ic1; cs = way(m.ic0) < 0 ? m.ic0 : m.ic0 + 1; while (cs > 0 && way(cs - 1) < 0) cs--;
    S = { cs: cs > 0 ? { a: cs - 1, b: cs } : { a: 0, b: 0, begin: true }, ce: { a: ce, b: ce + 1 }, ds: ds > 0 ? { a: ds - 1, b: ds } : { a: 0, b: 0, begin: true }, de: de + 1 < n ? { a: de, b: de + 1 } : { a: de, b: de, end: true } };
  } else {
    S.ds = byVoltage(t, V, m.i0, down, m.i1, m.restDis > 0); S.de = byVoltage(t, V, m.i1, -down, m.i1 + (m.i1 - m.i0), false);
    S.ce = m.i0 === m.ic1 ? S.ds : byVoltage(t, V, m.ic1, down, m.i0, false); S.cs = m.ic0 > 0 ? byVoltage(t, V, m.ic0, -down, m.ic1, m.restCh > 0) : { a: 0, b: 0, begin: true };
    ds = S.ds.b; de = S.de.a; ce = S.ce.a; cs = S.cs.b;
  }
  /* a file that starts under current proves the start of that step only when its clock starts there */
  const known = s => (s.begin ? t[0] === 0 : t[s.a] === t[s.b]);
  return { cs, ce, ds, de, S, shared: S.ce.a === S.ds.a && S.ce.b === S.ds.b, known };
}

/* measured part of a step: charge, energy and duration between two of its lines */
function inside(q, i, j) { const { t, V, Iarr: A, I } = q; let Q = 0, E = 0; for (let k = i + 1; k <= j; k++) { const dt = t[k] - t[k - 1], c = A ? Math.abs(A[k] + A[k - 1]) / 2 : I; Q += c * dt; E += c * (V[k] + V[k - 1]) / 2 * dt; } return { Q, E, T: t[j] - t[i] }; }

/* limits of one cycle; o: {bat, two, half (energy ½CΔV²), int (capacitance from the energy integral)} */
export function limitsOf(q, m, o) {
  const { t, V, Iarr: A, I } = q, down = m.Vend < m.Vtop ? -1 : 1, x = steps(q, m, down), { cs, ce, ds, de, S, known } = x, charge = fin(m.Qch) && ce >= cs, cur = k => (A ? Math.abs(A[k]) : I);
  const exact = { s: known(S.ds), d: known(S.ds) && (known(S.de) || !!S.de.end), c: known(S.cs) && known(S.ce) }; exact.cd = exact.c && exact.d;
  const R = Object.fromEntries(KEYS.map(k => [k, [Infinity, -Infinity]])), put = (k, ...v) => { for (const y of v) { if (Number.isNaN(y)) { R[k] = [NaN, NaN]; return; } R[k][0] = Math.min(R[k][0], y); R[k][1] = Math.max(R[k][1], y); } };
  /* rests that are said to exist but were not found, without a current column: their time cannot be told from charge or discharge */
  if (de <= ds || (!A && o.rest && !exact.cd && !q.rests)) return { ...x, exact: { s: false, d: false, c: false, cd: false }, C: NaN, R: Object.fromEntries(KEYS.map(k => [k, [NaN, NaN]])) };

  /* relaxation right after the switch, which the tool counts to the drop */
  let kr = ds; while (kr < de - 1 && t[kr] - t[m.i0] < m.tIR - 1e-12) kr++;
  /* capacitance: recorded lines of the discharge only, so no switch time enters */
  const part = inside(q, kr, de), dVin = Math.abs(V[kr] - V[de]); let C = m[o.int ? 'Cint' : 'Cslope'];
  if (!exact.d) C = !(dVin > 0) ? NaN : !o.int ? part.Q / dVin : o.two ? 2 * part.E / (V[kr] ** 2 - V[de] ** 2) * Math.sign(V[kr] ** 2 - V[de] ** 2) * Math.sign(part.E) : 2 * Math.abs(part.E - V[de] * part.Q) / dVin ** 2;

  /* the unseen parts */
  const D = inside(q, ds, de), H = charge ? inside(q, cs, ce) : null, no = w => (w > 0 ? NaN : 0), rs = reach(t, V, kr, de, down, false) ?? no, re = reach(t, V, kr, de, down, true) ?? no, as = (H && reach(t, V, cs, ce, -down, false)) || no, ae = (H && reach(t, V, cs, ce, -down, true)) || no;
  const ends = s => (known(s) || s.end ? [t[s.a]] : s.begin ? [-Infinity] : [t[s.a], t[s.b]]);
  /* energy of an unseen part of w seconds next to line k: its voltage goes from V[k] towards `dir` at up to far(w) */
  const e = (k, w, far, dir) => (w > 0 ? [V[k], V[k] + dir * far(w) / 2].map(v => cur(k) * w * v).sort((a, b) => a - b) : [0, 0]);
  for (const a of ends(S.ds)) for (const b of ends(S.de)) {
    const w0 = t[ds] - a, w1 = b - t[de], Q = D.Q + cur(ds) * w0 + cur(de) * w1, T = D.T + w0 + w1, dV = dVin + (w0 === Infinity ? NaN : rs(w0) + re(w1)), e0 = e(ds, w0, rs, -down), e1 = e(de, w1, re, down);
    const E = [0, 1].map(i => D.E + e0[i] + e1[i]); put('Q', Q); put('tdis', T); put('dV', dVin, dV); put('Vd', ...E.map(v => v / Q));
    const En = o.half ? [0.5 * C * dVin ** 2, 0.5 * C * dV ** 2] : E; put('E', ...En); put('P', ...En.map(v => v / T));
    if (H) for (const c of x.shared ? [a] : ends(S.ce)) for (const f of ends(S.cs)) {
      const u0 = t[cs] - f, u1 = c - t[ce], Qc = H.Q + cur(cs) * u0 + cur(ce) * u1; put('Qch', Qc); if (Qc > 0) put('CE', 100 * Q / Qc);
      if (u0 === Infinity) { put('Ech', NaN); put('Vc', NaN); put('EE', NaN); put('VE', NaN); continue; }
      const h0 = e(cs, u0, as, down), h1 = e(ce, u1, ae, -down), Ec = [0, 1].map(i => H.E + h0[i] + h1[i]); put('Ech', ...Ec); put('Vc', ...Ec.map(v => v / Qc)); for (const p of E) for (const g of Ec) { put('EE', g > 0 ? 100 * p / g : NaN); put('VE', g > 0 ? 100 * p / Q / (g / Qc) : NaN); }
    }
  }
  for (const k of KEYS) if (R[k][0] === Infinity) R[k] = [NaN, NaN];

  /* IR drop: the change between the last line before and the first line after the switch, less what the voltage can have moved by itself */
  const dt = t[S.ds.b] - t[S.ds.a], i0 = S.ds.either ? S.ds.b - 1 : S.ds.a, step = down * (V[ds] - V[i0]), w = t[ds] - t[i0], dI = A ? Math.abs(A[ds] - A[i0]) : (m.restDis > 0 ? 1 : 2) * I;
  if (exact.s) { const v = m.dVir || (step < 0 ? NaN : step); R.dVir = [v, v]; R.ESR = dI > 0 ? [v / dI, v / dI] : [NaN, NaN]; }
  else {
    const rest = rate(t, V, ce + 1, i0, 0) ?? NaN, before = x.shared ? ae : w => rest * w, later = m.tIR > w ? Math.max(0, m.dVir - Math.max(0, step - slope(q, m) * w)) : 0;
    let lo = Math.max(0, step - rs(w)) + later, hi = Math.max(0, x.shared ? down * (V[ds] - V[ce]) + ae(t[ds] - t[ce]) : step + before(w)) + later;
    if (S.ds.either) { lo = 0; hi = Math.max(hi, before(dt - w) + down * (V[i0] - V[S.ds.a])); }
    R.dVir = fin(lo) && fin(hi) ? [lo, hi] : [NaN, NaN]; R.ESR = dI > 0 ? R.dVir.map(v => v / dI) : [NaN, NaN];
  }
  return { ...x, exact, C, R, dI };
}
/* median slope of the middle half of the discharge, as the tool uses it for the drop */
function slope({ t, V }, m) { const s = []; for (let k = m.i0 + 1; k <= m.i1; k++) if (t[k] > t[k - 1]) s.push(Math.abs((V[k] - V[k - 1]) / (t[k] - t[k - 1]))); const a = Math.floor(s.length * 0.25), h = s.slice(a, Math.max(a + 1, Math.floor(s.length * 0.75))).sort((x, y) => x - y); return h[h.length >> 1] ?? 0; }

/* a quantity: the value of the tool where the file proves it, else its limits. {v, lo, hi} with v null when not proven */
export function quantity(key, value, list) {
  if (!list.length) return { v: value, lo: value, hi: value }; if (list.every(l => l.exact[NEEDS[key]])) { const v = key === 'dVir' || key === 'ESR' ? mean(list.map(l => l.R[key][0])) : value; return { v, lo: v, hi: v }; }
  return { v: null, lo: mean(list.map(l => l.R[key][0])), hi: mean(list.map(l => l.R[key][1])) };
}
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
/* a straight line through limits: every weight takes the end that makes the result smallest or largest */
export function lineLimits(x, lo, hi, at) {
  const n = x.length, mx = mean(x), xx = x.reduce((s, v) => s + (v - mx) ** 2, 0); if (n < 3 || !(xx > 0) || ![...lo, ...hi].every(fin)) return null;
  const w = x.map(v => (v - mx) / xx), u = x.map((_, i) => 1 / n + (at - mx) * w[i]), ext = c => [0, 1].map(s => c.reduce((a, k, i) => a + k * ((k > 0) === !!s ? hi[i] : lo[i]), 0)), [m0, m1] = ext(w), [q0, q1] = ext(u); if (!(q0 > 0)) return null;
  const r = [m0 / q0, m0 / q1, m1 / q0, m1 / q1].map(v => -100 * v); return [Math.min(...r), Math.max(...r)];
}
/* charge and discharge of one cycle at the limiting switch times, for the pseudo-OCV: the unseen part keeps the voltage of its nearest line */
export function corners(q, l) {
  const { t, V, Iarr: A, I, sd = -1 } = q, { S, known } = l, out = [], opt = s => (known(s) || s.end || s.begin ? [t[s.a]] : [t[s.a], t[s.b]]);
  const make = (i, j, a, b, sign) => { const T = [], U = [], J = [], add = (x, k) => { T.push(x); U.push(V[k]); J.push(sign * (A ? Math.abs(A[k]) : I)); }; if (a < t[i]) add(a, i); for (let k = i; k <= j; k++) add(t[k], k); if (b > t[j]) add(b, j); return { T, U, J }; };
  for (const a of opt(S.ds)) for (const b of opt(S.de)) for (const c of l.shared ? [a] : opt(S.ce)) for (const f of opt(S.cs)) {
    const h = make(l.cs, l.ce, Math.min(f, t[l.cs]), Math.max(c, t[l.ce]), -sd), d = make(l.ds, l.de, Math.min(a, t[l.ds]), Math.max(b, t[l.de]), sd), n = h.T.length;
    out.push({ pairs: [{ I, d: { t: [...h.T, ...d.T], V: [...h.U, ...d.U], Iarr: [...h.J, ...d.J], sd }, all: [{ tch: 1, ic0: 0, ic1: n - 1, i0: n, i1: n + d.T.length - 1 }], pk: { idx: [0] } }] });
  }
  return out;
}
