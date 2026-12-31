// The technique part of a project file. Datasets are stored as file + mapping, never as numbers; results exactly as they
// were calculated, with a checksum, so a value changed outside the app is not shown as a calculated one.
import { digestOf, libraryOf } from './workflow.mjs';
import { KINDS } from './columns.mjs';
import { readStored } from './datasets.mjs';
import { workflow } from './registry.mjs';

/* Piezoionic was taken out in 2.1.0. Its recordings and results in a saved project are not shown or used, and are written back
   as they were, so that saving here loses nothing and an earlier version still opens them */
const GONE = { kinds: ['piezo', 'load', 'disp'], techs: ['piezo', 'sim'], result: /^(pz|sim)-/ };
const many = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
function setAside(d, notes) {
  const all = d.datasets || [], results = d.results || [], gone = x => GONE.kinds.includes(x.kind), old = r => GONE.result.test(r.workflow), retired = { datasets: all.filter(gone), results: results.filter(old) }, datasets = all.filter(x => !gone(x)), n = [retired.datasets.length && many(retired.datasets.length, 'recording'), retired.results.length && many(retired.results.length, 'result')].filter(Boolean);
  if (n.length) notes.push(`This version has no piezoionic part: ${n.join(' and ')} of it are not shown. They stay in the project file when you save; version 2.0.1 shows them.`);
  // a CV, a polarization curve or a voltage that was imported there is an ordinary dataset
  const free = datasets.filter(x => { const t = Object.keys(x.techs || {}); return t.length > 0 && t.every(q => GONE.techs.includes(q)); });
  if (free.length) notes.push(`Imported for the piezoionic part and still usable: ${free.map(x => x.name).join(', ')}. Open the technique of the data and choose them under "Also use".`);
  return { datasets, results: results.filter(r => !old(r)), retired };
}

export const suiteState = p => [p.datasets, p.forms, p.results.map(r => [r.id, r.computedAt, r.kept, r.label])];
export const saveSuite = p => ({ datasets: [...p.datasets, ...p.retired.datasets], forms: p.forms, results: [...p.results, ...p.retired.results] });
export async function openSuite(saved, files, notes, check) {
  const { retired, ...d } = { ...saved, ...setAside(saved, notes) };
  const isText = v => typeof v === 'string', obj = v => v && typeof v === 'object' && !Array.isArray(v), texts = v => Array.isArray(v) && v.every(isText);
  const before = d.datasets.map(x => x.byLabel), datasets = d.datasets.map(x => {
    const file = files.find(f => f.id === x.fileId), K = KINDS[x.kind];
    check(file && K && isText(x.name) && Number.isInteger(x.slot) && x.slot >= 0 && obj(x.mapping) && x.mapping.kind === x.kind && obj(x.mapping.cols) && Array.isArray(x.mapping.ack) && obj(x.meta) && obj(x.techs) && Array.isArray(x.exclude) && x.exclude.every(Number.isInteger), 'a dataset is incomplete');
    let r = null; try { r = readStored(file, x, notes); } catch { /* reported below */ }
    check(r, `the mapping of "${x.name}" cannot be applied to its file`);
    return x;
  });
  if (datasets.some((x, i) => x.byLabel && !before[i])) notes.push('A draft of the Excel import could read other rows of the sheet for these datasets: export their data again.');
  const results = [];
  for (const r of d.results) {
    check(obj(r.inputs) && Array.isArray(r.inputs.datasets) && isText(r.workflow) && isText(r.title) && isText(r.tool) && Number.isFinite(Date.parse(r.computedAt)) && Array.isArray(r.values) && Array.isArray(r.figures) && texts(r.warnings) && texts(r.methods)
      && Array.isArray(r.tables) && r.tables.every(t => isText(t.title) && texts(t.columns) && Array.isArray(t.rows) && t.rows.every(Array.isArray)) && r.figures.every(f => isText(f.title) && Array.isArray(f.panels) && f.panels.every(p => Array.isArray(p.series) && p.series.every(s => Array.isArray(s.x) && Array.isArray(s.y) && s.x.length === s.y.length))), 'a result cannot be read');
    check(await digestOf(r) === r.digest, `the result "${r.title}" was changed outside the app`);
    if (!workflow(r.workflow)) notes.push(`The result "${r.title}" belongs to a calculation this version does not have. It is shown as saved.`);
    results.push(r);
  }
  if (results.some(r => r.inputs.library !== libraryOf(workflow(r.workflow)))) notes.push('Some technique results were calculated with another version of the scientific tools. They are shown as saved and marked out of date.');
  const forms = obj(d.forms) ? d.forms : {};
  // results that do not say that their rows were read by the label are out of date by their signature; nothing is calculated here
  const doubt = results.filter(r => r.inputs.datasets.some(s => !s.byLabel && datasets.find(x => x.id === s.id)?.byLabel)).map(r => `"${r.title}"${r.kept ? ` (${r.label || 'kept'})` : ''}`);
  if (doubt.length) notes.push(`These results may come from other rows of the sheet than their datasets hold now: ${doubt.join(', ')}. They are shown as saved and marked out of date. Calculate them again.`);
  return { datasets, forms, results, retired };
}
