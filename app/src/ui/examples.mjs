// Example data and example values must never take the place of the user's own without a question.
const text = v => (typeof v === 'string' ? v : JSON.stringify(v) ?? ''), same = (a, b) => text(a ?? '') === text(b ?? '');

/* own work in a project: a file that is not a demo, or settings that are not those of the demo of a technique */
export const ownFiles = p => p.files.filter(f => f.source !== 'demo');
export function ownForms(p, demoForms) { return Object.entries(p.forms).filter(([k, f]) => Object.entries(f).some(([q, v]) => !same(v, demoForms[k]?.[q]) && !same(v, ''))).map(([k]) => k); }
export const hasOwn = (p, demoForms) => ownFiles(p).length > 0 || ownForms(p, demoForms).length > 0;

/* What an example button would overwrite: [key, now, next]; empty when the form still holds an example as it is.
   examples: the values of every example and the first values of the form */
export function replaced(now, next, examples) {
  if (examples.some(e => Object.entries(e).every(([k, v]) => same(now[k], v)))) return [];
  return Object.entries(next).filter(([k, v]) => !same(now[k], v)).map(([k, v]) => [k, now[k], v]);
}
