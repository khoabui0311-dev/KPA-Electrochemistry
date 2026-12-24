// CV Studio: cycles and peaks, Dunn (k1, k2, b), Trasatti, kinetics, capacitance and Ragone. All science: KPA-CV-01.
import { Dunn, Kin, prepareCurves, dunn, trasatti, kinetics, detectSign, storagePerformance } from '../../lib/kpa_cv.mjs';
import { MAX, complete, basisOf, perSample, refuse } from './workflow.mjs';

const TOOL = 'KPA-CV-01';
export const curDisp = b => (b === 'A/g' ? { f: 1, u: 'A/g', q: 1, qu: 'C/g' } : b === 'A/cm²' ? { f: 1e3, u: 'mA/cm²', q: 1e3, qu: 'mC/cm²' } : { f: 1e3, u: 'mA', q: 1e3, qu: 'mC' });
export const CYCLE = [{ k: 'cycle', label: 'Cycle', type: 'select', req: true, def: 'last', options: [['last', 'last complete cycle'], ['avg', 'average of all cycles'], ['n', 'cycle number…']], help: 'Cycles are counted from the sweeps: two full sweeps in opposite directions.' },
  { k: 'cycleN', label: 'Cycle number', type: 'num', int: true, min: 1, req: true, show: f => f.cycle === 'n' }];
const WINDOW = [{ k: 'eMin', label: 'Potential from', unit: 'V', type: 'num', ph: 'common range' }, { k: 'eMax', label: 'Potential to', unit: 'V', type: 'num', ph: 'common range' }];
const GRID = [{ k: 'trim', label: 'Leave out near each vertex', unit: 'mV', type: 'num', min: 0, def: '0' }, { k: 'step', label: 'Potential step', unit: 'mV', type: 'num', pos: true, ph: 'automatic' }, { k: 'smooth', label: 'Smoothing (points)', type: 'num', int: true, min: 1, def: '1', help: '1 = none. A moving average lowers and widens peaks.' }];
const rateMeta = { meta: ['rate'], metaReq: ['rate'] };

const settings = p => { if (p.eMin !== null && p.eMin !== undefined && p.eMax !== null && !(p.eMax > p.eMin)) refuse('"Potential from" must be below "Potential to".');
  return { smooth: p.smooth ?? 1, trim: p.trim ?? 0, eMin: p.eMin ?? null, eMax: p.eMax ?? null, step: p.step ?? null, cycle: p.cycle === 'n' ? p.cycleN : p.cycle }; };
/* the ticked CVs on one potential grid; the tool's own preparation, also for one or two curves (`any`) where it asks for three */
export function prepare(data, p, R, any = false) {
  /* files of the same name are told apart by a number: their results and line numbers are found by this label */
  const seen = new Set(), own = n => { let k = 1, s = n; while (seen.has(s)) s = `${n} (${++k})`; seen.add(s); return s; };
  const curves = data.map(d => { const c = complete(d, ['E', 'I']); if (c.E.length < 10) refuse(`${d.name}: fewer than 10 usable points.`); return { v: d.m.rate, E: c.E, I: c.I, label: own(d.name), d, c }; });
  const set = settings(p);
  let prep;
  if (curves.length >= 3 || !any) prep = prepareCurves(curves, set);
  else {
    const choice = typeof set.cycle === 'number' ? { mode: 'n', n: set.cycle } : { mode: set.cycle }, notes = [];
    const good = curves.map(c => { const cycInfo = Dunn.cycleInfo(c.E), pb = Dunn.prepare({ ...c, cycInfo }, set, choice); if (!pb.pos || !pb.neg) refuse(`${c.label}: a sweep in each direction is needed.`); return { v: c.v, label: c.label, pb, cycInfo }; });
    const grid = Dunn.buildGrid(good.map(g => g.pb), set);
    prep = grid.error ? { error: grid.error, notes } : { grid, notes, items: good.map(g => ({ ...g, pos: Float64Array.from(grid.E, e => Dunn.interpBranch(g.pb.pos, e)), neg: Float64Array.from(grid.E, e => Dunn.interpBranch(g.pb.neg, e)) })).sort((a, b) => a.v - b.v) };
  }
  R.warn(prep.notes || []);
  if (prep.error) refuse(prep.error);
  prep.items.forEach(it => { const c = curves.find(x => x.label === it.label); it.d = c.d; it.c = c.c; if (it.pb.pick.note) R.warn(`${it.label}: ${it.pb.pick.note}`); if (it.pb.pick.joined) R.warn(`${it.label}: no complete cycle was found; the sweeps are joined.`); });
  const n = new Set(prep.items.map(it => it.v)).size;
  if (n < prep.items.length) R.warn('Two or more curves have the same scan rate.');
  const lo = prep.grid.E[0], hi = prep.grid.E.at(-1);
  R.value('Potential range used', `${+lo.toFixed(4)} to ${+hi.toFixed(4)}`, 'V', { note: `step ${prep.grid.stepMV} mV, ${prep.grid.E.length} potentials` });
  return prep;
}
const loop = (E, it) => ({ x: [...E, ...Array.from(E).reverse()], y: [...it.pos, ...Array.from(it.neg).reverse()] });
/* the lines and the file's own cycle numbers of the sweeps used */
function used(it) {
  const seg = it.pb.seg.segs, idx = [...it.pb.pick.pos, ...it.pb.pick.neg], a = Math.min(...idx.map(k => seg[k].a)), b = Math.max(...idx.map(k => seg[k].b)), cyc = it.d.cols.cycle;
  return { lines: `${it.c.line[a]} to ${it.c.line[b]}`, file: cyc ? [...new Set(it.c.at.slice(a, b + 1).map(i => cyc[i]).filter(Number.isFinite))].join(', ') : '' };
}
export const cycleTable = (R, prep) => R.table('Cycles used', ['Dataset', 'Scan rate (mV/s)', 'Used', 'Complete cycles found', 'Lines in the file', 'Cycle number in the file'], prep.items.map(it => { const u = used(it); return [it.label, it.v, it.pb.pick.label, it.pb.nCycles, u.lines, u.file]; }));

