// Temperature series: the conductivities of one sample at several declared temperatures, with Arrhenius and VTF fits by
// MEMBRANE-01 (temperatureSeries). This module chooses the inputs, converts units openly, and withholds what the points
// cannot support; it adds no model of its own.
import { Memb, temperatureSeries } from '../lib/kpa_membrane.mjs';
import { typed, isStale } from './analysis.mjs';
import { isSigmaStale, readCircuit } from './fit.mjs';
import { isEdited } from './integrity.mjs';
import { swaps, partsOf, unresolved } from './arcs.mjs';
import { APP_VERSION, MEMBRANE_COMMIT } from './version.mjs';

const CHECKS = 2;                                                           // version of the checks below; older series are marked out of date
export const { TK, RG, KB } = Memb;                                          // 273.15 K; J/(mol K); eV/K
export const SOURCES = { graph: 'Resistance panel (graphical or typed)', fit: 'Circuit fit' };
export const newTemp = () => ({ value: '', unit: 'C', use: true });
export const newSettings = () => ({ source: '', tmin: '', tmax: '', branch: 'all', tolT: '1', scatter: '1', arrForm: 'lnS', vtfForm: 'sqrt', t0Mode: 'free', t0: '', tg: '', offset: '50', arcsOk: '', steady: '', nmin: '3' });

/* a declared temperature -> {C} (°C), {error} or {empty} */
export function temperature(t) {
  const v = String(t.value ?? '').trim();
  if (!v) return { empty: true };
  if (v.includes(',')) return { error: 'use a decimal point, not a comma' };
  if (!/^[+\-−]?(\d+\.?\d*|\.\d+)$/.test(v)) return { error: `"${v}" is not a temperature` };
  const n = +v.replace('−', '-'), C = t.unit === 'K' ? n - TK : n;
  return C > -TK ? { C } : { error: 'below absolute zero' };
}
export const groupsOf = project => [...new Set(project.spectra.map(x => x.group).filter(Boolean))];
export const seriesOf = (project, group) => project.series.find(o => o.group === group) || { group, settings: newSettings(), result: null };
/* the stored entry of a group, created when it is first changed */
export function ensureSeries(project, group) { let o = project.series.find(q => q.group === group); if (!o) project.series.push(o = { group, settings: newSettings(), result: null }); return o; }
export function pruneSeries(project) { const g = groupsOf(project); project.series = project.series.filter(o => g.includes(o.group)); }

const members = (project, group) => project.spectra.filter(x => x.group === group && x.temp.use);
const chosen = (x, source) => (source === 'fit' ? x.fitSigma : source === 'graph' ? x.result : null);
const staleOf = (project, x, source) => (source === 'fit' ? isSigmaStale(project, x) : isStale(project, x));
export const CONFIRM = 'Membrane arc over temperature';
/* the fits behind the conductivities in order of temperature, with every resistance named from the saved values: fits of older
   versions stored no arcs. A fit that is missing or not verified is left out here; its conductivity is refused by itself */
const behind = (project, group) => members(project, group).filter(x => x.fitSigma).map(x => ({ x, f: x.fitResult, C: temperature(x.temp).C, use: x.fitSigma.use }))
  .filter(q => q.C !== undefined && q.f && q.f.computedAt === q.x.fitSigma.inputs.fitAt && !isEdited(project, `${q.x.id}.fitResult`, q.f)).map(q => { const parts = partsOf(readCircuit(q.f.circuit), q.f.params); return { ...q, circuit: q.f.circuit, parts, arcs: parts.filter(a => a.f > 0 && a.f < Infinity && a.value > 0 && a.value < Infinity) }; }).sort((p, q) => p.C - q.C);
const arcText = a => `${a.R} (${+a.value.toPrecision(3)} Ω, ${a.kind === 'arc' ? `top ${+a.f.toPrecision(3)} Hz` : `${a.what}${a.f ? `, ${+a.f.toPrecision(3)} Hz` : ''}`})`;
const picked = q => q.use.map(u => { const a = q.parts.find(o => o.R === u); return a ? arcText(a) : u; }).join(' + ');
/* where the chosen arc of one temperature does not continue as the chosen arc of the next: [{a, b (names), text}] with .key,
   which stands for exactly these fits. The user's confirmation is this key, so it lapses when one of the fits changes */
