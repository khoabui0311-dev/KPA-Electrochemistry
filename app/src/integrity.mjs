// The state of a stored result, in words that are the same on screen, in the CSV and in figures. A result whose saved numbers
// do not fit together keeps its values, is marked "not verified", and counts as out of date wherever it would be used further.
// project.doubts: {"S3.fitResult": {at: computedAt, state: 'edited' | 'unsealed', why: [text]}}; a new calculation has another
// computedAt, so its old doubt no longer applies.

/* change detection, not protection: two 32-bit FNV-1a sums over the characters */
export function checksum(text) {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x01000193) + i | 0; }
  return [a, b].map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
/* every stored EIS result: [[key, result]] */
export const storedResults = p => [...p.spectra.flatMap(x => ['result', 'fitResult', 'fitSigma'].map(k => [`${x.id}.${k}`, x[k]])), ...p.series.map(o => [`series.${o.group}`, o.result])].filter(([, r]) => r);
export const doubtOf = (project, key, r) => { const d = project.doubts?.[key]; return r && d && d.at === r.computedAt ? d : null; };
export const isEdited = (project, key, r) => doubtOf(project, key, r)?.state === 'edited';
/* for the project file: the doubts that still apply, and one checksum per result (with its doubt, so that this cannot be removed) */
export const doubtsOf = p => Object.fromEntries(storedResults(p).map(([k, r]) => [k, doubtOf(p, k, r)]).filter(([, d]) => d));
export const sealOf = (key, r, doubt) => checksum(JSON.stringify([key, r, doubt || null]));
export const sealsOf = p => Object.fromEntries(storedResults(p).map(([k, r]) => [k, sealOf(k, r, doubtOf(p, k, r))]));

/* -> {label, csv, ok, why}: ok = nothing to look at */
export function stateOf(project, key, r, stale, check) {
  const d = doubtOf(project, key, r), extra = [...(r.sigma === null ? ['R only, no conductivity'] : []), ...(d?.state === 'unsealed' ? ['saved without checksum'] : [])];
  const base = d?.state === 'edited' ? 'not verified' : stale ? 'out of date' : check ? 'check' : 'current', join = b => [b, ...extra].join(', ');
  return { label: join(base), csv: join(d?.state === 'edited' || stale ? base.toUpperCase() : base), ok: base === 'current' && !extra.length, why: d?.why || [], edited: d?.state === 'edited' };
}
/* the warning at the top of a result, or null; again = what to press */
export function stateText(project, key, r, stale, changed, again) {
  const d = doubtOf(project, key, r);
  if (d?.state === 'edited') return ['Not verified. ', `The saved values do not fit together: ${d.why.join(' ')} They are shown as saved. ${again}`];
  if (stale) return ['Out of date. ', `${changed} ${again}`];
  return d ? ['Saved without checksum. ', `${d.why.join(' ')}`] : null;
}
