// Circuit fits of one spectrum. The circuit language, the starting values, the least squares (modulus weighting) and the
// standard errors come from EIS-01 (parseCircuit, circuitGuess, fitEIS); this module prepares the points, binds the settings
// to the right parameters, and separates three questions the answer raises: did the search end well, does the curve match
// the points, and do the points determine the parameters.
import { parseCircuit, circuitText, circuitParams, circuitGuess, fitEIS, model, EL } from '../lib/kpa_eis.mjs';
import { typed, geometryResult, GEOMETRY } from './analysis.mjs';
import { APP_VERSION, LIBRARY_COMMIT, MEMBRANE_COMMIT } from './version.mjs';
import { IMPORTER_VERSION } from './importer.mjs';
import { isEdited } from './integrity.mjs';
import { arcsOf, arcResults, identityOf, placeName } from './arcs.mjs';

export const PRESETS = [
  ['R1-CPE1', 'Blocking cell: R in series with a CPE'], ['R1-C1', 'Blocking cell: R in series with a capacitor'], ['L1-R1-CPE1', 'Blocking cell with cable inductance'],
  ['R1-p(R2,C1)', 'One arc, capacitor'], ['R1-p(R2,CPE1)', 'One arc, CPE'], ['R1-p(R2,CPE1)-CPE2', 'One arc and the electrode line'], ['L1-R1-p(R2,CPE1)-CPE2', 'One arc, electrode line, cable inductance'],
  ['R1-p(R2,CPE1)-W1', 'One arc and Warburg diffusion'], ['R1-p(R2-W1,CPE1)', 'Randles circuit'], ['R1-p(R2,CPE1)-p(R3,CPE2)', 'Two arcs'], ['R1-p(R2,CPE1)-p(R3,CPE2)-CPE3', 'Two arcs and the electrode line'],
  ['R1-p(R2,CPE1)-Wo1', 'One arc and finite-space Warburg (open)'], ['R1-p(R2,CPE1)-Ws1', 'One arc and finite-length Warburg (short)'],
];
export const ELEMENTS = Object.fromEntries(Object.entries(EL).map(([k, e]) => [k, e.name]));

/* settings of a spectrum: values as typed; pars {key: {init, fix}}; use = elements whose resistance is the membrane;
   place {R2: '1'}: where the user says the arc of a ticked resistor lies, counted from the highest frequency */
export const newFit = () => ({ circuit: '', pars: {}, use: [], place: {}, fmin: '', fmax: '', exclude: [] });

/* -> {error} or {tree, text (elements numbered by position), params, resistors} */
export function readCircuit(text) {
  const r = parseCircuit(text);
  if (r.error) return { error: `The circuit cannot be read: ${r.error}.` };
  const params = circuitParams(r.tree);
  if (params.length > 20) return { error: 'The circuit has more than 20 parameters.' };
  return { tree: r.tree, text: circuitText(r.tree), params, resistors: [...new Set(params.filter(p => p.el === 'R' || ((p.el === 'Wo' || p.el === 'Ws') && p.j === 0)).map(p => p.name))] };
}
/* Set a new circuit. Elements are numbered by position, so R2 of one circuit is not R2 of the next: when the circuit
   changes, starting values, fixed values and the resistor choice are cleared. -> text for the user or '' */
export function setCircuit(fit, text) {
  const raw = String(text || '').trim(), c = raw ? readCircuit(raw) : { error: '' };
  const next = c.error === undefined ? c.text : raw, notes = [], names = (t, re) => (t.match(re) || []).join().toUpperCase();
  // said also when the numbered text is the circuit already in use: the names in the typed text do not mean what they say
  if (c.error === undefined && names(raw.replace(/\s+/g, '').replace(/\+/g, '-'), /(CPE|Wo|Ws|Q|R|C|L|W)\d+/gi) !== names(next, /(CPE|Wo|Ws|R|C|L|W)\d+/g)) notes.push(`Elements are numbered by their position: ${next}.`);
  if (next === fit.circuit) { if (notes.length && fit.use.length) notes.push(`Your choices stay with ${fit.use.join(' and ')} of this circuit: check that this is the element you mean.`); return notes.join(' '); }
  const had = Object.keys(fit.pars).length || fit.use.length;
  Object.assign(fit, { circuit: next, pars: {}, use: [], place: {} });
  if (c.error !== undefined) return c.error;
  if (had) notes.push('The circuit changed, so starting values, fixed values and the choice of resistors were cleared.');
  return notes.join(' ');
}

