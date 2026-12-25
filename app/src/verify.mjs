// Checks on opening: do the stored results still say what was calculated? Compares, never replaces a value.
import { typed, calculate, isStale } from './analysis.mjs';
import { readCircuit, runsAway, residuals, fitConductivity, isFitStale, isSigmaStale } from './fit.mjs';
import { arcResults, identityOf } from './arcs.mjs';
import { calculateSeries, seriesInputs, isSeriesStale, temperature, RG, KB } from './series.mjs';
import { MEMBRANE_COMMIT } from './version.mjs';
import { storedResults, sealOf, isEdited } from './integrity.mjs';

// a number that is not finite equals nothing here: a tolerance taken from it would be infinite too, and let every value pass
const fin = Number.isFinite, close = (a, b, tol = 1e-9) => (typeof a === 'number' || typeof b === 'number' ? fin(a) && fin(b) && (a === b || Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b))) : a === b), show = v => (typeof v === 'number' ? +v.toPrecision(4) : 'none');
/* equal content, numbers within 1e-6 (other browsers round the last digits differently) */
const alike = (a, b) => (typeof a === 'number' && typeof b === 'number' ? close(a, b, 1e-6) : a && b && typeof a === 'object' && typeof b === 'object' ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => alike(a[k], b[k])) : a === b);
/* the stored result against the same calculation repeated */
const compare = (r, again, keys) => { if (!again) return ['Its settings give no result.']; const k = keys.find(q => [again[q]].flat().some(v => typeof v === 'number' && !fin(v)) || !alike(JSON.parse(JSON.stringify(r[q] ?? null)), JSON.parse(JSON.stringify(again[q] ?? null)))); return k ? [`Its own settings give another ${NAMES[k] || k}${typeof again[k] === 'number' ? ` (${show(again[k])}, stored ${show(r[k])})` : ''}.`] : []; };
const NAMES = { R: 'resistance', sigma: 'conductivity', uRel: 'uncertainty', flagged: 'verdict', warnings: 'list of warnings', points: 'list of points', arr: 'Arrhenius fit', vtf: 'VTF fit', evidence: 'model comparison', Rse: 'error of the resistance', used: 'method' };
const RESULT = ['R', 'sigma', 'uRel', 'used', 'kind', 'quantity', 'note', 'flagged', 'warnings', 'sigmaError'];

/* The version of the conductivity tool before this one gives the same R and σ (only the reading of a column title and a warning
   changed). Its results are out of date, but their numbers can still be checked: this is the project as if they were of today. */
const EQUAL = '499e6c1ce234b2659279b90aa057faf85705392a', VALUES = ['R', 'sigma', 'uRel', 'used'], retooled = new WeakSet();
const today = r => { if (r?.inputs?.library !== EQUAL) return r; const q = { ...r, inputs: { ...r.inputs, library: MEMBRANE_COMMIT } }; retooled.add(q); return q; };
const asToday = p => ({ ...p, spectra: p.spectra.map(x => ({ ...x, result: today(x.result), fitSigma: today(x.fitSigma) })), series: p.series.map(o => ({ ...o, result: today(o.result) })) });

