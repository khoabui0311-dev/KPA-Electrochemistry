// Helpers of the technique tests: text -> dataset -> workflow run, without a browser.
import { newProject } from '../src/project.mjs';
import { addDatasets } from '../src/suite/datasets.mjs';
import { suggestMapping } from '../src/suite/columns.mjs';
import { prepareRun, execute, formKey } from '../src/suite/workflow.mjs';
import { workflow } from '../src/suite/registry.mjs';
export async function add(p, tech, kind, name, text, meta = {}, change = null) {
  const mapping = suggestMapping(text, kind); change?.(mapping);
  return addDatasets(p, { name, bytes: new TextEncoder().encode(text), source: 'file', mapping, tech, meta });
}
export const csv = (header, ...cols) => `${header.join(',')}\n${cols[0].map((_, i) => cols.map(c => c[i]).join(',')).join('\n')}\n`;
/* fill the form and run; -> result, or {errors} */
export async function run(p, id, form = {}) {
  const wf = workflow(id); p.forms[formKey(wf)] = { ...p.forms[formKey(wf)], ...form };
  const q = prepareRun(p, wf); if (q.errors) return q;
  try { return { ...await execute(wf, structuredClone(q.job)), prepared: q }; } catch (e) { return { errors: [e.message], prepared: q }; }
}
export const val = (r, name) => r.values.find(v => v.name === name)?.value;
export const col = (r, title, name) => { const t = r.tables.find(q => q.title === title), k = t.columns.findIndex(c => c.startsWith(name)); if (k < 0) throw new Error(`no column ${name}`); return t.rows.map(x => x[k]); };
export { newProject };