export function arcJumps(project, group) {
  if (seriesOf(project, group).settings.source !== 'fit') return Object.assign([], { key: '' });
  const list = behind(project, group), out = list.slice(1).flatMap((q, i) => {
    const p = list[i], why = unresolved(p, q), pair = { a: p.x.name, b: q.x.name, ids: [p, q].map(o => [o.x.id, o.x.fitSigma.inputs.fitAt, o.use]) };
    return why ? [{ ...pair, unresolved: true, text: `The identity of the membrane resistance is unresolved between ${p.x.name} and ${q.x.name}: ${picked(p)} and ${picked(q)} cannot be compared, because ${why}. Check which resistor is the membrane at each temperature.` }] : swaps([p, q]).map(([, , A, B, next]) => { const other = next.filter(a => !q.use.includes(a.R)); return { ...pair,
    text: `The membrane arc may change its identity between ${p.x.name} and ${q.x.name}: ${A.map(arcText).join(' + ')} ${other.length ? `continues more closely as ${other.map(arcText).join(' + ')} than` : 'does not continue'} as the chosen ${B.map(arcText).join(' + ')}. Check which arc is the membrane at each temperature.` }; });
  });
  return Object.assign(out, { key: out.length ? JSON.stringify(out.map(o => o.ids)) : '' });
}
/* what no check here can tell: a fit with one arc holds nothing to compare it with. Said beside every series that rests on such
   fits, with the user's own choice at each temperature; it changes no value and no status. -> text or '' */
export function oneArcNote(project, group) {
  if (seriesOf(project, group).settings.source !== 'fit') return '';
  const list = behind(project, group).filter(q => { const blocks = q.parts.filter(a => !['series', 'Warburg'].includes(a.kind)); return blocks.length === 1 && q.use.includes(blocks[0].R); });
  return list.length ? `One arc in the fit: the fit alone cannot establish whether the observed arc is the membrane or the electrode, and a wrong assignment is not noticed here. The assignment is the user's: ${list.map(q => `${q.x.name}: ${picked(q)} of ${q.circuit}, fit of ${q.f.computedAt}`).join('; ')}.` : '';
}
export function seriesInputs(project, group) {
  const { settings: s } = seriesOf(project, group);
  const used = ['source', 'tmin', 'tmax', 'branch', 'tolT', 'scatter', 'arrForm', 'vtfForm', 't0Mode', ...(s.t0Mode === 'fixed' ? ['t0'] : s.t0Mode === 'tg' ? ['tg', 'offset'] : [])];
  const { key } = arcJumps(project, group);                                    // recorded only where a confirmation was needed
  return { settings: { ...Object.fromEntries(used.map(k => [k, String(s[k]).trim()])), ...(key && s.arcsOk === key ? { arcsOk: key } : {}), ...(s.steady ? { steady: s.steady, nmin: String(s.nmin).trim() } : {}) }, library: MEMBRANE_COMMIT, checks: CHECKS,
    points: members(project, group).map(x => { const r = chosen(x, s.source); return { id: x.id, temperature: String(x.temp.value).trim(), unit: x.temp.unit, sigma: r?.sigma ?? null, at: r?.computedAt ?? null, ...(s.steady ? { measured: x.temp.at ?? null } : {}) }; }) };
}
const text = v => JSON.stringify(v);
export const isSeriesStale = (project, o) => !!o.result && (isEdited(project, `series.${o.group}`, o.result) || text(o.result.inputs) !== text(seriesInputs(project, o.group)) || members(project, o.group).some(x => staleOf(project, x, o.settings.source)) || isArcOpen(project, o.group));
/* the chosen arcs do not belong together and the user has not confirmed them: also true for a series saved before this was checked */
export const isArcOpen = (project, group) => { const { key } = arcJumps(project, group); return !!key && seriesOf(project, group).settings.arcsOk !== key; };

