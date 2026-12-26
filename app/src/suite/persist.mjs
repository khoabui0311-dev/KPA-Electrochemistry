// The technique part of a project file. Datasets are stored as file + mapping, never as numbers; results exactly as they
// were calculated, with a checksum, so a value changed outside the app is not shown as a calculated one.
import { digestOf, libraryOf } from './workflow.mjs';
import { KINDS } from './columns.mjs';
import { readStored } from './datasets.mjs';
import { workflow } from './registry.mjs';
import { isMap } from './fieldmap.mjs';
import { isScene } from './scene.mjs';

export const suiteState = p => [p.datasets, p.forms, p.results.map(r => [r.id, r.computedAt, r.kept, r.label])];
export const saveSuite = p => ({ datasets: p.datasets, forms: p.forms, results: p.results });
export async function openSuite(d, files, notes, check) {
  const isText = v => typeof v === 'string', obj = v => v && typeof v === 'object' && !Array.isArray(v), texts = v => Array.isArray(v) && v.every(isText);
  const before = (d.datasets || []).map(x => x.byLabel), datasets = (d.datasets || []).map(x => {
    const file = files.find(f => f.id === x.fileId), K = KINDS[x.kind];
    check(file && K && isText(x.name) && Number.isInteger(x.slot) && x.slot >= 0 && obj(x.mapping) && x.mapping.kind === x.kind && obj(x.mapping.cols) && Array.isArray(x.mapping.ack) && obj(x.meta) && obj(x.techs) && Array.isArray(x.exclude) && x.exclude.every(Number.isInteger), 'a dataset is incomplete');
    let r = null; try { r = readStored(file, x, notes); } catch { /* reported below */ }
    check(r, `the mapping of "${x.name}" cannot be applied to its file`);
    return x;
  });
  if (datasets.some((x, i) => x.byLabel && !before[i])) notes.push('A draft of the Excel import could read other rows of the sheet for these datasets: export their data again.');
  const results = [];
  for (const r of d.results || []) {
    check(obj(r.inputs) && Array.isArray(r.inputs.datasets) && isText(r.workflow) && isText(r.title) && isText(r.tool) && Number.isFinite(Date.parse(r.computedAt)) && Array.isArray(r.values) && Array.isArray(r.figures) && texts(r.warnings) && texts(r.methods) && (r.limit === undefined || isText(r.limit))
      && Array.isArray(r.tables) && r.tables.every(t => isText(t.title) && texts(t.columns) && Array.isArray(t.rows) && t.rows.every(Array.isArray)) && r.figures.every(f => isText(f.title) && Array.isArray(f.panels) && f.panels.every(p => Array.isArray(p.series) && p.series.every(s => Array.isArray(s.x) && Array.isArray(s.y) && s.x.length === s.y.length))) && (r.maps === undefined || (Array.isArray(r.maps) && r.maps.every(isMap))) && (r.scenes === undefined || (Array.isArray(r.scenes) && r.scenes.length > 0 && r.scenes.every(isScene))), 'a result cannot be read');
    check(await digestOf(r) === r.digest, `the result "${r.title}" was changed outside the app`);
    if (!workflow(r.workflow)) notes.push(`The result "${r.title}" belongs to a calculation this version does not have. It is shown as saved.`);
    results.push(r);
  }
  if (results.some(r => r.inputs.library !== libraryOf(workflow(r.workflow)))) notes.push('Some technique results were calculated with another version of the scientific tools. They are shown as saved and marked out of date.');
  const forms = obj(d.forms) ? d.forms : {};
  // results that do not say that their rows were read by the label are out of date by their signature; nothing is calculated here
  const doubt = results.filter(r => r.inputs.datasets.some(s => !s.byLabel && datasets.find(x => x.id === s.id)?.byLabel)).map(r => `"${r.title}"${r.kept ? ` (${r.label || 'kept'})` : ''}`);
  if (doubt.length) notes.push(`These results may come from other rows of the sheet than their datasets hold now: ${doubt.join(', ')}. They are shown as saved and marked out of date. Calculate them again.`);
  return { datasets, forms, results };
}
