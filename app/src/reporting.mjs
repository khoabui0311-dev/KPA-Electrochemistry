// The result the user marked for reporting, at most one per sample. A sample can hold two valid results (Resistance panel,
// Circuit fit); the app prefers neither, and nothing is calculated from a mark. The mark names one saved result by its time
// and checksum: it holds only while exactly that result is current. After a new calculation it has to be set again.
// x.report = {source: 'graph' | 'fit', at: computedAt of the result, markedAt, seal}; absent when nothing was ever marked.
import { sealOf, isEdited } from './integrity.mjs';

/* o: one entry of results.resultsOf */
export const canMark = (project, o) => !o.stale && !isEdited(project, o.key, o.r);
export function mark(project, x, o, now = new Date()) {
  if (!canMark(project, o)) return false;
  const markedAt = now.toISOString();
  x.report = { source: o.source, at: o.r.computedAt, markedAt, seal: sealOf(o.key, o.r, markedAt) };
  return true;
}
export const unmark = x => { delete x.report; };
/* the mark of this result: null, or {ok, why}; not ok = it was marked, but the mark no longer holds */
export function markOf(project, x, o) {
  const m = x.report;
  if (!m || m.source !== o.source) return null;
  const why = isEdited(project, o.key, o.r) ? 'the result is not verified' : m.at !== o.r.computedAt ? 'it was calculated again after it was marked' : m.seal !== sealOf(o.key, o.r, m.markedAt) ? 'the marked result or the mark was changed' : o.stale ? 'the result is out of date' : '';
  return { ok: !why, why, at: m.markedAt };
}
/* from a project file: a mark that cannot be read is dropped, never repaired */
export const markReadable = m => !!m && ['graph', 'fit'].includes(m.source) && [m.at, m.markedAt, m.seal].every(v => typeof v === 'string');
export const markText = m => (!m ? null : m.ok ? `yes, marked ${m.at}` : `NO LONGER VALID: ${m.why}`);