/* -> {result} or {errors} */
export function calculateSeries(project, group, now = new Date()) {
  const { settings: s } = seriesOf(project, group), list = members(project, group), errors = [], warnings = [];
  if (!SOURCES[s.source]) return { errors: ['Choose which conductivity to use: resistance panel or circuit fit.'] };
  const field = (k, name, o) => { const t = o?.signed ? temperature({ value: s[k], unit: 'C' }) : typed(s[k], name, o); if (t.error) errors.push(o?.signed ? `${name}: ${t.error}.` : t.error); return (o?.signed ? t.C : t.v) ?? null; };
  const tmin = field('tmin', 'Lowest temperature', { signed: true }), tmax = field('tmax', 'Highest temperature', { signed: true }), tolT = field('tolT', 'Same-temperature tolerance'), scatter = field('scatter', 'Largest scatter');
  if (tmin !== null && tmax !== null && tmin >= tmax) errors.push('The lowest temperature must be below the highest.');
  if (tolT === null || scatter === null) errors.push('Tolerance and scatter limits are needed.');
  const t0 = s.t0Mode === 'fixed' ? field('t0', 'T₀') : null, tg = s.t0Mode === 'tg' ? field('tg', 'Tg', { signed: true }) : null, offset = s.t0Mode === 'tg' ? field('offset', 'Offset', { zero: true }) : null;
  const auto = s.steady === 'auto', nmin = auto ? field('nmin', 'Number of stable spectra') : 3;
  if (auto && nmin !== null && !(Number.isInteger(nmin) && nmin >= 2)) errors.push('The number of stable spectra must be a whole number of at least 2.');
  if (s.t0Mode === 'fixed' && t0 === null && !errors.length) errors.push('Type T₀ in K, or choose another way to find it.');
  if (s.t0Mode === 'tg' && (tg === null || offset === null) && !errors.length) errors.push('Type Tg and the offset, or choose another way to find T₀.');
  const pts = [];
  if (auto) { const none = list.filter(x => !Number.isFinite(x.temp.at)); if (none.length) errors.push(`Stable points can be found only when it is known when each spectrum was measured. No time for: ${some(none.map(x => x.name))}. Use "Oven program or log…", or use every ticked spectrum.`); }
  for (const x of list) {
    const T = temperature(x.temp), r = chosen(x, s.source);
    if (T.error || T.empty) errors.push(`${x.name}: ${T.error || 'type its temperature'}.`);
    else if (!r) errors.push(`${x.name}: no conductivity from the ${s.source === 'fit' ? 'circuit fit' : 'resistance panel'} yet.`);
    else if (staleOf(project, x, s.source)) errors.push(`${x.name}: its conductivity is ${isEdited(project, `${x.id}.${s.source === 'fit' ? 'fitSigma' : 'result'}`, r) ? 'not verified: calculate it again' : 'out of date'}.`);
    else if (!(r.sigma > 0)) errors.push(`${x.name}: ${r.sigmaError || 'its conductivity is not more than zero.'}`);
    else { pts.push({ x, r, C: T.C }); if (r.flagged) warnings.push(`${x.name}: its resistance is marked "check".`); }
  }
  if (!list.length) errors.push('No sample of this series is ticked.');
  const kinds = new Set(pts.map(p => p.r.geometry.kind));
  if (kinds.size > 1) errors.push('Through-plane and in-plane conductivities cannot be combined in one series.');
  if (errors.length) return { errors };
  const same = new Set(pts.map(p => text(p.r.geometry))).size === 1, geometry = same ? pts[0].r.geometry : { kind: pts[0].r.geometry.kind };
  if (!same) warnings.push('The samples do not all have the same geometry. Each conductivity uses its own; check that this is intended.');
  const units = list.reduce((m, x) => ({ ...m, [x.temp.unit]: [...(m[x.temp.unit] || []), `${x.name} (${String(x.temp.value).trim()})`] }), {});
  if (units.C && units.K) { const few = units.K.length <= units.C.length ? 'K' : 'C'; warnings.push(`Temperatures are given in °C and in K. ${few === 'K' ? 'In K' : 'In °C'}: ${units[few].join(', ')}. Check that no unit was left unchanged by mistake.`); }
  const jumps = arcJumps(project, group);
  if (jumps.length && s.arcsOk !== jumps.key) return { errors: [...jumps.map(q => q.text), `${jumps.some(q => q.unresolved) ? 'No series is calculated while the identity of the membrane is unresolved' : 'No series is calculated from different arcs'}. Tick the ${jumps.some(q => q.unresolved) ? 'resistor' : 'arc'} of the membrane at each temperature and fit again, leave a temperature out, or, if the choice is right, confirm it under "${CONFIRM}".`] };
  if (jumps.length) warnings.push(...jumps.map(q => q.text), `You confirmed that the chosen ${jumps.some(q => q.unresolved) ? 'resistors' : 'arcs'} are nevertheless the membrane at every temperature.`);
  if (new Set(pts.map(p => p.r.inputs.method)).size > 1) warnings.push('The resistances were found with different methods.');

  const meas = pts.map((p, i) => ({ x: auto ? p.x.temp.at : i, T: p.C, sig: p.r.sigma, fixed: !auto, key: p.x.id }));
  const opts = { ...(auto ? { n: nmin } : {}), tolT, dev: scatter, drift: scatter, arrForm: s.arrForm, vForm: s.vtfForm, branch: s.branch, t0Mode: s.t0Mode, ...(s.t0Mode === 'fixed' ? { T0: t0 - TK } : {}), ...(s.t0Mode === 'tg' ? { Tg: tg, t0Off: offset } : {}) };
  const first = temperatureSeries(meas, geometry, opts);
  if (first.error) return { errors: [first.error] };
  const out = first.pl.filter(p => p.ok && ((tmin !== null && p.T < tmin) || (tmax !== null && p.T > tmax))).map(p => p.key);
  const S = out.length ? temperatureSeries(meas, geometry, { ...opts, exclude: out }) : first;
  if (S.error) return { errors: [S.error] };
  const usedKeys = new Set(S.fitPts.map(p => p.key));
  const points = S.pl.map(p => ({ C: p.T, sigma: p.ok ? p.sig : null, sd: p.ok && p.pts.length > 1 ? p.sigSd : null, uRel: p.ok ? p.uRel : null, branch: p.branch || null, members: (p.pts?.length ? p.pts : p.stepPts).map(q => q.key), used: usedKeys.has(p.key), failed: p.failed || null })).filter(p => !auto || !p.failed || p.members.length >= nmin);
  if (auto) {
    const kept = new Set(points.flatMap(p => p.members)), left = S.pl.filter(p => !p.ok && p.stepPts.length < nmin).flatMap(p => p.stepPts.map(q => q.key)).filter(k => !kept.has(k)), name = new Map(list.map(x => [x.id, x.name]));
    warnings.push(`Stable points were found automatically: at each temperature the last ${nmin} spectra one after another whose conductivity scatters and drifts by less than ${scatter} %.${left.length ? ` Not used, because the temperature was changing or fewer than ${nmin} spectra were measured there: ${some(left.map(k => name.get(k)))}.` : ''}`);
    if (!points.some(p => !p.failed)) return { errors: ['No stable point was found. Look at the messages below, allow more scatter, or ask for fewer spectra under "Repeated temperatures".', ...points.map(p => `${p.C.toFixed(1)} °C: ${p.members.length} spectra ${p.failed}.`)] };
  }
  if (list.some(x => x.temp.from === 'program')) warnings.push('Temperatures come from the oven program: they are set temperatures, not measured ones. The membrane may lag behind the oven.');
  for (const p of points) if (p.failed) warnings.push(`${p.C.toFixed(1)} °C: ${p.members.length} values ${p.failed}; not used.`);
  for (const p of S.pl) if (p.ok && p.pts.length === 2) { const [a, b] = p.pts.map(q => q.sig), d = 100 * Math.abs(a - b) / ((a + b) / 2); if (d > scatter) warnings.push(`${p.T.toFixed(1)} °C: the two values differ by ${d.toPrecision(2)} % and are averaged; your scatter limit (${scatter} %) is applied only from three values on.`); }
  const again = points.filter((p, i) => points.some((q, k) => k !== i && Math.abs(q.C - p.C) <= tolT));
  if (again.length) warnings.push(`The same temperature occurs more than once, not one after another (${[...new Set(again.map(p => p.C.toFixed(1)))].join(', ')} °C), for example on heating and cooling. Each is a separate point.`);
  const range = S.fitPts.length ? [Math.min(...S.fitPts.map(p => p.T)), Math.max(...S.fitPts.map(p => p.T))] : null, distinct = distinctT(S.fitPts.map(p => p.T), tolT);
  const arr = arrhenius(S.arr, distinct), v = vtf(S.vtf, distinct, range), evidence = compare(arr, v, S);
  warnings.push(...evidence.notes);
  return { result: { inputs: JSON.parse(text(seriesInputs(project, group))), computedAt: now.toISOString(), app: APP_VERSION, tool: `MEMBRANE-01 (KPA Library ${MEMBRANE_COMMIT.slice(0, 7)})`, kind: pts[0].r.geometry.kind, points, range, distinct, arr, vtf: v, evidence, warnings } };
}
const some = (l, n = 6) => `${l.slice(0, n).join(', ')}${l.length > n ? ` and ${l.length - n} more` : ''}`;
function distinctT(list, tol) { let n = 0, last = -Infinity; for (const T of [...list].sort((a, b) => a - b)) if (T - last > tol) { n++; last = T; } return n; }
const num = v => (Number.isFinite(v) ? v : null);
function arrhenius(a, n) {
  if (a.error) return { withheld: a.error };
  if (n < 3) return { withheld: `only ${n} different temperatures: a straight line through two points cannot show whether the model holds; at least 3 are needed` };
  if (!(a.Ea > 0)) return { withheld: 'the conductivity does not rise with temperature, so there is no activation energy' };
  return { form: a.form === 'sT' ? 'sT' : 'lnS', Ea: a.Ea, seEa: num(a.seEa), EaEV: a.EaEV, seEaEV: num(a.seEa / RG * KB), lnS0: a.lnS0, seLnS0: num(a.seLnS0), s0: a.s0, r2: a.r2, ssr: a.ssr, n: a.n };
}
function vtf(v, n, range) {
  if (v.error) return { withheld: v.error };
  const need = v.free ? 4 : 3;
  if (n < need) return { withheld: `only ${n} different temperatures; ${need} are needed${v.free ? ' to find A, B and T₀' : ''}` };
  if (v.boundary) return { withheld: 'T₀ runs to the end of the allowed range: these points do not determine it. An Arrhenius line may describe them, or fix T₀' };
  if (!(v.B > 0)) return { withheld: 'B is not more than zero' };
  if (v.free && !(v.seT0 > 0 && v.seT0 < 0.5 * (range[0] + TK - v.T0)) && !(v.ssr < 1e-16)) return { withheld: 'T₀ is not determined by these points (its error is larger than half its distance to the lowest temperature). Fix T₀, or measure more temperatures' };
  return { form: v.form, lnA: v.lnA, seLnA: num(v.seLnA), A: v.A, B: v.B, seB: num(v.seB), T0: v.T0, seT0: v.free ? num(v.seT0) : null, free: v.free, corr: num(v.corrBT0), r2: v.r2, ssr: v.ssr, n: v.n };
}
/* Arrhenius against VTF by the AICc of the tool (same points, same residuals of ln σ). Says what the points support; both fits
   stay as they are. -> {arr, vtf (AICc or null), notes} */