/* ---------- cycles, peaks, area ---------- */
/* the figure marks at most this many cycles, spread evenly with the first and the last, and says so; the table has all */
const DRAWN = 200, POINTS = MAX, evenly = (l, n) => (l.length <= n ? l : Array.from({ length: n }, (_, i) => l[Math.round(i * (l.length - 1) / (n - 1))]));
const cycles = {
  id: 'cv-cycles', title: 'Cycles, peaks and area', tool: TOOL, kinds: ['cv'], meta: ['rate'],
  about: 'Finds the cycles and sweeps of each ticked CV, the oxidation and reduction peak of every cycle, their separation and the area inside the curve.',
  fields: [{ k: 'lo', label: 'Search peaks from', unit: 'V', type: 'num', ph: 'whole sweep' }, { k: 'hi', label: 'Search peaks to', unit: 'V', type: 'num', ph: 'whole sweep' },
    { k: 'base', label: 'Baseline', type: 'select', req: true, def: 'linear', options: [['linear', 'line through the first 10 % of the searched range'], ['none', 'zero current']], help: 'The line is extended under the peak; i_p is the height above it. It must start before the peak begins: the searched range decides where it lies.' },
    { k: 'peaks', label: 'Peak positions', type: 'select', req: true, def: 'auto', options: [['auto', 'found above the baseline, read at the top of the curve'], ['hand', 'near the potentials I give']], help: 'On a sloping background the top of the curve and the highest point above the baseline are at different potentials. The first choice gives the top of the curve where there is one nearby, the second the highest point above the baseline.' },
    { k: 'Ea', label: 'Oxidation peak near', unit: 'V', type: 'num', req: true, show: f => f.peaks === 'hand' }, { k: 'Ec', label: 'Reduction peak near', unit: 'V', type: 'num', req: true, show: f => f.peaks === 'hand' },
    { k: 'snap', label: 'Move to a maximum within', unit: 'mV', type: 'num', min: 0, def: '20', show: f => f.peaks === 'hand', help: '0 = exactly at the given potential (shoulders).' },
    { k: 'smooth', label: 'Smoothing (points)', type: 'num', int: true, min: 1, def: '1' }],
  run({ data }, p, R) {
    const D = curDisp(basisOf(data)), rows = [], series = [], marks = [], heights = [];
    if (p.lo !== null && p.hi !== null && !(p.hi > p.lo)) refuse('The peak search range is empty.');
    for (const d of data) {
      const c = complete(d, ['E', 'I']); if (c.E.length < 10) refuse(`${d.name}: fewer than 10 usable points.`);
      const info = Dunn.cycleInfo(c.E), n = info.cycles.length;
      series.push({ name: d.name, slot: d.slot, ds: d.id, x: c.E, y: c.I.map(v => v * D.f), row: c.line, markers: false });
      if (!n) R.warn(`${d.name}: no complete cycle (two full sweeps in opposite directions); the sweeps are joined.`);
      const incomplete = info.seg.segs.length - 2 * n; if (n && incomplete > 0) R.warn(`${d.name}: ${incomplete} incomplete sweep${incomplete > 1 ? 's' : ''} at the start or end not used.`);
      const drawn = [];                                  // per cycle: [peaks, baselines and heights]
      for (let k = 1; k <= Math.max(1, n); k++) {
        const pb = Dunn.prepare({ E: c.E, I: c.I, cycInfo: info }, { smooth: p.smooth ?? 1 }, n ? { mode: 'n', n: k } : { mode: 'last' });
        if (!pb.pos || !pb.neg) { R.warn(`${d.name}: only one sweep direction, no peak pair or area.`); break; }
        const l = Math.max(p.lo ?? -Infinity, pb.pos.lo, pb.neg.lo), h = Math.min(p.hi ?? Infinity, pb.pos.hi, pb.neg.hi);
        if (!(h > l)) refuse(`${d.name}: the peak search range lies outside the data.`);
        const fp = e => Dunn.interpBranch(pb.pos, e), fn = e => Dunn.interpBranch(pb.neg, e);
        const E0 = Math.max(pb.pos.lo, pb.neg.lo), E1 = Math.min(pb.pos.hi, pb.neg.hi), grid = Float64Array.from({ length: 2001 }, (_, i) => E0 + (E1 - E0) * i / 2000);
        const item = { pos: Float64Array.from(grid, fp), neg: Float64Array.from(grid, fn) }, int = Dunn.sweepIntegrals(grid, [item])[0], sg = detectSign({ items: [item] }).sign;
        const get = (f, dir, at) => (p.peaks === 'hand' ? Kin.peakAt(f, l, h, dir, sg, p.base, 0.1, at, (p.snap ?? 0) / 1000) : Kin.findPeak(f, l, h, dir, sg, p.base, 0.1));
        const a = get(fp, 1, p.Ea), r = get(fn, -1, p.Ec), ok = a.valid && r.valid, seg = info.seg.segs, idx = [...pb.pick.pos, ...pb.pick.neg], i0 = Math.min(...idx.map(q => seg[q].a)), i1 = Math.max(...idx.map(q => seg[q].b));
        // drawn as they were used: the marker on the curve, the baseline from its start to the peak, and i_p upright between them
        const at = { peaks: [], lines: [] }; for (const [q, f, from] of [[a, fp, l], [r, fn, h]]) if (q.valid) { const under = e => (q.base[0] * e + q.base[1]) * D.f, top = [q.E, f(q.E) * D.f]; at.peaks.push(top); at.lines.push(...(p.base === 'none' ? [] : [[from, under(from)]]), [q.E, under(q.E)], top, [null, null]); }
        drawn.push(at);
        rows.push([d.name, n ? k : 'joined', `${c.line[i0]} to ${c.line[i1]}`, seg[Math.min(...idx)].dir > 0 ? 'up first' : 'down first', sg > 0 ? 'oxidation positive' : 'oxidation negative', a.valid ? a.E : null, a.valid ? a.h * D.f : null, r.valid ? r.E : null, r.valid ? r.h * D.f : null,
          ok ? (a.E - r.E) * 1000 : null, ok ? (a.E + r.E) / 2 : null, ok ? a.h / r.h : null, Math.abs(int.pos - int.neg) * D.f, d.m.rate ? Math.abs(int.pos - int.neg) / (d.m.rate / 1000) * D.q : null, [!a.valid && `oxidation: ${a.why}`, !r.valid && `reduction: ${r.why}`].filter(Boolean).join('; ')]);
      }
      const few = evenly(drawn, DRAWN), all = drawn.length, each = Math.round(POINTS / all), rough = c.E.length > POINTS && each < 40, part = few.length < all ? `${few.length} of ${all} cycles` : '', xy = (key, k) => few.flatMap(q => q[key].map(v => v[k])), tail = l => (l.some(Boolean) ? ` (${l.filter(Boolean).join('; ')})` : '');
      if (rough || part) R.warn(`${d.name}, figure only: ${[part && `peaks and baselines are drawn for ${part}, spread evenly`, rough && `the curve holds only about ${each} points of each cycle, so it does not have its measured shape between them`].filter(Boolean).join('; ')}. The table has every cycle, calculated from all points.`);
      heights.push({ name: part ? `baseline and i_p (${part})` : 'baseline and height i_p', slot: d.slot, x: xy('lines', 0), y: xy('lines', 1), gaps: true, line: true, markers: false, dash: '3 2', kind: 'fit' });
      marks.push({ name: `${d.name}: peaks${tail([p.smooth > 1 && 'on the smoothed curve', part])}`, slot: d.slot, x: xy('peaks', 0), y: xy('peaks', 1), line: false, markers: true, kind: 'fit' });
      if (!d.m.rate) R.warn(`${d.name}: no scan rate given, so no charge.`);
    }
    R.table('Cycles and peaks', ['Dataset', 'Cycle', 'Lines', 'First sweep', 'Sign convention (detected)', 'E_pa (V)', `i_pa (${D.u})`, 'E_pc (V)', `i_pc (${D.u})`, 'ΔE_p (mV)', 'E_½ (V)', 'i_pa / i_pc', `Area inside (V·${D.u})`, `Charge both sweeps (${D.qu})`, 'Remark'], rows, 'Peak currents are heights above the baseline. A marker in the figure lies on the curve: its current is the baseline there plus i_p (minus, for the lower peak). The area is ∮ i dE.');
    R.figure('CV with peaks', { x: { label: 'E (V)' }, y: { label: `i (${D.u})` }, series: [...series, ...heights, ...marks] });
    R.method('Sweeps change direction where the potential turns by more than 2 % of its range; a cycle is two full sweeps in opposite directions.', p.peaks === 'hand' ? 'Peak: point nearest the given potential, or the highest point above the baseline within the given distance.' : 'Peak: found where the current is highest above the baseline; E_p is the top of the measured curve within 3 % of the searched range of it, refined by a parabola, or that point itself where the curve has no top. i_p is the height above the baseline at E_p.', p.base === 'none' ? 'Baseline: zero current.' : 'Baseline: straight line through the first 10 % of the searched range of each sweep, extended under the peak.', 'E_½ = (E_pa + E_pc)/2.');
  },
};