/* the rows a fit uses, and why others are left out */
export function fitRows(x) {
  const f = x.fit, lo = typed(f.fmin, 'Lowest frequency'), hi = typed(f.fmax, 'Highest frequency'), errors = [lo.error, hi.error].filter(Boolean);
  if (lo.v && hi.v && lo.v >= hi.v) errors.push('The lowest frequency must be below the highest.');
  const ok = x.rows.filter(r => r.status === 'ok'), withF = ok.filter(r => r.f > 0), off = new Set(f.exclude);
  if (ok.length && !withF.length) errors.push('This spectrum has no frequencies, so a circuit cannot be fitted.');
  const rows = errors.length ? [] : withF.filter(r => !off.has(r.rowId) && (!lo.v || r.f >= lo.v) && (!hi.v || r.f <= hi.v));
  return { errors, rows, out: new Set(x.rows.filter(r => r.status === 'ok' && !rows.includes(r)).map(r => r.rowId)) };
}
const dataOf = (project, x) => { const imp = project.imports.find(i => i.id === x.importId), file = project.files.find(f => f.id === imp.fileId); return { sha256: file.sha256, settings: { ...imp.settings, acknowledged: undefined }, cycle: x.cycle, sweep: x.sweep, importer: IMPORTER_VERSION }; };
const t = v => String(v ?? '').trim();
export function fitInputs(project, x) {
  const f = x.fit, ids = new Set(x.rows.map(r => r.rowId));
  const pars = Object.fromEntries(Object.keys(f.pars).sort().filter(k => t(f.pars[k].init) || f.pars[k].fix).map(k => [k, { init: t(f.pars[k].init), fix: !!f.pars[k].fix }]));
  // recorded only where the names of the arcs can be exchanged; other fits keep the inputs they always had
  const c = f.circuit ? readCircuit(f.circuit) : { error: 1 }, need = c.error === undefined ? arcsOf(c, f).open(f.use) : [];
  return { data: dataOf(project, x), circuit: f.circuit, pars, use: [...f.use].sort(), ...(need.length ? { place: Object.fromEntries(need.map(k => [k, t(f.place?.[k])])) } : {}), fmin: t(f.fmin), fmax: t(f.fmax), exclude: f.exclude.filter(id => ids.has(id)).sort(), library: LIBRARY_COMMIT };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const isFitStale = (project, x) => !!x.fitResult && (!same(x.fitResult.inputs, fitInputs(project, x)) || isEdited(project, `${x.id}.fitResult`, x.fitResult));

const spectrumOf = rows => ({ f: rows.map(r => r.f), x: rows.map(r => r.re), y: rows.map(r => -r.im) });
/* the tool's own starting values for the present points (shown as placeholders) */
export function guess(x) {
  const c = readCircuit(x.fit.circuit), { rows } = fitRows(x);
  if (c.error || rows.length < 4) return {};
  const order = [...rows].sort((a, b) => b.f - a.f);
  try { return circuitGuess(spectrumOf(order), c.tree, c.params); } catch { return {}; }
}

/* -> {errors} or {job (plain data for the worker), inputs, rows, starts} */
export function prepare(project, x) {
  const f = x.fit, errors = [], c = f.circuit ? readCircuit(f.circuit) : { error: 'Choose or type a circuit.' };
  if (c.error) return { errors: [c.error] };
  const { errors: bad, rows } = fitRows(x), fixed = {}, init = {};
  errors.push(...bad);
  for (const p of c.params) {
    const s = f.pars[p.key], v = typed(s?.init, p.key);
    if (v.error) { errors.push(v.error); continue; }
    if (v.v !== null && p.n && v.v > 1) { errors.push(`${p.key} must be at most 1.`); continue; }
    if (v.v !== null && p.n && v.v < 0.3 && !s.fix) { errors.push(`${p.key}: the fit keeps CPE exponents between 0.3 and 1.`); continue; }
    if (s?.fix && v.v === null) errors.push(`${p.key} is fixed: type its value.`);
    else if (s?.fix) fixed[p.key] = v.v;
    else if (v.v !== null) init[p.key] = v.v;
  }
  if (errors.length) return { errors };
  const free = c.params.length - Object.keys(fixed).length;
  if (rows.length < Math.max(free + 2, 3)) return { errors: [`${rows.length} usable points are too few for ${free} free parameters; at least ${Math.max(free + 2, 3)} are needed.`] };
  // typed starting values are completed by the tool's own, because the tool takes them only as a full set
  const starts = Object.keys(init).length ? { ...guess(x), ...init } : null;
  for (const k of Object.keys(fixed)) if (starts) delete starts[k];
  return { job: { spectrum: spectrumOf(rows), circuit: c.text, opt: { fixed, use: [...f.use], ...(starts ? { init: starts } : {}) } }, inputs: fitInputs(project, x), rows, starts };
}
/* the calculation itself; runs in a worker (plain data in, plain data out) */
export function solve({ spectrum, circuit, opt }) {
  const r = fitEIS(spectrum, circuit, opt);
  if (r.error) return { error: r.error };
  const num = v => (Number.isFinite(v) ? v : null);
  return { P: r.P, se: Object.fromEntries(Object.entries(r.se).map(([k, v]) => [k, num(v)])), chi: r.chi, noise: num(r.noise), R: r.R, Rse: num(r.Rse), RseFrom: r.RseFrom, rank: r.rank ?? null, free: r.free, restarts: r.restarts, warnings: r.warnings };
}
/* the stored result of a fit */
export function finish({ job, inputs, rows, starts }, r, now = new Date()) {
  const c = readCircuit(job.circuit), fixed = job.opt.fixed, evaluated = !r.free.length;
  const params = c.params.map(p => ({ key: p.key, unit: p.unit, value: r.P[p.key], se: p.key in fixed ? null : r.se[p.key] ?? null, fixed: p.key in fixed, start: starts?.[p.key] ?? null }));
  const limit = 3 * Math.max(r.noise ?? 0, 0.002), search = [], quality = [], ident = [];
  for (const w of r.warnings) {
    if (/^residual/.test(w)) quality.push(w);
    else if (/lower bound|collapsed/.test(w)) search.push(w);
    else if (/every parameter fixed/.test(w)) search.push(w);
  }
  for (const p of params) {
    if (p.fixed) continue;
    const isN = c.params.find(q => q.key === p.key).n;
    if (isN && p.value > 0.9999) ident.push(`${p.key} is at its upper limit 1: the element behaves as a capacitor.`);
    else if (p.se === null) ident.push(`${p.key} is not determined by these points.`);
    else if (p.se > 0.5 * p.value) ident.push(`${p.key} is only known within ± ${(100 * p.se / p.value).toFixed(0)} %.`);
  }
  const undetermined = params.some(p => !p.fixed && (p.se === null || p.se > 0.5 * p.value) && !(c.params.find(q => q.key === p.key).n && p.value > 0.9999));
  const use = [...job.opt.use], f = rows.map(q => q.f), sumKnown = r.Rse !== null;
  if (use.length && !sumKnown) ident.push(`The resistance ${use.join(' + ')} is not determined by these points.`);
  const badSearch = search.some(w => /bound|collapsed/.test(w)), window = { fLow: Math.min(...f), fHigh: Math.max(...f), points: rows.length };
  const arcs = arcResults(c, inputs, params, window), identity = identityOf(c, inputs, arcs);
  // the limit is three times the scatter, and widely spaced points make a curve look like scatter: say when that lets a misfit pass
  const passed = !quality.length && r.noise !== null && r.chi > r.noise && r.chi > 0.002 ? [`The rms residual (${(100 * r.chi).toPrecision(2)} % of |Z|) is larger than the scatter of the points (${(100 * r.noise).toPrecision(2)} %, estimated from neighbouring points, which includes the bend of the curve when points are widely spaced: here ${+perDecade(f).toPrecision(2)} per decade). It passes only because the limit is three times that scatter. Look at the residuals: a run of the same sign means that the circuit misses something.`] : [];
  return { inputs: JSON.parse(JSON.stringify(inputs)), computedAt: now.toISOString(), app: APP_VERSION, tool: `EIS-01 (KPA Library ${LIBRARY_COMMIT.slice(0, 7)})`, weighting: 'modulus (residuals relative to |Z|)',
    circuit: c.text, params, chi: r.chi, noise: r.noise, limit, restarts: r.restarts, rows: rows.map(q => q.rowId), window, arcs, identity,
    search: { ok: !badSearch, evaluated, notes: search }, quality: { ok: !quality.length, notes: quality, passed }, ident: { ok: !undetermined && (!use.length || sumKnown), notes: ident },
    use, R: use.length ? r.R : null, Rse: use.length && !evaluated && !use.every(n => (n.startsWith('R') ? n : `${n}.R`) in fixed) ? r.Rse : null, flagged: badSearch || quality.length > 0 || undetermined || (use.length > 0 && !sumKnown) || !identity.ok || identity.check };
}
const perDecade = f => (f.length - 1) / Math.max(Math.log10(Math.max(...f) / Math.min(...f)), 1e-9);
/* fit without a worker (tests) */
export function fitNow(project, x, now) {
  const p = prepare(project, x);
  if (p.errors) return p;
  const r = solve(p.job);
  return r.error ? { errors: [r.error] } : { result: finish(p, r, now) };
}

/* the only parameters whose stored value may be infinite: a free capacitance (C, or Q of a CPE) without a standard error. It
   is a short circuit then, which the points can leave open. An infinite or missing R, L, W, τ or n is never accepted from a file */
export const runsAway = (c, q) => { const p = c.params.find(o => o.key === q.key); return q.value === Infinity && q.se === null && q.fixed === false && (p.el === 'C' || (p.el === 'CPE' && !p.n)); };
/* the values for the model, which takes finite numbers only: a parameter that ran away to infinity (an electrode CPE that the
   points do not show; the fit says "not determined") is used as 1e300, which gives the same impedance to the last digit */
const valuesOf = result => Object.fromEntries(result.params.map(p => [p.key, p.value === Infinity ? 1e300 : p.value]));
/* the fitted curve between the ends of the window: [{f, re, im}] */
export function curve(result, perDecade = 20) {
  const { fLow, fHigh } = result.window, P = valuesOf(result);
  const n = Math.max(1, Math.ceil(Math.log10(fHigh / fLow) * perDecade)), f = Array.from({ length: n + 1 }, (_, k) => fHigh * (fLow / fHigh) ** (k / n));
  const m = model(result.circuit, P, f);
  return f.map((v, i) => ({ f: v, re: m.re[i], im: m.im[i] }));
}
/* (fit − measured) / |Z measured| in %, for the rows the fit used, as in the least squares */
export function residuals(result, x) {
  const by = new Map(x.rows.map(r => [r.rowId, r])), rows = result.rows.map(id => by.get(id)).filter(r => r?.status === 'ok');
  if (!rows.length) return [];
  const m = model(result.circuit, valuesOf(result), rows.map(r => r.f));
  return rows.map((r, i) => { const z = Math.hypot(r.re, r.im) || 1; return { rowId: r.rowId, f: r.f, re: 100 * (m.re[i] - r.re) / z, im: 100 * (m.im[i] - r.im) / z }; });
}

/* ---------- conductivity from the fitted resistance ---------- */
export function sigmaInputs(project, x) {
  const g = x.analysis.geometry, geo = GEOMETRY[g.kind];
  return { data: dataOf(project, x), method: 'circuit', fit: fitInputs(project, x), fitAt: x.fitResult?.computedAt ?? null,
    geometry: { kind: g.kind, ...(geo ? Object.fromEntries([...Object.keys(geo.fields), ...Object.keys(geo.u)].map(k => [k, t(g[k])])) : {}) }, library: MEMBRANE_COMMIT };
}
export const isSigmaStale = (project, x) => !!x.fitSigma && (!same(x.fitSigma.inputs, JSON.parse(JSON.stringify(sigmaInputs(project, x)))) || isEdited(project, `${x.id}.fitSigma`, x.fitSigma));
const arcNote = r => (r.arcs || []).filter(a => r.use.includes(a.R)).map(a => `; ${a.R}: arc with its top at ${+a.f.toPrecision(3)} Hz${a.stated ? `, stated as ${placeName(a.stated, a.of)}` : ''}`).join('');
/* -> {result} in the form of analysis.calculate, or {errors} */
export function fitConductivity(project, x, now = new Date()) {
  const r = x.fitResult;
  if (!r) return { errors: ['Fit the circuit first.'] };
  if (isFitStale(project, x)) return { errors: [isEdited(project, `${x.id}.fitResult`, x.fitResult) ? 'The saved fit is not verified: fit again first.' : 'The fit is out of date: fit again first.'] };
  if (!r.use.length) return { errors: ['Tick which resistor (or resistors) of the circuit represent the membrane, then fit again.'] };
  if (r.identity && !r.identity.ok) return { errors: r.identity.notes };
  if (!(r.R > 0 && r.R < Infinity)) return { errors: [r.R > 0 ? 'The chosen resistance has no finite value.' : 'The chosen resistance is not more than zero.'] };
  const names = r.use.join(' + '), warnings = [...r.search.notes, ...r.quality.notes, ...(r.quality.passed || []), ...r.ident.notes, ...(r.identity?.doubts || [])];
  const out = { inputs: JSON.parse(JSON.stringify(sigmaInputs(project, x))), computedAt: now.toISOString(), app: APP_VERSION, tool: `${r.tool}, MEMBRANE-01 (KPA Library ${MEMBRANE_COMMIT.slice(0, 7)})`,
    R: r.R, Rse: r.Rse, quantity: 'circuit', used: 'circuit', kind: r.search.evaluated ? 'fixed by the user' : 'fitted', note: `${names} of ${r.circuit}, residual ${(100 * r.chi).toPrecision(3)} % of |Z|${arcNote(r)}`,
    window: { fmin: null, fmax: null, ...r.window }, blank: null, marker: null, rejected: null, flagged: r.flagged, warnings, circuit: r.circuit, use: r.use, ...(r.arcs?.length ? { arcs: r.arcs } : {}),
    sigma: null, sigmaSm: null, uRel: null, geometry: null, sigmaError: null };
  geometryResult(x.analysis.geometry, out);
  return { result: out };
}