function compare(arr, v, S) {
  const A = arr.withheld ? null : num(S.arr.aic), V = v.withheld ? null : num(S.vtf.aic), notes = [], exact = !arr.withheld && S.arr.ssr < 1e-16;
  if (!arr.withheld && !v.withheld) {
    if (exact) notes.push('An Arrhenius line already describes these points exactly; the VTF parameters are not supported by them.');
    else if (A === null || V === null) notes.push(`${S.fitPts.length} points are too few to compare Arrhenius and VTF (AICc).`);
    else if (V >= A) notes.push(`These points do not support VTF over Arrhenius (AICc ${V.toFixed(1)} against ${A.toFixed(1)}; lower is better). Read B and T₀ as exploratory.`);
    else notes.push(`AICc favours VTF over Arrhenius for these points (${V.toFixed(1)} against ${A.toFixed(1)}; lower is better; a small difference decides little). If the line is curved, Ea is an average over the fit range, not a constant.`);
  }
  if (!v.withheld && v.free && v.seT0 > 0 && v.T0 < 2 * v.seT0) notes.push(`T₀ = ${v.T0.toFixed(0)} ± ${v.seT0.toFixed(0)} K is not distinguished from 0 K, where VTF is an Arrhenius law: T₀ is weakly identified, and B with it.`);
  return { arr: A, vtf: V, notes };
}
/* conductivity (S/cm) of a stored fit at C (°C) */
export const arrheniusAt = (a, C) => { const T = C + TK; return Math.exp(a.lnS0 - a.Ea / (RG * T)) / (a.form === 'sT' ? T : 1); };
export const vtfAt = (v, C) => { const T = C + TK; return Math.exp(v.lnA - v.B / (T - v.T0)) / (v.form === 'sqrt' ? Math.sqrt(T) : 1); };
export const deviation = (sigma, fit) => 100 * (sigma / fit - 1);