function geometry(r) {
  const g = r.geometry, i = r.inputs.geometry; if (!g) return [];
  if (!i || i.kind !== g.kind) return ['The geometry of the result is not the geometry of its settings.'];
  const k = [...new Set([...Object.keys(g), ...Object.keys(i)])].find(q => q !== 'kind' && !close(g[q] ?? null, typed(i[q], q, { zero: true }).v ?? null));
  return k ? [`The geometry of the result (${k} ${show(g[k])}) is not the geometry of its settings (${i[k] || 'empty'}).`] : [];
}
function graph(p, x, r, sealed) {
  const why = geometry(r);
  if (r.inputs.method === 'manual' && !close(r.R, typed(r.inputs.manualR, 'R').v)) why.push(`The resistance (${show(r.R)} Ω) is not the typed one (${r.inputs.manualR} Ω).`);
  if (why.length || sealed) return why;
  return isStale(p, x) ? why : compare(r, calculate(p, x).result, retooled.has(r) ? VALUES : RESULT);
}
function fit(p, x, r) {
  const why = [], c = readCircuit(r.circuit), P = new Map(r.params.map(q => [q.key, q])), sum = r.use.reduce((s, n) => s + (P.get(n) ?? P.get(`${n}.R`))?.value, 0), i = r.inputs;
  if (readCircuit(i.circuit || '').text !== r.circuit || JSON.stringify(i.use) !== JSON.stringify([...r.use].sort())) why.push('The circuit or the ticked resistors are not those of its settings.');
  if (r.use.length ? !close(r.R, sum) : r.R !== null) why.push(`The resistance (${show(r.R)} Ω) is not the sum of the ticked resistors (${show(sum)} Ω).`);
  for (const q of r.params) { const s = i.pars?.[q.key]; if (!!s?.fix !== q.fixed || (q.fixed && !close(q.value, +s.init))) why.push(`${q.key} is not what its settings fix.`); }
  // without a value the model accepts there is no misfit to compare: say so, and calculate nothing
  for (const q of r.params) if (!(q.value > 0 && fin(q.value)) && !runsAway(c, q)) why.push(`${q.key} has no finite value.`); else if (q.value > 1 && c.params.find(o => o.key === q.key).n) why.push(`${q.key} is above 1.`);
  if (why.length) return why;
  const res = residuals(r, x), chi = Math.sqrt(res.reduce((s, q) => s + q.re ** 2 + q.im ** 2, 0) / (2 * res.length)) / 100;
  // the data rows were checked before; the same parameters must give the same misfit
  if (!res.every(q => fin(q.re) && fin(q.im)) || !fin(chi)) why.push('These parameters give no finite residual.');
  else if (res.length !== r.rows.length || res.length !== r.window.points || !(Math.abs(chi - r.chi) <= 1e-6 * Math.max(chi, r.chi) + 1e-9)) why.push(`These parameters give a residual of ${show(100 * chi)} %, not the stored ${show(100 * r.chi)} %.`);
  if (!close(r.limit, 3 * Math.max(r.noise ?? 0, 0.002))) why.push('The limit of the residual does not follow from the scatter.');
  const isN = new Set(c.params.filter(q => q.n).map(q => q.key)), open = r.params.some(q => !q.fixed && (q.se === null || q.se > 0.5 * q.value) && !(isN.has(q.key) && q.value > 0.9999));
  if ((r.quality.ok && r.chi > r.limit * (1 + 1e-6)) || (r.ident.ok && open) || r.flagged !== !(r.search.ok && r.quality.ok && r.ident.ok && r.identity?.ok !== false && !r.identity?.check) || (!r.quality.ok && !r.quality.notes.length) || (!r.ident.ok && !r.ident.notes.length)) why.push('The verdicts or warnings do not follow from the values.');
  if (r.arcs && !why.length) { const a = arcResults(c, i, r.params, r.window); if (!alike(JSON.parse(JSON.stringify(a)), r.arcs) || !alike(identityOf(c, i, a), r.identity)) why.push('The arcs or their assignment do not follow from the values.'); }
  return why;
}
function sigma(p, x, r, sealed) {
  const why = geometry(r), f = x.fitResult, own = f && r.inputs.fitAt === f.computedAt;
  if (own && isEdited(p, `${x.id}.fitResult`, f)) why.push('The circuit fit it comes from is not verified.');
  else if (own && !(close(r.R, f.R) && close(r.Rse, f.Rse) && JSON.stringify(r.use) === JSON.stringify(f.use))) why.push(`The resistance (${show(r.R)} Ω) is not that of its fit (${show(f.R)} Ω).`);
  if (why.length || sealed || isFitStale(p, x)) return why;
  return isSigmaStale(p, x) ? why : compare(r, fitConductivity(p, x).result, retooled.has(r) ? VALUES : RESULT);
}
function series(p, o, r, sealed) {
  const why = [], by = new Map((r.inputs.points || []).map(q => [q.id, q])), { checks, ...now } = seriesInputs(p, o.group), { checks: old, ...was } = r.inputs;
  for (const q of r.points) if (q.members.length === 1) { const i = by.get(q.members[0]), T = i && temperature({ value: i.temperature, unit: i.unit }).C; if (!i || !close(q.C, T) || (q.sigma !== null && !close(q.sigma, i.sigma))) { why.push(`The point at ${show(q.C)} °C (${show(q.sigma)} S/cm) is not the one that was fitted (${show(T)} °C, ${show(i?.sigma)} S/cm).`); break; } }
  if (!r.arr.withheld && !(close(r.arr.EaEV, r.arr.Ea / RG * KB) && close(r.arr.s0, Math.exp(r.arr.lnS0)))) why.push('The activation energy differs between kJ/mol and eV, or σ₀ from ln σ₀.');
  if (why.length || sealed || JSON.stringify(now) !== JSON.stringify(was)) return why;
  const again = calculateSeries(p, o.group).result;                                  // errors: a member is out of date, and so is the series
  return again ? compare(r, again, ['points', 'arr', 'vtf', 'range', 'distinct', ...(checks === old && !retooled.has(r) ? ['evidence', 'warnings'] : [])]) : [];
}
/* fills p.doubts; d: the file as read. -> notes for the user */
export function verify(p, d) {
  const sealed = d.seals && typeof d.seals === 'object', kept = d.doubts && typeof d.doubts === 'object' ? d.doubts : {}, edited = [], bare = [];
  p.doubts = {}; const now = asToday(p), of = new Map(storedResults(now));
  for (const [key, r] of storedResults(p)) {
    const x = now.spectra.find(q => key.startsWith(`${q.id}.`)), o = x ? null : now.series.find(q => `series.${q.group}` === key), k = kept[key], before = k && k.at === r.computedAt && ['edited', 'unsealed'].includes(k.state) && Array.isArray(k.why) && k.why.every(t => typeof t === 'string') ? k : null;
    const good = sealed && d.seals[key] === sealOf(key, r, before), name = o ? `series ${o.group}` : x.name;
    let why = [];
    try { const q = of.get(key); why = o ? series(now, o, q, good) : key.endsWith('.result') ? graph(now, x, q, good) : key.endsWith('.fitResult') ? fit(now, x, r) : sigma(now, x, q, good); } catch { why = ['Its parts do not belong together.']; }
    if (sealed && !good && !why.length) why.push('It was changed after saving (its checksum is wrong).');
    if (why.length || before?.state === 'edited') { p.doubts[key] = { at: r.computedAt, state: 'edited', why: why.length ? why : before.why }; if (!edited.includes(name)) edited.push(name); } else if (!sealed || before) { p.doubts[key] = { at: r.computedAt, state: 'unsealed', why: ['An earlier version of the app saved this result. Its values fit together, but later changes to its text cannot be excluded.'] }; bare.push(name); }
  }
  return [...(edited.length ? [`NOT VERIFIED: ${edited.join(', ')}. Saved values there do not fit together; they are kept as saved and not used further until you calculate again.`] : []),
    ...(bare.length ? ['Results saved by an earlier version have no checksum; they are kept and say so.'] : [])];
}
