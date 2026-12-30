// The history of a piezoionic recording: every press with the state it starts from, and a fit of the raw voltage over all presses
// at once, tested on presses it has not seen. Events and load come from KPA-PIEZO-01; the three models are written here.
import { Piezo, PzGlobal } from '../../lib/kpa_piezo.mjs';
import { PIEZO_COMMIT } from '../version.mjs';
import { LOAD, EVENTS, start, recording, eventsOf, recFigure } from './piezo.mjs';
import { refuse } from './workflow.mjs';

const TOOL = 'KPA app, events of KPA-PIEZO-01', fin = Number.isFinite, k = v => (fin(v) ? v * 1e3 : null), g3 = v => +v.toPrecision(3);
const mean = a => a.reduce((s, v) => s + v, 0) / a.length, rms = a => Math.sqrt(mean(a.map(v => v * v))), spread = a => Math.max(...a) / Math.min(...a);
const FIND = EVENTS.filter(f => !['dx', 'drop'].includes(f.k));

/* presses and the release after each; presses and releases must take turns. A press without a hold is one event of the load that
   goes there and back: it is read as a press, and a release when half of the load is gone (D is the time between the two halves) */
export function pressesOf(q, ev) {
  ev = ev.flatMap(x => (x.type === 'pulse' && x.src === 'load' && x.D > 0 && x.dX > 0 ? [{ ...x, type: 'press' }, { ...x, type: 'release', ts: x.ts + x.D, dX: -x.dX, half: true }] : [x]));
  const e = ev.filter(x => x.type === 'press' || x.type === 'release'); if (e.length < ev.length) refuse('Pulses shorter than the detection window cannot be read as a press and a release. Lower "Longest load change", or type the times.');
  const bad = e.findIndex((x, i) => x.type !== (i % 2 ? 'release' : 'press'));
  if (bad >= 0) refuse(`${bad ? `The events at ${g3(e[bad - 1].ts)} s and ${g3(e[bad].ts)} s are both a ${e[bad].type}` : 'The first event is a release'}: presses and releases must take turns. Raise the threshold if one of them is not real, or type the times.`);
  const out = []; for (let i = 0; i < e.length; i += 2) out.push({ press: e[i], release: e[i + 1] || null, next: e[i + 2]?.ts ?? q.t.at(-1) }); return out;
}
const during = (q, a, b) => { const o = []; for (let i = 0; i < q.t.length; i++) if (q.t[i] >= a && q.t[i] <= b) o.push(i); return o; };
/* what is read directly from the recording for each press; V in volts, times in s, slope in V/s */
const CLEAN = 3;                                                                    // points between the press and its release that a peak needs
export function readPresses(q, list, pre) {
  const dt = Piezo.dtOf(q.t), gap = Math.max(0.5, 3 * dt);                                  // the start of an event is not known better than this
  return list.map(({ press, release, next }, i) => {
    const s = press.ts, from = i ? list[i - 1].release.ts : q.t[0], rest = s - from, w = during(q, Math.max(s - pre, i ? from + rest / 2 : from), s - gap), r = { s, rest, first: !i, hold: release ? release.ts - s : null };
    if (w.length >= 3) { const x = w.map(j => q.t[j]), y = w.map(j => q.V[j]), mx = mean(x), sxx = x.reduce((a, v) => a + (v - mx) ** 2, 0); r.V0 = mean(y); r.slope = x.reduce((a, v, j) => a + (v - mx) * (y[j] - r.V0), 0) / sxx; }
    /* the first response gives the sign; a slow change to the other side during the hold can be larger and is not the peak */
    const short = release && r.hold < 4 * gap; let h = during(q, s, release ? release.ts - (short ? dt / 2 : gap) : next - gap); if (!h.length || !fin(r.V0)) return r;
    /* a press that is released at once: its release is the time when half of the load is gone, so the points on the way down are left out */
    if (short && release.half && q.X) { const on = h.map(j => Math.abs(q.X[j] - q.X[w.at(-1)])), top = Math.max(...on); h = h.slice(0, on.findLastIndex(v => v >= 0.9 * top) + 1); }
    if (release && h.filter(j => q.t[j] > s).length < CLEAN) { r.few = true; return r; }
    const first = h.filter(j => q.t[j] <= s + Math.max(2, 1.5 * (press.R || 0))), sg = Math.sign(first.reduce((b, j) => (Math.abs(q.V[j] - r.V0) > Math.abs(b) ? q.V[j] - r.V0 : b), 0)) || 1, ip = h.reduce((b, j) => (sg * q.V[j] > sg * q.V[b] ? j : b), h[0]); r.peak = q.V[ip] - r.V0; r.tPeak = q.t[ip] - s;
    if (release && !short) { r.end = mean(h.filter(j => q.t[j] >= release.ts - gap - Math.min(1, r.hold / 10)).concat(h.at(-1)).map(j => q.V[j])) - r.V0;
      const after = during(q, release.ts, next - gap), ve = r.end + r.V0; if (after.length) { const dip = after.filter(j => q.t[j] <= release.ts + Math.max(r.hold / 2, 2)); r.back = (sg > 0 ? Math.min : Math.max)(...dip.map(j => q.V[j])) - ve; r.after = r.end + r.back; r.ratio = -r.after / r.peak; r.crossed = -r.end / r.peak > 0.1; } }
    /* a short press has no end of the hold; what follows its release is read on its own, never as the peak */
    if (short) { const after = during(q, release.ts, Math.min(release.ts + Math.max(r.hold / 2, 2), next - gap)); if (after.length) r.after = (sg > 0 ? Math.min : Math.max)(...after.map(j => q.V[j])) - r.V0; }
    return r;
  });
}
/* One relaxation, dV/dt + V/τ = k·dP/dt, equal ramps: the voltage after the release goes below the voltage before the press by
   1 − exp(−D/τ) of the peak, with D from the start of the press to the start of the release, also for ramps that take time.
   → τ that fits the measured ratios best, or NaN when they do not hold it */