/* ---------- figures: one plot of one or several series ---------- */
export const TEMP_FIGURES = { sigma: 'Conductivity vs temperature', arrhenius: 'Arrhenius', vtf: 'VTF', tempres: 'Residuals of the temperature fits' };
/* list: [{group, slot, result, edited}], edited: not verified, so its saved points are shown and nothing is calculated from it; k = 1 for S/cm, 100 for S/m. -> {panel, missing: [text]} */
export function temperaturePanel(kind, list, { perM = false, kelvin = false } = {}) {
  const k = perM ? 100 : 1, u = perM ? 'S/m' : 'S/cm', series = [], missing = [], grid = ([a, b]) => Array.from({ length: 41 }, (_, i) => a + (b - a) * i / 40);
  const forms = new Set(list.filter(o => !o.edited).map(o => (kind === 'arrhenius' ? o.result.arr.form : kind === 'vtf' ? o.result.vtf.form : null)).filter(Boolean));
  if (forms.size > 1) return { panel: null, missing: ['The series use different forms of the model, so they have no common axis.'] };
  const form = [...forms][0], scale = (C, v) => (kind === 'arrhenius' && form === 'sT' ? v * (C + TK) : kind === 'vtf' && form === 'sqrt' ? v * Math.sqrt(C + TK) : v) * k;
  for (const { group, slot, result: r, edited } of list) {
    const ok = r.points.filter(p => p.sigma !== null);
    const X = C => (kind === 'arrhenius' ? 1000 / (C + TK) : kind === 'vtf' ? 1000 / (C + TK - r.vtf.T0) : kelvin ? C + TK : C);
    if (edited) missing.push(`${group}: the saved series is not verified, so no curve or residual is calculated from it. Calculate the series again.`);
    if (edited && kind !== 'sigma' && kind !== 'arrhenius') continue;
    if (kind === 'tempres') {
      for (const [m, name, at, open] of [[r.arr, 'Arrhenius', arrheniusAt, false], [r.vtf, 'VTF', vtfAt, true]]) if (m.withheld) missing.push(`${group}: no ${name} fit (${m.withheld}).`); else series.push({ id: `${group}-${name}`, name: `${group}, ${name}`, slot: slot * 2 + (open ? 1 : 0), line: false, points: ok.filter(p => p.used).map(p => ({ x: X(p.C), y: deviation(p.sigma, at(m, p.C)), rowId: p.members[0] })) });
      continue;
    }
    if (kind === 'vtf' && r.vtf.withheld) { missing.push(`${group}: no VTF fit (${r.vtf.withheld}).`); continue; }
    series.push({ id: group, name: group, slot, line: false, points: ok.map(p => ({ x: X(p.C), y: scale(p.C, p.sigma), err: p.uRel > 0 ? scale(p.C, p.sigma) * p.uRel : null, open: !p.used, rowId: p.members[0] })) });
    if (edited) continue;
    const fit = (m, at, name, dash) => m.withheld ? missing.push(`${group}: no ${name} fit (${m.withheld}).`) : series.push({ id: `${group}-fit-${name}`, name: `${group}, ${name} fit`, slot, markers: false, line: true, dash, points: grid(r.range).map(C => ({ x: X(C), y: scale(C, at(m, C)) })) });
    if (kind !== 'vtf') fit(r.arr, arrheniusAt, 'Arrhenius', null);
    if (kind !== 'arrhenius') fit(r.vtf, vtfAt, 'VTF', '4 2');
  }
  const y = { sigma: `σ (${u})`, arrhenius: form === 'sT' ? `σT (${u.replace('S/', 'S K/')})` : `σ (${u})`, vtf: form === 'sqrt' ? `σ·T^½ (${u.replace('S/', 'S K^½/')})` : `σ (${u})`, tempres: '(σ − fit) / fit (%)' }[kind];
  const x = kind === 'arrhenius' ? '1000 / T (1/K)' : kind === 'vtf' ? '1000 / (T − T₀) (1/K)' : `Temperature (${kelvin ? 'K' : '°C'})`;
  return { panel: { x: { label: x, scale: 'linear' }, y: { label: y, scale: kind === 'tempres' ? 'linear' : 'log', power: true }, zero: kind === 'tempres', series }, missing };
}
