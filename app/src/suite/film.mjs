// Electronic conductivity of a film by the 4-band method: the current goes through the two outer bands, the voltage is read
// between the two inner ones, so the contacts drop out. R is the slope of V against I; σ = L/(R·w·d). Arithmetic of the app.
import { complete, basisOf, refuse } from './workflow.mjs';

const TOOL = 'KPA app, 4-band film conductivity', mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const span = a => { let lo = Infinity, hi = -Infinity; for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
const g3 = v => +v.toPrecision(3);

/* scatter (standard deviation) of the current from point to point: second differences, so that a sweep does not count as scatter,
   and their lower quarter, so that the switches between short steps do not either.
   Only for currents within 10 % and enough points: beyond that the steps are far larger than any scatter, and a few points show none */
export function scatterOf(I) {
  const [lo, hi] = span(I), d = []; if (I.length < 12 || hi - lo > 0.1 * Math.max(Math.abs(lo), Math.abs(hi))) return 0;
  for (let i = 2; i < I.length; i++) d.push(Math.abs(I[i] - 2 * I[i - 1] + I[i - 2]));
  return d.sort((a, b) => a - b)[Math.floor(d.length / 4)] / 0.3186 / Math.sqrt(6);
}
const SAME = 0.002;                                                                 // currents closer than this part of the largest one count as one
/* the stretches of constant current -> [[from, to)…]; null when the current is swept, or when too few points make a stretch.
   What counts as a step follows from the scatter of the current, not from its size */
export function stepsOf(I) {
  const [lo, hi] = span(I), range = hi - lo, top = Math.max(Math.abs(lo), Math.abs(hi)), noise = scatterOf(I);
  if (range <= Math.max(SAME * top, 8 * noise)) return [[0, I.length]];
  const cut = [0]; for (let i = 1; i < I.length; i++) if (Math.abs(I[i] - I[i - 1]) > Math.max(0.02 * range, 6 * noise)) cut.push(i); cut.push(I.length);
  const all = cut.slice(1).map((b, k) => [cut[k], b]).filter(([a, b]) => b - a >= 3);
  /* the first point after a switch can lie between the two currents */
  const flat = all.filter(([a, b]) => { const [x, y] = span(I.slice(b - a > 3 ? a + 1 : a, b)); return y - x <= Math.max(0.05 * range, 8 * noise); });
  return flat.length && flat.length === all.length && flat.reduce((s, [a, b]) => s + b - a, 0) >= 0.8 * I.length ? flat : null;
}
/* straight line y = a + b·x; se of b from the scatter, NaN for two points */
export function line(x, y) {
  const n = x.length, mx = mean(x), my = mean(y), sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0), b = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / sxx, a = my - b * mx, res = y.map((v, i) => v - a - b * x[i]);
  return { a, b, res, se: n > 2 ? Math.sqrt(res.reduce((s, v) => s + v * v, 0) / (n - 2) / sxx) : NaN };
}
/* does the current move by more than its scatter, without steps that can be told apart? Then V/I would hide an offset */
function moves(I, top) {
  const [lo, hi] = span(I), m = mean(I), v = I.reduce((s, x) => s + (x - m) ** 2, 0) / I.length; let d = 0; for (let i = 1; i < I.length; i++) d += (I[i] - I[i - 1]) ** 2;
  return I.length > 5 && hi - lo > 0.005 * top && d / (I.length - 1) < v;           // 2·v for scatter alone
}
/* V (V), I (A); keep: the last part of each step that is used, 0 to 1 -> {steps, pts: [{V, I, a, b}], R, se, V0, …} */
export function bandResistance(V, I, keep = 0.5) {
  const [lo, hi] = span(I), top = Math.max(Math.abs(lo), Math.abs(hi)); if (!(top > 0)) return { error: 'the current is zero' };
  /* a current within 2 % and without clear steps is meant to be one current; only clear steps make a slope of such small differences */
  const found = stepsOf(I), steps = !found && hi - lo < 0.02 * top ? [[0, I.length]] : found, noise = scatterOf(I), pts = steps ? steps.map(([a, b]) => { const s = b - Math.max(1, Math.round(keep * (b - a))); return { a: s, b, V: mean(V.slice(s, b)), I: mean(I.slice(s, b)) }; }) : V.map((v, i) => ({ a: i, b: i + 1, V: v, I: I[i] }));
  const same = Math.max(SAME * top, 4 * noise / Math.sqrt(Math.min(...pts.map(p => p.b - p.a)))), levels = []; for (const p of pts) { const l = levels.find(q => Math.abs(q[0].I - p.I) <= same); if (l) l.push(p); else levels.push([p]); }
  if (levels.length < 2) { const i = mean(pts.map(p => p.I)); return { steps, pts, levels, one: true, unresolved: pts.some(p => moves(I.slice(p.a, p.b), top)), R: mean(pts.map(p => p.V)) / i, se: NaN, V0: NaN, res: [] }; }
  const f = line(pts.map(p => p.I), pts.map(p => p.V));
  /* the same current at different times: the largest difference of the voltage, as a part of the voltage */
  const again = steps ? Math.max(0, ...levels.filter(l => l.length > 1).map(l => { const r = l.map(p => p.V / p.I), [a, b] = span(r); return l.some(p => Math.abs(p.I) < 0.05 * top) ? 0 : Math.abs((b - a) / mean(r)); })) : 0;
  const [v0, v1] = span(pts.map(p => p.V));
  /* scatter of the current itself lowers a slope by its part of the variance: above 1 % the slope is not given */
  const im = mean(I); if (!steps && noise ** 2 > 0.01 * mean(I.map(v => (v - im) ** 2))) return { steps, pts, levels, one: true, unresolved: true, R: NaN, se: NaN, V0: NaN, res: [] };
  const [i0, i1] = span(pts.map(p => p.I));
  return { steps, pts, levels, close: (i1 - i0) / top, R: f.b, se: f.se, V0: f.a, res: f.res, again, bend: Math.max(...f.res.map(Math.abs)) / (v1 - v0 || 1), offset: Math.abs(f.a) / Math.max(Math.abs(v0), Math.abs(v1)) };
}
/* R in Ω, L and w in mm, d in nm -> sheet resistance (Ω/□), resistivity (Ω·cm), conductivity (S/cm); null where a size is missing */
export function filmOf(R, { L, w, d }) {
  const Rs = L > 0 && w > 0 ? R * w / L : null, rho = Rs !== null && d > 0 ? Rs * d * 1e-7 : null;
  return { Rs, rho, sigma: rho ? 1 / rho : null };
}
/* does a recording look like a resistor at several currents? Used to offer this technique for a constant-current file */
export function ohmic(V, I) {
  const r = bandResistance(V, I); return !r.error && !!r.steps && !r.one && r.levels.length >= 3 && r.close > 0.04 && r.bend < 0.03 && r.offset < 0.1;
}

