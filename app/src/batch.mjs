// What a calculation for several samples will give, said before it is started. Nothing is guessed: the calculation itself is
// run on the present inputs and its answer is thrown away, so "available" and every reason are those of the real run. No
// method, resistor or geometry is chosen, exchanged or copied here: each sample keeps its own. No DOM.
import { calculate, METHODS, GEOMETRY, usedName } from './analysis.mjs';
import { fitConductivity } from './fit.mjs';

/* where the resistance of a batch comes from; the user picks one, for the samples picked by name */
export const FROM = { graph: 'Resistance panel: the method set for each sample', fit: 'Circuit fit: the resistors ticked for each sample' };
export const resistorsOf = x => (x.fit.use.length ? x.fit.use.join(' + ') : 'none ticked');
/* the geometry as typed; an empty field is said */
export function geometryText(g) {
  const geo = GEOMETRY[g.kind];
  return geo ? `${geo.name}: ${Object.entries(geo.fields).map(([k, [n, u]]) => `${n.toLowerCase()} ${g[k] || '(empty)'} ${u}`).join(', ')}` : 'No direction chosen';
}
/* -> {R, sigma, u: {ok, text}, from, geometry, old, r}: ok = the quantity will be there; old = the result it replaces */
export function foresee(project, x, source) {
  const fit = source === 'fit', a = fit ? fitConductivity(project, x) : calculate(project, x), r = a.result, use = x.fitResult?.use || [];
  const from = fit ? (x.fitResult ? `${use.length ? use.join(' + ') : 'no resistor ticked'} of ${x.fitResult.circuit}` : 'no fit yet') : METHODS[x.analysis.method].name;
  const out = { from, geometry: geometryText(x.analysis.geometry), old: fit ? x.fitSigma : x.result, r: r || null };
  if (!r) return { ...out, R: { ok: false, text: a.errors.join(' ') }, sigma: { ok: false, text: 'there is no resistance' }, u: { ok: false, text: 'there is no conductivity' } };
  const s = r.sigma !== null;
  return { ...out, R: { ok: true, text: `${from}${fit ? '' : x.analysis.method === 'auto' ? `, here ${usedName(r)}` : ''}${r.flagged ? '; will be marked "check"' : ''}` },
    sigma: s ? { ok: true, text: out.geometry } : { ok: false, text: r.sigmaError },
    u: !s ? { ok: false, text: 'there is no conductivity' } : r.uRel === null ? { ok: false, text: 'no uncertainty of the geometry is typed' } : { ok: true, text: `geometry only: ${r.uFrom.join(', ')}` } };
}
/* one sentence for the chosen samples: how many get what, by name where something is missing */
export function tally(list) {
  const name = q => q.map(o => o.name).join(', '), full = list.filter(o => o.see.sigma.ok), part = list.filter(o => o.see.R.ok && !o.see.sigma.ok), none = list.filter(o => !o.see.R.ok);
  return [`R and σ: ${full.length}.`, part.length && `R only, no σ: ${part.length} (${name(part)}).`, none.length && `Nothing: ${none.length} (${name(none)}).`].filter(Boolean).join(' ');
}
