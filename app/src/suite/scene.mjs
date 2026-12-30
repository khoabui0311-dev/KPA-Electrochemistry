// What happens inside a disc of gel while it is pressed, held and let go: a few moments of a simulation with the pressure of the
// liquid in every cell, how it flows, and one plain sentence each. Every number is read from the run; nothing is invented.
import * as A from '../../lib/kpa_pzsim_analysis.mjs';
const r3 = v => +(+v).toPrecision(3), n3 = v => String(Math.abs(v) < 1e-12 ? 0 : r3(v)).replace('-', '−');
export const PHASES = { before: 'Before', press: 'Press', hold: 'Hold', release: 'Let go', rest: 'Rest' };
/* what makes the voltage in the model, from its inputs; it says nothing about a real gel */
const cause = q => (q.kc || (q.sp && q.iface === 'leak') ? 'In this model the electrode reacts to the pressure' : +q.zf && +q.cf ? 'In this model the moving liquid carries more ions of one sign than of the other' : 'In this model positive and negative ions are not pushed equally');
export function sceneOf(q, s, name) {
  if (q.cfg === 'plane' || q.dim !== '2d' || !s.needMech) return null;
  const G = s.G, o = s.out, a = q.rest0, b = a + q.ramp, c = b + q.hold, d = c + q.ramp, e = d + q.rest, V = t => A.interpolate(o.t, o.V, t) * 1e3, V0 = V(a), log = (x, y, n) => Array.from({ length: n }, (_, i) => (y > x ? x + (y - x) * (((1 + 60) ** ((i + 1) / n) - 1) / 60) : x));
  const plan = [[Math.max(0, a), 'before'], ...[0.33, 0.67, 1].map(f => [a + f * q.ramp, 'press']), ...log(b, c, 8).map(t => [t, 'hold']), ...[0.33, 0.67, 1].map(f => [c + f * q.ramp, 'release']), ...log(d, e, 8).map(t => [t, 'rest'])], seen = new Set(), mid = Math.floor(G.nz / 2), under = Array.from({ length: G.N }, (_, k) => k).filter(k => G.rc[G.ci[k]] < 0.5 * q.a / 1e3), vol = under.reduce((m, k) => m + G.vol[k], 0);
  const frames = plan.map(([t, phase]) => { const i = A.stepAt(s, t); return { i, phase, t: o.t[i] }; }).filter(f => !seen.has(f.i) && seen.add(f.i)).map(({ i, phase, t }) => {
    const p = s.fields(i).p, at = (m, j) => p[G.cell(m, j)] / 1e3, cells = []; for (let j = 0; j < G.nz; j++) for (let m = 0; m < G.nr; m++) cells.push(r3(at(m, j)));
    return { phase, t: r3(t - a), V: V(t) - V0, down: -s.uzAt(t) * 1e6, p: cells, mean: under.reduce((m, k) => m + G.vol[k] * p[k], 0) / vol / 1e3, flow: Array.from({ length: G.nr - 1 }, (_, m) => r3(-(at(m + 1, mid) - at(m, mid)) / (G.rc[m + 1] - G.rc[m]) / 1e3)) };
  });
  const left = v => (Math.abs(Vp) < 1e-9 ? 'There is no voltage' : v / Vp < 0 ? `The voltage has changed sign: ${n3(v)} mV` : `${n3(100 * v / Vp)} % of the voltage is left`);
  const of = ph => frames.filter(f => f.phase === ph), Vp = of('press').at(-1)?.V ?? 0, pTop = of('press').at(-1)?.mean ?? 0;
  for (const f of frames) f.says = { before: 'Nothing moves. Liquid and ions are evenly spread, so there is no voltage.', press: `The press squeezes the liquid under it: its pressure rises to ${n3(f.mean)} kPa. ${cause(q)}, so the voltage changes by ${n3(f.V)} mV.`,
    hold: `Liquid flows out from under the press. ${Math.abs(f.mean - pTop) < 0.05 * Math.abs(pTop) ? `That is slow: its pressure there has hardly changed, ${n3(f.mean)} kPa.` : `Its pressure there went from ${n3(pTop)} to ${n3(f.mean)} kPa.`} ${left(f.V)}.`, release: `The load goes away and the pressure of the liquid falls to ${n3(f.mean)} kPa. The voltage goes back too, to ${n3(f.V)} mV from its start.`,
    rest: `${Math.abs(f.mean) > 0.02 * Math.abs(pTop) ? `The gel has not recovered yet: the liquid is at ${n3(f.mean)} kPa and still flows.` : 'The pressure of the liquid is almost even again.'} ${Math.abs(f.V) > 0.05 * Math.abs(Vp) ? `The voltage is still ${n3(f.V)} mV from its start, so a new press now would not start from rest.` : 'The voltage is almost back at its start.'}` }[f.phase];
  const keep = Array.from(o.t, (t, i) => i).filter(i => o.t[i] >= a - 0.05 * (e - a) && o.t[i] <= e * (1 + 1e-9));
  return { name, r: Array.from(G.r, v => r3(v * 1e3)), z: Array.from(G.z, v => r3(v * 1e3)), a: q.a, ret: q.ret, frames: frames.map(({ mean, ...f }) => ({ ...f, V: r3(f.V), down: r3(f.down) })), marks: { a: 0, b: b - a, c: c - a, d: d - a, e: e - a }, t: keep.map(i => r3(o.t[i] - a)), V: keep.map(i => +(o.V[i] * 1e3 - V0).toPrecision(4)) };
}
/* a stored scene that can be drawn */
export const isScene = c => { const num = l => Array.isArray(l) && l.every(Number.isFinite), n = (c?.r?.length - 1) * (c?.z?.length - 1); return !!c && num(c.r) && num(c.z) && num(c.t) && num(c.V) && c.t.length === c.V.length && Number.isFinite(c.a) && !!c.marks && num(Object.values(c.marks)) && typeof c.name === 'string' && Array.isArray(c.frames) && c.frames.length > 0 && c.frames.every(f => Object.hasOwn(PHASES, f.phase) && num([f.t, f.V, f.down]) && num(f.p) && f.p.length === n && num(f.flow) && f.flow.length === c.r.length - 2 && typeof f.says === 'string'); };