const PCT = (k, label) => ({ k, label, unit: '%', type: 'num', min: 0, max: 100, help: '' });
const film = {
  id: 'film-4band', version: 2, title: 'Conductivity by 4 bands', tool: TOOL, kinds: ['film'], meta: ['filmL', 'filmW', 'filmD'], metaHint: 'Type L, w and d of each film above to get σ. Without them you get the resistance only.',
  about: 'Four parallel metal bands across the film: current through the outer two, voltage between the inner two. Gives the resistance between the inner bands, the sheet resistance and the electronic conductivity σ of each ticked film. L is the bare film between the two inner bands.',
  fields: [{ k: 'keep', label: 'Use the last part of each current step', unit: '%', type: 'num', min: 1, max: 100, req: true, def: '50', help: 'The start of a step, while current and voltage settle, is left out. A swept current uses every point.' },
    { type: 'head', label: 'Uncertainty of the sizes (standard deviation)' }, PCT('uL', 'Distance of the inner bands'), PCT('uW', 'Film width'), PCT('uD', 'Film thickness')],
  run({ data }, p, R) {
    if (basisOf(data) !== 'A') refuse('The 4-band method needs the current itself, not a current per area or mass.');
    const rows = [], steps = [], lines = [], drift = [], u = [p.uL, p.uW, p.uD].map(v => (v ?? 0) / 100), sized = [p.uL, p.uW, p.uD].some(v => v !== null);
    for (const d of data) {
      const t = d.cols.t, c = complete(d, t ? ['t', 'V', 'I'] : ['V', 'I']); if (c.V.length < 2) refuse(`${d.name}: fewer than 2 usable points.`);
      const r = bandResistance(c.V, c.I, p.keep / 100); if (r.error) refuse(`${d.name}: ${r.error}.`);
      const say = x => R.warn(`${d.name}: ${x}`), size = { L: d.m.filmL, w: d.m.filmW, d: d.m.filmD };
      if (r.unresolved) {
        say('no resistance and no conductivity: the current changes by more than its scatter, but its steps cannot be told apart. V/I would take an offset of the voltage for resistance. Measure at currents that differ clearly, best in both directions.');
        R.value('Resistance between the inner bands', null, 'Ω', { of: data.length > 1 ? d.name : '', note: 'the currents cannot be told apart' }); rows.push([d.name, ...Array(8).fill(null), size.L ?? null, size.w ?? null, size.d ?? null]); continue;
      }
      if (r.R < 0) say('the voltage has the opposite sign of the current, so one pair of leads is reversed. The size of R is used.');
      const Rb = Math.abs(r.R), f = filmOf(Rb, size), fit = Number.isFinite(r.se) ? r.se / Rb : null, rel = (...q) => (fit === null ? null : Math.hypot(fit, ...q));
      if (!(Rb > 0)) refuse(`${d.name}: no voltage was measured between the inner bands.`);
      const miss = [!size.L && 'the distance of the inner bands', !size.w && 'the film width', !size.d && 'the film thickness'].filter(Boolean);
      if (miss.length) say(`no conductivity${f.Rs === null ? ' and no sheet resistance' : ''}: enter ${miss.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
      if (r.one) say('only one current was used. An offset of the voltage cannot be told from the film, and there is no uncertainty. Measure at several currents, best in both directions.');
      else {
        if (r.bend > 0.02) say(`the voltage does not follow a straight line: it is off by up to ${g3(100 * r.bend)} % of its range. The film heats up, changes with time, or a contact is not ohmic.`);
        if (r.again > 0.01) say(`the same current gave a voltage up to ${g3(100 * r.again)} % different at another time: the film changed during the measurement (heat, drying) or a contact did.`);
        if (r.offset > 0.05) say(`the line does not go through zero: ${g3(r.V0 * 1e3)} mV at zero current. The slope leaves this offset out; V/I of a single current would not.`);
        if (r.close < 0.05) say(`the currents differ by only ${g3(100 * r.close)} % of the largest one. The slope rests on these small differences; an error of the current or the voltage counts much more here. Use currents that differ more, best in both directions.`);
        if (r.pts.length === 2) say('two currents only: a line always fits, so there is no uncertainty and no check that the film is ohmic.');
      }
      if (size.d && size.L && size.d * 1e-6 > size.L / 5) say('the film is not thin compared with the distance of the bands: the current is not even over the thickness, and σ is wrong. Check the unit (nm).');
      if (f.sigma > 6.3e5) say('σ is higher than that of silver. Check the units of the current, the voltage and the sizes.');
      const e = v => (v === null ? null : v), uS = rel(u[0], u[1]), uC = rel(...u), of = data.length > 1 ? d.name : '', q = (n, v, unit, r0, note = '') => R.value(n, v, unit, { se: v === null || r0 === null ? null : v * r0, of, note });
      q('Resistance between the inner bands', Rb, 'Ω', fit, r.one ? 'V/I at one current' : `slope of ${r.pts.length} ${r.steps ? 'current steps' : 'points'}`); q('Sheet resistance', f.Rs, 'Ω/□', uS); q('Electronic conductivity σ', f.sigma, 'S/cm', uC, f.sigma === null ? 'sizes missing' : `σ = L/(R·w·d); L ${size.L} mm, w ${size.w} mm, d ${size.d} nm`);
      rows.push([d.name, Rb, fit === null ? null : fit * Rb, f.Rs, f.rho, f.sigma, f.sigma === null || uC === null ? null : uC * f.sigma, f.sigma === null ? null : f.sigma * 100, r.one ? null : r.V0 * 1e3, e(size.L), e(size.w), e(size.d)]);
      if (r.steps) r.pts.forEach((s, k) => steps.push([d.name, k + 1, `${c.line[s.a]} to ${c.line[s.b - 1]}`, s.I * 1e3, s.V * 1e3, s.V / s.I, r.one ? null : r.res[k] * 1e3, Math.abs(s.V * s.I) * 1e3]));
      const x = r.pts.map(s => s.I * 1e3), [a, b] = span([0, ...x]);
      lines.push({ name: d.name, slot: d.slot, x, y: r.pts.map(s => s.V * 1e3), line: false, markers: true }, { name: `${d.name}: line`, slot: d.slot, kind: 'fit', markers: false, line: true, x: [a, b], y: r.one ? [a * r.R, b * r.R] : [r.V0 * 1e3 + a * r.R, r.V0 * 1e3 + b * r.R] });
      if (t) { const top = Math.max(...span(c.I).map(Math.abs)), at = c.I.map((_, i) => i).filter(i => Math.abs(c.I[i]) > 0.05 * top); drift.push({ name: d.name, slot: d.slot, ds: d.id, x: at.map(i => c.t[i]), y: at.map(i => c.V[i] / c.I[i]), row: at.map(i => c.line[i]), markers: false, line: true }); }
    }
    R.table('Films', ['Dataset', 'R (Ω)', '± R (Ω)', 'Sheet resistance (Ω/□)', 'Resistivity (Ω·cm)', 'σ (S/cm)', '± σ (S/cm)', 'σ (S/m)', 'Voltage at zero current (mV)', 'Between the inner bands (mm)', 'Film width (mm)', 'Film thickness (nm)'], rows, '± is one standard error.');
    if (steps.length) R.table('Current steps', ['Dataset', 'Step', 'Lines used', 'Current (mA)', 'Voltage (mV)', 'V/I (Ω)', 'Off the line (mV)', 'Power between the inner bands (mW)'], steps);
    R.figure('Voltage against current', { x: { label: 'Current (mA)' }, y: { label: 'Voltage between the inner bands (mV)' }, series: lines });
    if (drift.length) R.figure('V/I during the measurement', { x: { label: 'Time (s)' }, y: { label: 'V/I (Ω)' }, series: drift });
    R.warn(sized ? 'A size without a stated uncertainty counts as exact in ± σ.' : '± σ holds the scatter of the line only. The thickness is often the largest error: enter the uncertainty of the sizes to include it.');
    R.method('R is the slope of the voltage between the inner bands against the current, one point per current step. An offset of the voltage does not enter.', 'Sheet resistance R_s = R·w/L; resistivity ρ = R_s·d; conductivity σ = 1/ρ = L/(R·w·d).', 'L is the bare film between the two inner bands, edge to edge: metal much more conductive than the film shorts the film under it.', 'Holds for bands across the whole width of a film of even thickness, much thinner than L, on an insulating substrate, with no current through the voltmeter. Not for four point pins, which need another geometry factor.');
  },
};
export const FILM = [film];

/* two calculated films, 5 mm between the inner bands, 10 mm wide, with 50 µV of offset */
export function demoFilm() {
  const make = (name, sigma, d, mA) => { const R = 5 / (10 * d * 1e-7 * sigma), t = [], V = [], I = []; [1, 2, 1, 3, 2, 4, 3].forEach((k, s) => { for (let i = 0; i < 50; i++) { t.push(10 * s + i / 5); I.push(k * mA); V.push(+(k * mA * R * (1 + 0.002 * Math.exp(-i / 5)) + 0.05).toPrecision(8)); } });
    return { name, text: `time (s),V (mV),I (mA)\n${t.map((x, i) => [x, V[i], I[i]].join(',')).join('\n')}\n`, kind: 'film', meta: { filmL: '5', filmW: '10', filmD: String(d) } }; };
  return [make('demo_film_untreated.csv', 1, 100, 0.001), make('demo_film_DMSO.csv', 800, 80, 0.1)];
}
