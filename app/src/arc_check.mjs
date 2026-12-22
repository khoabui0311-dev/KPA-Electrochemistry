// Is there an arc behind a resistance that was read as if there were none? Two circuits of EIS-01 are fitted to the same
// points: a resistor with a blocking electrode, and a resistor with one arc. Nothing here gives a resistance to the user:
// the answer only decides whether the reading may stand, needs a warning, or needs the user's own choice.
import { fitEIS, parseCircuit, circuitParams, circuitGuess } from '../lib/kpa_eis.mjs';

/* frequency of the top of an arc R ‖ CPE(Q, n), Hz (C: n = 1) */
export const topFrequency = (R, Q, n = 1) => 1 / (2 * Math.PI * (R * Q) ** (1 / n));
/* Akaike criterion with the small-sample term, for m residuals; smaller = better supported */
const aicc = (F, m) => (m > F.k + 1 ? m * Math.log(Math.max(F.chi ** 2, 1e-20)) + 2 * F.k + (2 * F.k * (F.k + 1)) / (m - F.k - 1) : NaN);

const MATCH = 0.05;                                                 // a circuit describes the points when the misfit is below 5 % of |Z| (as before)

/* best of the tool's own start and starts with the inductance read from the highest frequency */
function best(s, circuit) {
  const c = parseCircuit(circuit), params = circuitParams(c.tree), hi = s.f.indexOf(Math.max(...s.f)), L = Math.max(-s.y[hi], 0) / (2 * Math.PI * s.f[hi]);
  let out = null;
  const guess = () => { try { return circuitGuess(s, c.tree, params); } catch { return null; } };
  for (const n of [null, 0.9, 0.6]) {
    const g = n && guess(); if (n && !g) continue;
    if (n) for (const p of params) if (p.n) g[p.key] = n; else if (p.el === 'L' && L > 0) g[p.key] = L;
    try { const F = fitEIS(s, circuit, g ? { init: g } : {}); if (!F.error && (!out || F.chi < out.chi)) out = { ...F, k: params.length }; } catch { /* another start */ }
    if (out && out.chi < 1e-6) break;
  }
  return out;
}
/* spectrum {f, x, y = −Z″}. -> null (cannot be tested) or {arc: null | {f, inside}, chi: misfit of the blocking circuit}.
   f: frequency of the top of the arc; inside: the top lies in the measured range */
export function lookForArc(s) {
  const L = s.y.some(v => v < 0) ? 'L1-' : '', m = 2 * s.x.length, list = (...c) => c.map(t => best(s, L + t)).filter(Boolean).sort((a, b) => aicc(a, m) - aicc(b, m));
  const [B] = list('R1-CPE1');
  if (!B) return null;
  // an arc counts when it describes the points, does so better than the blocking circuit, and the points determine its size
  const A = list('R1-p(R2,CPE1)', 'R1-p(R2,C1)').find(F => F.chi < MATCH && aicc(F, m) < aicc(B, m) && F.se.R2 > 0 && F.se.R2 <= 0.5 * F.P.R2);
  const f = A && ('C1' in A.P ? topFrequency(A.P.R2, A.P.C1) : topFrequency(A.P.R2, A.P['CPE1.Q'], A.P['CPE1.n']));
  return { arc: A ? { f, inside: f >= Math.min(...s.f) } : null, chi: B.chi, match: B.chi < MATCH };
}