/* ---------- Dunn ---------- */
const dunnWf = {
  id: 'cv-dunn', version: 2, title: 'Dunn: k₁, k₂, b-value', tool: TOOL, kinds: ['cv'], min: 3, ...rateMeta,
  about: 'Splits the current at each potential into a part ∝ v (surface, capacitive) and a part ∝ √v (diffusion).',
  fields: [...CYCLE, ...WINDOW, ...GRID, { k: 'rates', label: 'Scan rates in the fit', type: 'select', req: true, def: 'all', options: [['all', 'all ticked'], ['auto', 'the linear range found by the tool']] },
    { k: 'r2', label: 'Smallest R² for "linear"', type: 'num', min: 0, max: 1, def: '0.98' }, { k: 'show', label: 'Show the split at', unit: 'mV/s', type: 'num', pos: true, ph: 'fastest' }, { k: 'at', label: 'Show the fit at E =', unit: 'V', type: 'num', ph: 'middle' }],
  run({ data }, p, R) {
    const D = curDisp(basisOf(data)), prep = prepare(data, p, R), { items, grid } = prep, E = Array.from(grid.E), lim = p.r2 ?? 0.98, r = dunn(prep, { r2thr: lim, ...(p.rates === 'all' ? { selection: items.map((_, i) => i) } : {}) });
    if (r.error) refuse(r.error);
    R.warn(r.warnings.map(w => `${w[0].toUpperCase()}${w.slice(1)}.`));
    const v = i => `${items[i].v}`;
    /* the tool applies the limit of R² only to rates it chose itself; here it holds for every choice */
    const linear = r.score >= lim, confirmed = r.confirmed && linear;
    if (!linear) R.warn(`The currents do not follow k₁·v + k₂·v^½ at these scan rates: the median R² is ${fix(r.score)}, below ${lim}. A peak that moves with the scan rate, ohmic drop or slow kinetics give wrong shares.`);
    R.value('Scan rates in the fit', r.sel.map(v).join(', '), 'mV/s', { note: p.rates === 'all' ? 'all ticked' : 'chosen by the tool' }).value('Linear range found by the tool', r.auto.selection?.map(v).join(', ') || 'none', 'mV/s', { note: `status: ${r.auto.status}` })
      .value('Median R² of the fit', median(r.score), '', { note: 'over potentials, both sweeps' }).value('Confirmed', confirmed ? 'yes' : 'no', '', { note: `at least 5 different scan rates, shares between 0 and 100 % and a median R² of at least ${lim}` });
    if (!confirmed) R.warn('Exploratory only: this split is not confirmed (see above).');
    R.table('Contributions', ['Scan rate (mV/s)', `Measured area (V·${D.u})`, `Surface part (V·${D.u})`, `Diffusion part (V·${D.u})`, 'Surface (% of the measured area)', 'Diffusion (100 − surface, %)', 'Diffusion from k₂ (%)', 'In the fit', 'Remark'], r.contrib.map((c, i) => [c.v, c.aExp * D.f, c.aSurf * D.f, c.aDiff * D.f, c.surf, c.diff, c.diffFit, r.sel.includes(i) ? 'yes' : 'no', c.outside ? 'not a fraction' : '']));
    cycleTable(R, prep);
    const cols = b => [r.fit[b].k1, r.fit[b].k2, r.fit[b].r2, r.fit[b].b];
    R.table('Fit at every potential', ['E (V)', ...['up', 'down'].flatMap(s => [`k₁ ${s} (${D.u}/(mV/s))`, `k₂ ${s} (${D.u}/(mV/s)^½)`, `R² ${s}`, `b ${s}`])], E.map((e, j) => [e, ...['pos', 'neg'].flatMap(b => cols(b).map((a, k) => a[j] * (k < 2 ? D.f : 1)))]));
    let s = items.length - 1; if (p.show !== null) { s = items.findIndex(it => it.v === p.show); if (s < 0) refuse(`No ticked CV has the scan rate ${p.show} mV/s.`); }
    const it = items[s], m = loop(E, it), surf = { x: m.x, y: [...r.fit.pos.k1, ...Array.from(r.fit.neg.k1).reverse()].map(k => k * it.v * D.f) };
    const both = (key, name) => [['pos', 'up'], ['neg', 'down']].map(([b, t], k) => ({ name: `${name}, sweep ${t}`, slot: k, kind: 'fit', markers: false, line: true, x: E, y: Array.from(r.fit[b][key], q => q * (key[0] === 'k' ? D.f : 1)) }));
    R.figure(`Surface part at ${it.v} mV/s`, { x: { label: 'E (V)' }, y: { label: `i (${D.u})` }, series: [{ name: `measured, ${it.v} mV/s`, slot: 0, x: m.x, y: m.y.map(q => q * D.f), markers: false }, { name: 'k₁·v (surface)', slot: 1, kind: 'fit', markers: false, line: true, ...surf }] });
    R.figure('Contributions against scan rate', { x: { label: 'Scan rate (mV/s)', scale: 'log' }, y: { label: 'Share of the area (%)' }, zero: true, series: [{ name: 'surface', slot: 0, x: r.contrib.map(c => c.v), y: r.contrib.map(c => c.surf) }, { name: 'diffusion', slot: 1, x: r.contrib.map(c => c.v), y: r.contrib.map(c => c.diff) }] });
    R.figure('k₁ and k₂', { x: { label: 'E (V)' }, y: { label: `k₁ (${D.u}/(mV/s))` }, series: both('k1', 'k₁') }, { x: { label: 'E (V)' }, y: { label: `k₂ (${D.u}/(mV/s)^½)` }, series: both('k2', 'k₂') });
    R.figure('b-value and R²', { x: { label: 'E (V)' }, y: { label: 'b' }, series: both('b', 'b') }, { x: { label: 'E (V)' }, y: { label: 'R²' }, series: both('r2', 'R²') });
    const at = p.at ?? (E[0] + E.at(-1)) / 2; if (at < E[0] || at > E.at(-1)) refuse(`E = ${at} V lies outside the common range.`);
    const j = E.reduce((b, e, k) => (Math.abs(e - at) < Math.abs(E[b] - at) ? k : b), 0), sv = items.map(q => Math.sqrt(q.v)), lineOf = b => sv.map(q => (r.fit[b].k1[j] * q + r.fit[b].k2[j]) * D.f);
    const yOf = b => items.map((q, k) => q[b][j] / sv[k] * D.f);
    R.figure(`Fit at ${+E[j].toFixed(4)} V`, { x: { label: 'v^½ ((mV/s)^½)' }, y: { label: `i / v^½ (${D.u}/(mV/s)^½)` }, series: ['pos', 'neg'].flatMap((b, k) => [{ name: k ? 'sweep down' : 'sweep up', slot: k, line: false, x: sv, y: yOf(b) }, { name: k ? 'fit, down' : 'fit, up', slot: k, kind: 'fit', markers: false, line: true, x: sv, y: lineOf(b) }]) },
      { x: { label: 'v^½ ((mV/s)^½)' }, y: { label: 'Residual' }, zero: true, series: ['pos', 'neg'].map((b, k) => ({ name: k ? 'residual, down' : 'residual, up', slot: k, line: false, x: sv, y: yOf(b).map((y, q) => y - lineOf(b)[q]) })) });
    R.method('i(E) = k₁(E)·v + k₂(E)·v^½, from the straight line i/v^½ = k₁·v^½ + k₂ at each potential.', 'b: slope of log|i| against log v (1: surface, 0.5: diffusion).', 'Assumes no ohmic drop and a peak that does not move with scan rate; peak shifts and iR make the split wrong.');
  },
};
const median = a => { const s = Array.from(typeof a === 'object' && a !== null && 'med' in a ? [a.med] : [].concat(a?.values ?? a ?? [])).filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };

/* ---------- Trasatti ---------- */
const trasattiWf = {
  id: 'cv-trasatti', title: 'Trasatti: outer and total charge', tool: TOOL, kinds: ['cv'], min: 3, ...rateMeta,
  about: 'Extrapolates the voltammetric charge to infinite scan rate (outer surface) and to zero scan rate (all sites).',
  fields: [...CYCLE, ...WINDOW, ...GRID, { k: 'mode', label: 'Charge from', type: 'select', req: true, def: 'avg', options: [['avg', 'mean of both sweeps'], ['pos', 'sweep up'], ['neg', 'sweep down']] },
    { k: 'pick', label: 'Points of the two lines', type: 'select', req: true, def: 'hand', options: [['hand', 'scan rates I give'], ['auto', 'found by the tool']] },
    { k: 'outerFrom', label: 'Outer charge: rates from', unit: 'mV/s', type: 'num', pos: true, show: f => f.pick === 'hand', ph: 'slowest', help: 'High rates; empty = all.' }, { k: 'totalTo', label: 'Total charge: rates up to', unit: 'mV/s', type: 'num', pos: true, show: f => f.pick === 'hand', ph: 'fastest', help: 'Low rates; empty = all.' },
    { k: 'thr', label: 'Smallest R² for "linear"', type: 'num', min: 0, max: 1, def: '0.99', show: f => f.pick === 'auto' }],
  run({ data }, p, R) {
    const D = curDisp(basisOf(data)), prep = prepare(data, p, R), { items } = prep, sel = f => items.map((_, i) => i).filter(i => f(items[i].v));
    const o = { mode: p.mode, ...(p.pick === 'hand' ? { outer: sel(v => p.outerFrom === null || v >= p.outerFrom), total: sel(v => p.totalTo === null || v <= p.totalTo) } : { thr: p.thr ?? 0.99 }) };
    for (const [k, t] of [['outer', 'outer'], ['total', 'total']]) if (o[k] && new Set(o[k].map(i => items[i].v)).size < 3) refuse(`The line for the ${t} charge needs at least 3 different scan rates.`);
    const r = trasatti(prep, o), k = D.q;
    if (r.error) refuse(r.error);
    R.warn(r.flags);
    for (const [f, t] of [[r.fo, 'outer'], [r.ft, 'total']]) if (f && f.r2 < 0.99) R.warn(`The points of the ${t} charge do not lie on a straight line (R² ${fix(f.r2)}): the extrapolated charge depends on the scan rates chosen.`);
    const good = q => (r.flags.length ? null : q), names = ii => `${ii.map(i => items[i].v).join(', ')} mV/s`;
    R.value('Outer charge q*_outer', r.qOuter > 0 ? r.qOuter * k : null, D.qu, { note: `R² ${fix(r.fo?.r2)}; ${names(r.idxO)}` }).value('Total charge q*_total', r.qTotal > 0 ? r.qTotal * k : null, D.qu, { note: `R² ${fix(r.ft?.r2)}; ${names(r.idxT)}` })
      .value('Inner charge q*_inner', good(r.qInner * k), D.qu).value('Outer share', good(100 * r.qOuter / r.qTotal), '%');
    R.table('Charge against scan rate', ['Dataset', 'Scan rate (mV/s)', `q* (${D.qu})`, 'v^−½ ((mV/s)^−½)', `1/q* (1/(${D.qu}))`, 'In the outer line', 'In the total line'], items.map((it, i) => [it.label, it.v, r.q[i] * k, 1 / Math.sqrt(it.v), 1 / (r.q[i] * k), r.idxO.includes(i) ? 'yes' : 'no', r.idxT.includes(i) ? 'yes' : 'no']));
    cycleTable(R, prep);
    const pan = (d, f, scale, idx, xl, yl) => { const xs = d.xs, line = [0, Math.max(...xs)]; return { x: { label: xl }, y: { label: yl }, series: [{ name: 'in the line', slot: 0, line: false, x: idx.map(i => xs[i]), y: idx.map(i => d.ys[i] * scale) }, { name: 'not used', slot: 0, open: true, line: false, x: xs.filter((_, i) => !idx.includes(i)), y: d.ys.filter((_, i) => !idx.includes(i)).map(y => y * scale) }, f && { name: 'straight line', slot: 1, kind: 'fit', markers: false, line: true, x: line, y: line.map(x => (f.m * x + f.c) * scale) }] }; };
    R.figure('Trasatti lines', pan(r.data.outer, r.fo, k, r.idxO, 'v^−½ ((mV/s)^−½)', `q* (${D.qu})`), pan(r.data.total, r.ft, 1 / k, r.idxT, 'v^½ ((mV/s)^½)', `1/q* (1/(${D.qu}))`));
    R.method('q* = |∫ i dE| / v.', 'q* = q*_outer + a·v^−½ (high rates); 1/q* = 1/q*_total + b·v^½ (low rates); q*_inner = q*_total − q*_outer.', 'Assumes semi-infinite diffusion to the inner sites and no ohmic drop.');
  },
};
const fix = v => (Number.isFinite(v) ? v.toFixed(4) : 'none');