export function tauOfHolds(l) {
  const lo = Math.log(Math.min(...l.map(r => r.hold)) / 50), hi = Math.log(Math.max(...l.map(r => r.hold)) * 50), n = 4000, miss = i => { const tau = Math.exp(lo + (hi - lo) * i / n); return l.reduce((s, r) => s + (r.ratio - 1 + Math.exp(-r.hold / tau)) ** 2, 0); };
  let b = 0, m = Infinity; for (let i = 0; i <= n; i++) { const v = miss(i); if (v < m) { m = v; b = i; } } return b && b < n ? Math.exp(lo + (hi - lo) * b / n) : NaN;
}
const holdsOf = l => l.map(r => r.hold).sort((a, b) => a - b).filter((v, i, a) => !i || v > 1.1 * a[i - 1]).length;
/* the next test for each question that this recording cannot answer: [question, why not, test] */
export function nextTests(q, rows, tol) {
  const out = [], rest = rows.filter(r => !r.first).map(r => r.rest), hold = rows.map(r => r.hold).filter(fin), late = rows.filter(r => r.unsteady);
  out.push(['Does the voltage drift by itself?', 'A recording with presses cannot separate drift from memory.', 'Record the same cell without pressing it, for example for 60 min. Then only the electrodes in the pure liquid, and the leads connected to each other: they show how much comes from the electrodes and the instrument.']);
  if (late.length) out.push(['What does the gel do from rest?', `The voltage still moved by more than ${tol} % of the peak per minute before press ${late.map(r => r.n).join(', ')}.`, 'Wait until the voltage is steady before each press, judged by a straight line through the last 5 min or more, together with the force or the position that the instrument does not hold.']);
  if (rest.length < 2 || spread(rest) < 1.5) out.push(['Does the gel remember the press before?', rest.length < 2 ? 'There are too few presses.' : `All rests are about ${g3(mean(rest))} s.`, 'Change only the rest, for example 5, 30, 60, 300 and 1200 s, in random order. Compare the voltage before the next press, and its peak.']);
  if (hold.length < 2 || spread(hold) < 1.5) out.push(['Does the voltage settle at a new value while the gel is held, and is a release the reverse of a press?', hold.length < 2 ? 'There are too few holds.' : `All holds are about ${g3(mean(hold))} s.`, 'Change only the hold, for example 5, 10, 20, 60 and 300 s, in random order. Keep the force, both speeds and a long rest the same. If one relaxation is enough, the voltage after the release goes below the voltage before the press by 1 − exp(−hold/τ) of the peak. If it levels off below 1, the held gel has a new rest value or the release is not the reverse of the press.']);
  if (!q.X) out.push(['Did every press push equally hard?', 'No load was recorded.', 'Record force or displacement together with the voltage. A force that relaxes at constant displacement shows the network and the liquid without the electrodes.']);
  out.push(['Does the voltage come from the gel or from the electrodes?', 'One voltage cannot tell.', 'Change only the electrode material, then only the thickness. Measure the impedance with and without the load.']);
  return out;
}
const presses = {
  id: 'pz-press', version: 2, form: 'pz', start, title: 'Every press, and what to test next', tool: TOOL, library: PIEZO_COMMIT, kinds: ['piezo'], max: 1, about: 'Reads each press from the raw voltage: the voltage it starts from, whether that was steady, the rest before, the peak and the end of the hold. Then says which questions this recording cannot answer, and which test would.',
  fields: [...LOAD, ...FIND, { type: 'head', label: 'State before a press' }, { k: 'hpre', label: 'Read from the last', unit: 's before', type: 'num', pos: true, req: true, def: '10' }, { k: 'htol', label: 'Steady if it moves less than', unit: '% of the peak per min', type: 'num', pos: true, req: true, def: '5', help: 'Your choice. Also the limit for “back to the start”, in % of the peak.' }],
  run({ data, extra }, p, R) {
    const q = recording(data[0], extra, p, R), rows = readPresses(q, pressesOf(q, eventsOf(q, p, R)), p.hpre), ok = rows.filter(r => fin(r.peak)); if (!ok.length) refuse(rows.some(r => r.few) ? `No peak is given: fewer than ${CLEAN} points lie between each press and its release. Record more points per second, or hold the press longer.` : 'No press has enough points before and after it.');
    const top = mean(ok.map(r => Math.abs(r.peak))); rows.forEach((r, i) => { r.n = i + 1; r.unsteady = fin(r.slope) && Math.abs(r.slope) * 60 > p.htol / 100 * top; r.off = fin(r.V0) ? r.V0 - ok[0].V0 : NaN; });
    const few = rows.filter(r => r.few); if (few.length) R.warn(`Press ${few.map(r => r.n).join(', ')}: fewer than ${CLEAN} points between the press and its release, so no peak is given. The voltage after the release is not taken for it.`);
    const pk = ok.map(r => k(r.peak)), last = ok.at(-1), rests = rows.slice(1).map(r => r.rest), say = a => (spread(a) < 1.02 ? `${g3(mean(a))}` : `${g3(Math.min(...a))} to ${g3(Math.max(...a))}`);
    R.value('Presses', rows.length, '').value('Peak above the voltage before, mean', mean(pk), 'mV', { note: `${g3(Math.min(...pk))} to ${g3(Math.max(...pk))}` });
    if (ok.length > 1) R.value('OCV before the last press, change from the first', k(last.off), 'mV', { note: `${g3(100 * Math.abs(last.off) / top)} % of the mean peak` }).value('Rest between presses', mean(rests), 's', { note: say(rests) });
    R.table('Presses', ['Press', 'Start (s)', 'Rest before (s)', 'Hold (s)', 'OCV before (mV)', 'Change from the first (mV)', 'Slope before (mV/min)', 'Steady before', 'Peak above before (mV)', 'Time to peak (s)', 'End of hold above before (mV)', 'Jump at the release (mV)', 'After the release above before (mV)', 'Negative to positive peak', 'Of that, already before the release'],
      rows.map(r => [r.n, r.s, r.rest, r.hold, k(r.V0), k(r.off), fin(r.slope) ? r.slope * 6e4 : null, fin(r.slope) ? (r.unsteady ? 'no' : 'yes') : null, k(r.peak), r.tPeak, k(r.end), k(r.back), k(r.after), fin(r.ratio) ? r.ratio : null, fin(r.ratio) ? Math.max(0, -r.end / r.peak) : null]), 'Read from the measured points, no baseline taken off and no model. The rest is counted from the start of the release before; for the first press from the start of the file. Negative to positive peak: how far the voltage goes below the voltage before the press, divided by the peak; below zero means that it stays above. The last column is the part that was reached during the hold.');
    R.table('What to test next', ['Question', 'Why this recording cannot answer it', 'Test'], nextTests(q, rows, p.htol));
    const away = ok.filter(r => Math.abs(r.off) > p.htol / 100 * top); if (away.length) R.warn(`Press ${away.map(r => r.n).join(', ')} did not start from the voltage of the first one. It may be memory of the gel or the electrodes, or drift: do not set the voltage to zero before each press.`);
    if (rows.some(r => r.unsteady)) R.warn(`Not steady before press ${rows.filter(r => r.unsteady).map(r => r.n).join(', ')}: these presses do not start from rest.`);
    const jump = ok.filter(r => fin(r.back) && r.back), ratio = jump.length ? mean(jump.map(r => Math.abs(r.back / r.peak))) : NaN; if (ratio < 0.5 || ratio > 2) R.warn(`The jump at a release is ${g3(ratio)} times that of a press. A linear model with one response for both, like most of the simulation, cannot give that.`);
    const held = ok.filter(r => fin(r.ratio)), tau = held.length && holdsOf(held) >= 3 ? tauOfHolds(held) : null, early = held.filter(r => r.crossed);
    if (early.length) R.warn(`Press ${early.map(r => r.n).join(', ')}: the voltage went below the voltage before the press while the gel was still held. The release did not make that negative signal, and one relaxation cannot give it: no τ is taken from the hold time.`);
    if (tau !== null && !early.length) {
      const model = h => 1 - Math.exp(-h / tau), l = [...held].sort((a, b) => a.hold - b.hold), top1 = l.at(-1).hold, xs = Array.from({ length: 81 }, (_, i) => top1 * i / 80), worst = fin(tau) ? Math.max(...l.map(r => Math.abs(r.ratio - model(r.hold)))) : NaN;
      if (fin(tau)) R.value('τ from the hold time', tau, 's', { note: 'one relaxation, fitted to the ratios' });
      R.table('Hold time and the release', ['Press', 'Hold (s)', 'Negative to positive peak', 'One relaxation gives', 'Difference'], l.map(r => [r.n, r.hold, r.ratio, fin(tau) ? model(r.hold) : null, fin(tau) ? r.ratio - model(r.hold) : null]), 'One relaxation, dV/dt + V/τ = k·dP/dt, gives 1 − exp(−hold/τ). It needs the same force and equal speeds for press and release. The same curve can come from the gel, the electrodes or a piezoelectric layer: it does not identify the mechanism.');
      R.figure('Hold time and the release', { x: { label: 'Hold (s)' }, y: { label: 'Negative to positive peak' }, series: [{ name: 'measured', slot: 0, line: false, markers: true, kind: 'fit', x: l.map(r => r.hold), y: l.map(r => r.ratio) }, ...(fin(tau) ? [{ name: '1 − exp(−hold/τ)', slot: 1, kind: 'fit', x: xs, y: xs.map(model) }] : [])] });
      if (!(worst <= 0.1)) R.warn('The release does not follow one relaxation: the negative peak differs from 1 − exp(−hold/τ) by more than 0.1 of the positive one. Do not use this τ.');
    }
    recFigure(R, [q], 'Recording, raw', [{ name: 'before each press', slot: 1, line: false, markers: true, kind: 'fit', x: ok.map(r => r.s), y: ok.map(r => k(r.V0)) }]);
    const line = (name, slot, f, x = r => r.n) => { const l = ok.filter(r => fin(f(r)) && fin(x(r))); return { name, slot, kind: 'fit', markers: true, x: l.map(x), y: l.map(r => k(f(r))) }; };
    R.figure('Press by press', { x: { label: 'Press' }, y: { label: 'Voltage (mV)' }, series: [line('OCV before', 1, r => r.V0), line('peak above before', 0, r => r.peak), line('end of hold above before', 2, r => r.end)] }, ...(rests.length > 1 && spread(rests) >= 1.5 ? [{ x: { label: 'Rest before (s)' }, y: { label: 'Voltage (mV)' }, series: [line('OCV before, change from the first', 1, r => r.off, r => (r.first ? NaN : r.rest)), line('peak above before', 0, r => r.peak, r => (r.first ? NaN : r.rest))].map(s => ({ ...s, line: false })) }] : []));
    R.method('OCV before: mean of the raw points in the chosen time before the press, at most the second half of the rest. Slope: straight line through the same points.', 'Peak: the farthest measured point during the hold, on the side to which the voltage first moves. The search ends before the release. A press that is released at once has no end of the hold. Jump at the release: from the end of the hold to the lowest point (highest, if a press lowers the voltage) in the first half hold after it.', 'τ from the hold time: least squares on the negative to positive peak, for at least three different holds.', 'The raw data are not changed.');
  },
};