/* ---------- kinetics ---------- */
const NAMES = { D: ['D', 'cm²/s'], Dox: ['D, oxidation', 'cm²/s'], Dred: ['D, reduction', 'cm²/s'], k0: ['k⁰', 'cm/s'], kMin: ['k⁰, lower limit', 'cm/s'], ks: ['k_s', '1/s'], ksMin: ['k_s, lower limit', '1/s'], alpha: ['α', ''], E0: ['E⁰′', 'V'], GammaQ: ['Γ from the charge', 'mol/cm²'], GammaI: ['Γ from the peak current', 'mol/cm²'], GammaTot: ['Γ of all sites', 'mol/cm²'], fwhm: ['Peak width at half height', 'V'], fwhmIdeal: ['Ideal width 3.53RT/nF', 'V'], vStar: ['Crossover scan rate', 'mV/s'], Dcross: ['D from the crossover', 'cm²/s'], Dmin: ['D, lower limit', 'cm²/s'], C: ['Site concentration', 'mol/cm³'], nNic: ['Rates used by Nicholson', ''], anA: ['(1−α)n, oxidation', ''], anC: ['αn, reduction', ''] };
const kineticsWf = {
  id: 'cv-kinetics', version: 3, title: 'Kinetics: Randles–Ševčík, Nicholson, Laviron…', tool: TOOL, kinds: ['cv'], min: 3, ...rateMeta,
  about: 'Peak positions and heights of a scan-rate series, and the diffusion coefficient or rate constant of the model you choose.',
  fields: [...CYCLE, { k: 'lo', label: 'Search peaks from', unit: 'V', type: 'num', ph: 'common range' }, { k: 'hi', label: 'Search peaks to', unit: 'V', type: 'num', ph: 'common range' }, { k: 'smooth', label: 'Smoothing (points)', type: 'num', int: true, min: 1, def: '1' },
    { k: 'base', label: 'Baseline', type: 'select', req: true, def: 'auto', options: [['auto', 'line; zero where the line moves the peak (reported)'], ['linear', 'line through the first 10 % of the searched range'], ['none', 'zero current']] },
    { k: 'system', label: 'System', type: 'select', req: true, def: '', options: [['solution', 'dissolved species'], ['insertion', 'insertion material'], ['film', 'film on the electrode']] },
    { k: 'model', label: 'Model', type: 'select', req: true, def: '', options: f => (Kin.MODEL_SETS[f.system] || []).map(m => [m, Kin.MODELS[m]]), show: f => !!f.system, help: 'You choose; the tool\'s own diagnosis is shown with the result.' },
    { k: 'n', label: 'Electrons n', type: 'num', pos: true, req: true, def: '1' }, { k: 'A', label: 'Electrode area', unit: 'cm²', type: 'num', pos: true }, { k: 'C', label: 'Concentration', unit: 'mM', type: 'num', pos: true, show: f => f.system === 'solution' },
    { k: 'T', label: 'Temperature', unit: '°C', type: 'num', min: -273, req: true, def: '25' }, { k: 'Ru', label: 'Uncompensated resistance', unit: 'Ω', type: 'num', min: 0, help: 'Moves the peak potentials by i·R. Leave empty if the data are already corrected.' },
    { k: 'alpha', label: 'α (fixed)', type: 'num', min: 0.01, max: 0.99, ph: 'from the data or 0.5' }, { k: 'D', label: 'D (known)', unit: 'cm²/s', type: 'num', pos: true, ph: 'from the peaks' }, { k: 'E0', label: 'E⁰′ (known)', unit: 'V', type: 'num', ph: 'mean of the peaks' },
    { k: 'L', label: 'Film thickness', unit: 'nm', type: 'num', pos: true, show: f => ['insertion', 'film'].includes(f.system) }, { k: 'rho', label: 'Density', unit: 'g/cm³', type: 'num', pos: true, show: f => ['insertion', 'film'].includes(f.system) }, { k: 'M', label: 'Molar mass per site formula', unit: 'g/mol', type: 'num', pos: true, show: f => ['insertion', 'film'].includes(f.system) }, { k: 'x', label: 'Sites per formula', type: 'num', pos: true, show: f => ['insertion', 'film'].includes(f.system) }],
  run({ data }, p, R) {
    const b = basisOf(data); if (b === 'A/g') refuse('Kinetics needs a current or a current density per area, not per mass.');
    if (b === 'A/cm²' && p.A !== null && p.A !== undefined && p.A !== 1) refuse('The current is already per cm²: leave the electrode area empty, or it would be divided twice.');
    if (b === 'A/cm²' && p.Ru) refuse('With a current density the ohmic drop i·R cannot be calculated from Ω. Import the current itself, or leave the resistance empty.');
    const D = curDisp(b), A = b === 'A/cm²' ? 1 : p.A, prep = prepare(data, p, R), { items } = prep;
    const r = kinetics(prep, { ...(p.base === 'auto' ? {} : { base: p.base }), lo: p.lo ?? undefined, hi: p.hi ?? undefined, n: p.n, A, C: p.C ?? null, T: p.T, Ru: p.Ru ?? 0, alpha: p.alpha ?? undefined, D: p.D ?? undefined, E0: p.E0 ?? undefined, system: p.system, model: p.model, minPts: 3, mat: { L: p.L, rho: p.rho, M: p.M, x: p.x } });
    r.peaks?.forEach((q, i) => { if (!q.ok) R.warn(`${items[i].label}: no peak pair (${[!q.pa.valid && `oxidation: ${q.pa.why}`, !q.pc.valid && `reduction: ${q.pc.why}`].filter(Boolean).join('; ')}).`); });
    if (r.error) refuse(r.error);
    /* the tool names one cause of a falling k⁰ as the most likely; the data do not tell, so the causes are listed without a rank */
    const fall = /^(.+?) falls by (\d+)% from the lowest to the highest scan rate.*Most likely cause/;
    R.warn((r.warnings || []).map(w => (Array.isArray(w) ? w[1] : w)).map(w => { const m = fall.exec(w); if (!m) return w; const at = /R_u would be about ([^;]+?) Ω/.exec(w)?.[1];
      return `${m[1]} falls by ${m[2]} % from the lowest to the highest scan rate. These data do not show the cause. Possible causes, in no order: ${p.model === 'quasi' ? 'the interpolation of this method, which gives k⁰ up to about 30 % too low as n·ΔE_p comes near 212 mV, without any resistance; ' : ''}uncompensated resistance (${p.Ru ? `R_u of ${p.Ru} Ω was entered and corrected` : `no R_u was entered${at ? `; if the whole increase of ΔE_p were ohmic it would be about ${at} Ω, an upper limit and not a measurement` : ''}`}); charge transport through a film; a capacitive baseline at fast scans; the bandwidth of the potentiostat. Measure R_u before you correct for it.`; }));
    if (!A) R.warn('No electrode area: diffusion coefficients and coverages are not given.');
    const res = r.res?.[p.model];
    /* D of the quasi-reversible model comes from the reversible equation, whose peaks are higher */
    const low = p.model === 'quasi' && !p.D && Number.isFinite(res?.D), bound = { D: `lower bound: reversible equation, ${res?.rs?.subset}`, k0: 'calculated with that D, k⁰ ∝ √D' };
    if (low) R.warn(`D is a lower bound, and k⁰ ∝ √D carries its error: the reversible equation was applied to ${res.rs.subset}, and slow kinetics lower the peaks.${res.rs.lowerBound ? ' Fewer than 3 scan rates have n·ΔE_p up to 90 mV: record slower scans, or give a known D.' : ''}`);
    R.value('Model', Kin.MODELS[p.model], '', { note: 'chosen by you' }).value('Diagnosis of the tool', Kin.MODELS[r.auto] || String(r.auto ?? 'none'), '', { note: [].concat(r.why || []).map(w => (Array.isArray(w) ? w[1] ?? w[0] : w)).join(' ') });
    if (r.auto && r.auto !== p.model) R.warn(`The tool's diagnosis is another model: ${Kin.MODELS[r.auto]}. Values of "${Kin.MODELS[p.model]}" are exploratory.`);
    if (!res) R.warn('The chosen model gives no result for these data.'); else for (const [k, [name, unit]] of Object.entries(NAMES)) if (Number.isFinite(res[k])) R.value(name, res[k], unit, { note: p.D && k === 'D' ? 'given by you' : p.alpha && k === 'alpha' ? 'fixed by you' : low ? bound[k] || '' : '' });
    if (res?.hy) R.value('Peak hysteresis ΔE at v → 0', res.hy.dE0, 'V').value('Apparent resistance from ΔE against i', res.hy.Rapp, 'Ω');
    R.value('b-value of the peak currents', r.diag.b, '', { note: '1: surface, 0.5: diffusion' }).value('Median reverse/forward peak ratio', r.diag.ratio).value('Sign convention', r.sign > 0 ? 'oxidation positive' : 'oxidation negative', '', { note: 'detected' }).value('Baseline used', r.base === 'none' ? 'zero' : 'line');
    if (r.RuMax > 1e-6) R.value('Resistance at which ΔE_p would vanish', r.RuMax, 'Ω', { note: 'R_u must be below this' });
    const pt = r.pts, per = r.perPoint, vals = per?.vals || [];
    R.table('Peaks', ['Dataset', 'Scan rate (mV/s)', 'E_pa (V)', 'E_pc (V)', `i_pa (${D.u})`, `i_pc (${D.u})`, 'ΔE_p (mV)', 'E_½ (V)', 'reverse/forward', ...(per?.label ? [`${per.label}${per.unit ? ` (${per.unit})` : ''}`] : [])], pt.map((q, i) => [items[q.id].label, q.v, q.Epa, q.Epc, q.ipa * D.f, q.ipc * D.f, q.dEp * 1000, q.Ehalf, q.ratio, ...(per?.label ? [typeof vals[i] === 'object' ? vals[i]?.v ?? vals[i]?.k0 ?? null : vals[i]] : [])]), p.Ru ? 'Peak potentials are corrected for i·R_u.' : '');
    cycleTable(R, prep);
    
    const sq = pt.map(q => Math.sqrt(q.v)), fit = ys => { const f = Dunn.linfit(sq, ys); return f ? { x: [sq[0], sq.at(-1)], y: [sq[0], sq.at(-1)].map(x => f.m * x + f.c), r2: f.r2 } : null; }, ia = pt.map(q => q.ipa * D.f), ic = pt.map(q => -q.ipc * D.f), fa = fit(ia), fc = fit(ic);
    R.figure('Randles–Ševčík plot', { x: { label: 'v^½ ((mV/s)^½)' }, y: { label: `Peak current (${D.u})` }, series: [{ name: 'oxidation', slot: 0, line: false, x: sq, y: ia }, fa && { name: `line, R² ${fix(fa.r2)}`, slot: 0, kind: 'fit', markers: false, line: true, x: fa.x, y: fa.y }, { name: 'reduction', slot: 1, line: false, x: sq, y: ic }, fc && { name: `line, R² ${fix(fc.r2)}`, slot: 1, kind: 'fit', markers: false, line: true, x: fc.x, y: fc.y }] });
    R.figure('Peak potentials against scan rate', { x: { label: 'Scan rate (mV/s)', scale: 'log' }, y: { label: 'E_p (V)' }, series: [{ name: 'oxidation', slot: 0, x: pt.map(q => q.v), y: pt.map(q => q.Epa) }, { name: 'reduction', slot: 1, x: pt.map(q => q.v), y: pt.map(q => q.Epc) }] });
    R.figure('b-value of the peaks', { x: { label: 'Scan rate (mV/s)', scale: 'log' }, y: { label: `Peak current (${D.u})`, scale: 'log', power: true }, series: [{ name: 'oxidation', slot: 0, x: pt.map(q => q.v), y: ia }, { name: 'reduction (size)', slot: 1, x: pt.map(q => q.v), y: pt.map(q => q.ipc * D.f) }] });
    R.method(...({ rev: ['i_p = 0.4463·n·F·A·C·(nFvD/RT)^½ (Randles–Ševčík, reversible).'], quasi: ['ψ = k⁰·(πnFDv/RT)^−½ with ψ from n·ΔE_p (Nicholson; Lavagnini interpolation, valid for about 61 to 212 mV at 25 °C); D from Randles–Ševčík.'], irrev: ['Randles–Ševčík for an irreversible reaction with α·n from the peak shift; k⁰ from ΔE_p (Klingler–Kochi).'], surf: ['Laviron: k_s and α from the peak shift with scan rate; Γ = q/(nFA) and i_p = n²F²vAΓ/(4RT).'], thin: ['All sites of the film react: i_p ∝ v; kinetics after Laviron.'], semi: ['Randles–Ševčík inside the material, with its site concentration.'], finite: ['Crossover from thin-layer (i_p ∝ v) to semi-infinite diffusion (i_p ∝ v^½) at v*.'] }[p.model]), 'One redox couple without coupled chemistry is assumed.');
  },
};

/* ---------- storage ---------- */
const storage = {
  id: 'cv-storage', version: 2, title: 'Capacitance, capacity, Ragone', tool: TOOL, kinds: ['cv'], ...rateMeta,
  about: 'Capacitance and capacity from the CV area at each scan rate; for a two-electrode cell also energy and power.',
  fields: [...CYCLE, ...WINDOW, ...GRID, { k: 'setup', label: 'Cell', type: 'select', req: true, def: '', options: [['3E', 'three electrodes'], ['2E', 'two electrodes (full cell)']] },
    { k: 'per', label: 'Give results per', type: 'select', req: true, def: '', options: [['none', 'as the current in the file'], ['mass', 'mass'], ['area', 'area']] }, { k: 'mass', label: 'Active mass', unit: 'mg', type: 'num', pos: true, show: f => f.per === 'mass' }, { k: 'area', label: 'Electrode area', unit: 'cm²', type: 'num', pos: true, show: f => f.per === 'area' },
    { k: 'scope', label: 'That mass or area is of', type: 'select', req: true, def: '', options: [['both', 'both electrodes together'], ['one', 'one electrode']], show: f => f.setup === '2E' && f.per !== 'none' },
    { k: 'scope', label: 'A mass or area in the file is of', type: 'select', def: '', options: [['both', 'both electrodes together'], ['one', 'one electrode']], show: f => f.setup === '2E' && f.per === 'none', help: 'Needed when the file gives the current per mass or per area.' },
    { k: 'mode', label: 'Charge from', type: 'select', req: true, def: 'avg', options: [['avg', 'mean of both sweeps'], ['pos', 'sweep up'], ['neg', 'sweep down']] }, { k: 'energy', label: 'Energy', type: 'select', req: true, def: 'half', options: [['half', '½·C·ΔU²'], ['int', '∫U·i dt of the discharge']], show: f => f.setup === '2E' }],
  run({ data }, p, R) {
    const S = perSample(basisOf(data), p.per, p.per === 'mass' ? (p.mass === null ? null : p.mass / 1000) : p.per === 'area' ? p.area : null, p.per === 'mass' ? 'active mass' : 'electrode area');
    if (p.setup === '2E' && S.basis !== 'A' && !p.scope) refuse(`The file gives the current per ${S.basis === 'A/g' ? 'mass' : 'area'}. Choose whether that is of both electrodes together or of one: the capacitance of one electrode differs by a factor of 2.`);
    const prep = prepare(data, p, R, true), r = storagePerformance({ ...prep, items: prep.items.map(it => ({ ...it, pos: it.pos.map(v => v * S.f), neg: it.neg.map(v => v * S.f) })) }, { unit: { A: 'A', 'A/cm²': 'A cm⁻²', 'A/g': 'A g⁻¹' }[S.basis], setup: p.setup, mode: p.mode, scope: p.scope ?? 'both', energy: p.energy ?? 'half' });
    if (!r || r.error) refuse(r?.error || 'No result.');
    const U = r.U, two = r.two, col = (n, k) => `${n} (${U[k][0]})`;
    R.value('Potential window ΔU', r.dU, 'V');
    R.table('Storage', ['Dataset', 'Scan rate (mV/s)', col('Charge', 'q'), col('Capacity', 'cap'), col(two ? 'Cell capacitance' : 'Capacitance', 'C'), ...(two ? [col('Capacitance of one electrode', 'C'), 'Discharge time (s)', col('Energy', 'E'), col('Power', 'P')] : []), 'Charge ratio down/up (%)'],
      r.rows.map((q, i) => [prep.items[i].label, q.v, q.q * U.q[1], q.q * U.cap[1], q.C * U.C[1], ...(two ? [q.Cel * U.C[1], q.dt, q.E * U.E[1], q.P * U.P[1]] : []), q.ce]));
    cycleTable(R, prep);
    R.figure('Capacitance against scan rate', { x: { label: 'Scan rate (mV/s)', scale: 'log' }, y: { label: `C (${U.C[0]})` }, zero: true, series: [{ name: two ? 'cell' : 'electrode', slot: 0, x: r.rows.map(q => q.v), y: r.rows.map(q => q.C * U.C[1]) }] });
    if (two) R.figure('Ragone plot', { x: { label: `Energy (${U.E[0]})`, scale: 'log' }, y: { label: `Power (${U.P[0]})`, scale: 'log' }, series: [{ name: 'cell', slot: 0, x: r.rows.map(q => q.E * U.E[1]), y: r.rows.map(q => q.P * U.P[1]) }] }); else R.warn('Energy and power belong to a full cell: they are given for two electrodes only.');
    R.method('q = |∫ i dE| / v; C = q/ΔU.', two && 'One electrode of a symmetric cell: C_el = 4·C_cell per mass or area of both electrodes, 2·C_cell for a total or per one electrode.', two && (p.energy === 'int' ? 'E = ∫ U·i dt of the discharge sweep; P = E/Δt.' : 'E = ½·C·ΔU²; P = E/Δt, Δt = ΔU/v.'), 'Capacitance is meaningful only for a near-rectangular CV; a battery-type material is described by its capacity.');
  },
};
export const CV = [cycles, dunnWf, trasattiWf, kineticsWf, storage];

/* synthetic data: i = ±(0.02·v + g(E)·v^½) mA, one file per scan rate, two cycles */
export function demoCv() {
  const g = e => 0.5 * Math.exp(-(((e - 0.4) / 0.08) ** 2)), f = x => x.toFixed(6);
  return [2, 5, 10, 20, 50, 100].map(v => { const L = ['E (V),I (mA),cycle number']; for (let c = 1; c <= 2; c++) { for (let k = 0; k <= 200; k++) { const e = 0.004 * k; L.push(`${f(e)},${f(0.02 * v + g(e) * Math.sqrt(v))},${c}`); } for (let k = 1; k <= 200; k++) { const e = 0.8 - 0.004 * k; L.push(`${f(e)},${f(-0.02 * v - 0.6 * g(e) * Math.sqrt(v))},${c}`); } } return { name: `demo_CV_${v}mVs.csv`, text: `${L.join('\n')}\n`, kind: 'cv' }; });
}