/* ---------- raw OCV over all presses ---------- */
export const LADDER = { M0: ['one relaxation', 'the voltage returns to one rest value', 1], M1: ['one relaxation, new rest value', 'the voltage relaxes to a value that depends on the load', 1], M2: ['two relaxations, new rest value', 'the rest value also follows a second state that decays, such as the pressure of the liquid', 2] };
/* V = c0 + (c1·t) + for each source x: M0 A·z; M1 A·z + K·x; M2 K·(x − z1) + P·(z2 − z1). z: x passed through a relaxation */
export function columnsOf(model, t, sources, taus, line, span) {
  const c = [new Float64Array(t.length).fill(1)]; if (line) c.push(Float64Array.from(t, v => (v - t[0]) / span));
  for (const x of sources) { const z = taus.map(tau => PzGlobal.filt(t, x, tau)); if (model === 'M2') c.push(x.map((v, i) => v - z[0][i]), z[1].map((v, i) => v - z[0][i])); else { c.push(z[0]); if (model === 'M1') c.push(x); } }
  return c;
}
const at = (c, p, i) => { let s = 0; for (let j = 0; j < c.length; j++) s += p[j] * c[j][i]; return s; };
/* the load as a time course; durations of a press and a release are fitted when no load was recorded */
function sourcesOf(q, list, split, dur, n) {
  let up, dn; const t = q.t.subarray(0, n);
  if (q.X) { up = new Float64Array(n); dn = new Float64Array(n); const top = q.X.reduce((m, v) => Math.max(m, Math.abs(v - q.X[0])), 0); for (let i = 1; i < n; i++) { const d = (q.X[i] - q.X[i - 1]) / top; up[i] = up[i - 1] + Math.max(d, 0); dn[i] = dn[i - 1] + Math.min(d, 0); } }
  else { const ramp = (s, R, v) => { const u = (v - s) / R; return u <= 0 ? 0 : u >= 1 ? 1 : u; }; up = Float64Array.from(t, v => list.reduce((s, x) => s + ramp(x.press.ts, dur[0], v), 0)); dn = Float64Array.from(t, v => -list.reduce((s, x) => s + (x.release ? ramp(x.release.ts, dur[1], v) : 0), 0)); }
  return split ? [up, dn] : [up.map((v, i) => v + dn[i])];
}
export function fitRaw(q, list, { model, split, line, end }) {
  const nt = LADDER[model][2], n = q.t.findIndex(v => v >= end), stop = n < 0 ? q.t.length : n, step = Math.max(1, Math.ceil(stop / 1500)), idx = []; for (let i = 0; i < stop; i += step) idx.push(i);
  const dt = Piezo.dtOf(q.t), span = q.t[stop - 1] - q.t[0], lo = Math.log(Math.max(2 * dt, 1e-4)), hi = Math.log(3 * span), dlo = Math.log(Math.max(dt, 1e-3)), hold = Math.min(...list.map(x => (x.release ? x.release.ts - x.press.ts : Infinity)), 60), dhi = Math.log(Math.max(hold / 4, 4 * dt)), y = idx.map(i => q.V[i]);
  const read = th => ({ taus: th.slice(0, nt).map(v => Math.exp(Math.min(hi, Math.max(lo, v)))), dur: q.X ? null : th.slice(nt).map(v => Math.exp(Math.min(dhi, Math.max(dlo, v)))) });
  // only the fitted part is worked out during the search
  const cols = (taus, dur, m) => columnsOf(model, q.t.subarray(0, m), sourcesOf(q, list, split, dur, m), taus, line, q.t.at(-1) - q.t[0]);
  const solve = th => { const { taus, dur } = read(th); if (nt === 2 && Math.abs(Math.log(taus[1] / taus[0])) < 0.1) return null; const c = cols(taus, dur, stop), r = Piezo.lsq(c.map(a => idx.map(i => a[i])), y); return r && { p: r.p, ssr: r.ssr, taus, dur }; };
  let best = null; const f = th => solve(th)?.ssr ?? Infinity, starts = nt === 1 ? [[hold / 10], [hold], [10 * hold]] : [[hold / 20, hold / 2], [hold / 10, 3 * hold]];
  for (const s of starts) { const x0 = [...s.map(Math.log), ...(q.X ? [] : [Math.log(Math.min(Math.exp(dhi), 1)), Math.log(Math.min(Math.exp(dhi), 1))])], a = PzGlobal.nelder(f, x0, x0.map(() => 0.7), 160), b = PzGlobal.nelder(f, a.x, x0.map(() => 0.2), 120), z = b.f < a.f ? b : a; if (!best || z.f < best.f) best = z; }
  const r = best && fin(best.f) ? solve(best.x) : null; if (!r) return null;
  const c = cols(r.taus, r.dur, q.t.length), V = Float64Array.from(q.t, (_, i) => at(c, r.p, i)), err = (a, b) => { const o = []; for (let i = a; i < b; i++) o.push(q.V[i] - V[i]); return o.length ? rms(o) : NaN; };
  return { model, split, V, taus: r.taus.slice().sort((a, b) => a - b), dur: r.dur, p: r.p, bound: r.taus.some(v => v > 2.99 * span || v < 2.02 * dt), fit: err(0, stop), out: err(stop, q.t.length), stop };
}
const nameOf = f => `${f.model}${f.split ? ', press and release apart' : ''}`;
const raw = {
  id: 'pz-raw', form: 'pz', start, title: 'Raw OCV, from the simplest model up', tool: TOOL, library: PIEZO_COMMIT, kinds: ['piezo'], max: 1, about: 'Fits the first presses of the raw recording with three models, simplest first, and lets each predict the presses it has not seen. The voltage is never set to zero between presses. No relaxation time is given the name of a mechanism.',
  fields: [...LOAD, ...FIND, { type: 'head', label: 'Fit and prediction' }, { k: 'train', label: 'Presses used for the fit', type: 'num', int: true, min: 1, ph: 'about two thirds', help: 'The others are predicted.' }, { k: 'rdrift', label: 'Drift of the instrument', type: 'select', req: true, def: '0', options: [['0', 'none'], ['1', 'a line']], help: 'A line also takes up slow memory of the gel. A recording without presses shows which it is.' }],
  run({ data, extra, progress }, p, R) {
    const q = recording(data[0], extra, p, R), list = pressesOf(q, eventsOf(q, p, R)); if (q.X && q.X.some(v => !fin(v))) refuse('The load has gaps; this fit needs it for the whole recording.');
    if (list.length < 2) refuse('At least two presses are needed: one to fit and one to predict.'); const n = p.train ?? Math.max(1, Math.floor(2 * list.length / 3)); if (n >= list.length) refuse(`Only ${list.length} presses were found: use at most ${list.length - 1} for the fit.`);
    const end = list[n].press.ts - Math.max(0.5, 3 * Piezo.dtOf(q.t)), line = p.rdrift === '1', runs = [], plan = Object.keys(LADDER).flatMap(m => [false, true].map(split => ({ model: m, split })));
    plan.forEach((x, i) => { const f = fitRaw(q, list, { ...x, line, end }), all = fitRaw(q, list, { ...x, line, end: Infinity }); progress((i + 1) / plan.length); if (f) runs.push({ ...f, all }); }); if (!runs.length) refuse('None of the models could be fitted.');
    const noise = Piezo.noiseOf(q.V), i0 = runs[0].stop, held = q.V[i0 - 1], none = rms(Array.from(q.V.subarray(i0), v => v - held)), size = f => f.p.length + f.taus.length + (q.X ? 0 : 2), good = Math.min(...runs.map(f => f.out)), pick = runs.filter(f => f.out <= 1.1 * good).sort((a, b) => size(a) - size(b))[0], shaky = f => f.bound || !f.all || f.taus.some((v, i) => Math.abs(Math.log(v / f.all.taus[i])) > Math.log(1.5));
    R.value('Simplest model that predicts as well as the best', nameOf(pick), '', { note: LADDER[pick.model][1] }).value('Prediction error of that model (rms)', k(pick.out), 'mV', { note: `on presses ${n + 1} to ${list.length}; in the fit ${g3(k(pick.fit))} mV` }).value('Noise of the recording (rms)', k(noise), 'mV');
    const T = (a, i) => (a && a[i] !== undefined ? a[i] : null);
    R.table('Models', ['Model', 'What it says', 'Fitted numbers', 'Error in the fit (mV)', 'Error in the prediction (mV)', 'τ, fast (s)', 'τ, slow (s)', 'τ, fast, from all presses (s)', 'τ, slow, from all presses (s)', 'τ holds'],
      [...runs.map(f => [nameOf(f), LADDER[f.model][0], size(f), k(f.fit), k(f.out), T(f.taus, 0), T(f.taus, 1), T(f.all?.taus, 0), T(f.all?.taus, 1), shaky(f) ? 'no' : 'yes']), ['no model', 'the voltage stays at its last value', 0, null, k(none), null, null, null, null, null]], 'τ holds: it changes by less than 1.5 times when all presses are fitted, and stays inside the limits of the search. Errors are root mean squares of the raw voltage.');
    const can = [], add = (a, b) => can.push([a, b]), best = s => Math.min(...runs.filter(f => f.split === s).map(f => f.out)), of = m => Math.min(...runs.filter(f => f.model === m).map(f => f.out)), clear = (a, b) => a < 0.8 * b;
    add('Does any model describe the recording?', pick.out < 3 * noise ? 'Yes: the prediction is about as good as the noise.' : pick.out > 0.8 * none ? 'No: predicting that nothing happens is about as good.' : `Only in part: the prediction error is ${g3(pick.out / noise)} times the noise.`);
    const fitOf = s => Math.min(...runs.filter(f => f.split === s).map(f => f.fit)); add('Is a release the reverse of a press?', clear(best(true), best(false)) ? 'No: a separate response for the release predicts better.' : `Not decided by the prediction: a separate response for the release does not predict clearly better.${clear(fitOf(true), fitOf(false)) ? ` It does fit the first presses better (error ${g3(k(fitOf(true)))} against ${g3(k(fitOf(false)))} mV).` : ''}`);
    add('Does the load move the rest value of the voltage?', clear(of('M1'), of('M0')) ? 'It looks so: M1 predicts better than M0. A longer hold would show it directly.' : 'Not decided: M1 does not predict clearly better than M0. Hold longer.');
    add('Is a second relaxation needed?', clear(of('M2'), Math.min(of('M0'), of('M1'))) ? 'Yes, for the prediction.' : 'Not shown: M2 does not predict clearly better.');
    add('Which mechanism makes each τ?', 'This fit cannot tell. Models with other mechanisms give the same curve. Change the thickness, the electrodes or the liquid, and see which τ follows.'); R.table('What this recording says', ['Question', 'Answer'], can);
    if (shaky(pick)) R.warn('The relaxation times of the chosen model change when more presses are fitted: do not report them as properties of the gel.'); if (pick.out > 3 * noise) R.warn('No model here predicts the voltage down to its noise. Something is missing in all of them, or the presses were not alike.');
    if (!q.X) R.warn('No load was recorded: every press is taken as equally strong, and how long a press and a release take is fitted.'); if (line) R.warn('The line for the drift was fitted together with the model: it may contain memory of the gel.');
    const mV = a => Array.from(a, v => v * 1e3), t = Array.from(q.t), cut = i0, part = (f, a, b, name, slot, dash) => ({ name, slot, kind: 'fit', line: true, markers: false, ...(dash ? { dash } : {}), x: t.slice(a, b), y: mV(f.V.subarray(a, b)) });
    recFigure(R, [q], 'Raw voltage, fit and prediction', [part(pick, 0, cut, `${nameOf(pick)}: fit`, 1), part(pick, cut, t.length, `${nameOf(pick)}: prediction`, 2)]);
    R.figure('Prediction of every model', { x: { label: 'Time (s)' }, y: { label: 'Voltage (mV)' }, series: [{ name: q.d.name, slot: q.d.slot, ds: q.d.id, markers: false, x: t.slice(cut), y: mV(q.V.subarray(cut)), row: q.line.slice(cut) }, ...runs.map((f, i) => part(f, cut, t.length, nameOf(f), i + 1, f.split ? null : '4 3'))] });
    R.method('M0: V = V₀ + A·z. M1: V = V₀ + A·z + K·x. M2: V = V₀ + K·(x − z₁) + P·(z₂ − z₁). x is the load, from 0 to 1; z is x passed through a relaxation, dz/dt = dx/dt − z/τ. “Apart”: own A, K and P for loading and unloading.', 'All states run on through every press and rest and start at zero with the recording: the gel is taken to be at rest at its start.', `Fitted to presses 1 to ${n}, then run on without any change. Chosen: the model with the fewest numbers whose prediction error is within 10 % of the lowest.`, q.X ? 'The recorded load drives the models.' : 'The load is rebuilt from the events.');
  },
};
export const HISTORY = [presses, raw];
