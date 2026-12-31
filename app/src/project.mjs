// The project: imported files (original bytes), how each was read, and the spectra. Raw values are never changed here;
// a new mapping reads the original bytes again.
import { decodeBytes, readTable, review, spectrumLabel } from './importer.mjs';
import { newAnalysis } from './analysis.mjs';
import { newFit } from './fit.mjs';
import { newTemp, pruneSeries } from './series.mjs';
import { openSource } from './io/sources.mjs';

export const newProject = () => ({ name: 'Untitled', nextId: 1, files: [], imports: [], spectra: [], series: [], doubts: {}, datasets: [], forms: {}, results: [], retired: { datasets: [], results: [] } });

export const id = (p, prefix) => `${prefix}${p.nextId++}`;
export async function sha256(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const readImport = (file, settings) => {
  const r = review(decodeBytes(file.name, file.bytes, settings.sheet), settings);
  if (!r.ready) throw new Error([...r.problems, ...r.confirms.filter(c => !c.done)].map(x => x.text).join(' '));
  return r;
};
export const stem = name => name.replace(/\.(mpt|mpr|csv|txt|tsv|dat|xlsx|xlsm)$/i, '');
const autoName = (file, sp, many, sheet) => { const base = sheet === undefined ? stem(file.name) : `${stem(file.name)} › ${sheet}`; return many ? `${base} (${spectrumLabel(sp)})` : base; };

/* the original cells of an import, read again from the original bytes: {header, cells: Map line -> cells} */
export function originalCells(p, importId) {
  const imp = p.imports.find(i => i.id === importId), file = p.files.find(f => f.id === imp.fileId);
  const t = readTable(decodeBytes(file.name, file.bytes, imp.settings.sheet), imp.settings);
  return { header: t.header, cells: new Map(t.records.map(r => [r.line, r.cells])) };
}

/* Add a file read with `settings`. source: 'file' | 'paste' | 'demo'. Returns the new spectra. */
export async function addImport(p, { name, bytes, source, settings }) {
  await openSource(name, bytes);
  const hash = await sha256(bytes);
  let file = p.files.find(f => f.sha256 === hash && f.name === name);
  const r = readImport(file || { name, bytes }, settings);
  if (!file) p.files.push(file = { id: id(p, 'F'), name, source, sha256: hash, bytes });
  const imp = { id: id(p, 'I'), fileId: file.id, settings: structuredClone(settings), meta: r.table.meta, blankLines: r.nBlank };
  p.imports.push(imp);
  return r.spectra.map(sp => makeSpectrum(p, file, imp, sp, r.spectra.length > 1));
}
/* create a spectrum and add it to the project */
function makeSpectrum(p, file, imp, sp, many) {
  const used = p.spectra.map(x => x.slot);
  let slot = 0;
  while (used.includes(slot)) slot++;                        // a colour stays with its spectrum
  const out = { id: id(p, 'S'), importId: imp.id, name: autoName(file, sp, many, imp.settings.sheet), renamed: false, cycle: sp.cycle, sweep: sp.sweep, rows: sp.rows, warnings: sp.warnings, visible: true, slot, analysis: newAnalysis(), result: null, fit: newFit(), fitResult: null, fitSigma: null, group: '', temp: newTemp() };
  p.spectra.push(out);
  return out;
}

/* What a new mapping does to the existing spectra: [{old, next}] pairs, plus those that disappear. */
export function planRemap(p, importId, settings) {
  const imp = p.imports.find(i => i.id === importId), file = p.files.find(f => f.id === imp.fileId);
  const r = readImport(file, settings), old = p.spectra.filter(s => s.importId === importId);
  const pairs = r.spectra.map(next => ({ next, old: old.find(o => o.cycle === next.cycle && o.sweep === next.sweep) || null }));
  const free = old.filter(o => !pairs.some(x => x.old === o));
  if (pairs.length && !pairs.some(x => x.old) && free.length) pairs[0].old = free.shift();
  return { imp, file, r, pairs, removed: free };
}
export function applyRemap(p, { imp, file, r, pairs, removed }, settings) {
  const at = p.spectra.findIndex(s => s.importId === imp.id), many = r.spectra.length > 1;
  Object.assign(imp, { settings: structuredClone(settings), meta: r.table.meta, blankLines: r.nBlank });
  p.spectra = p.spectra.filter(s => s.importId !== imp.id || pairs.some(x => x.old === s));
  const list = [];
  for (const { old, next } of pairs) {
    if (old) list.push(Object.assign(old, { cycle: next.cycle, sweep: next.sweep, rows: next.rows, warnings: next.warnings }, old.renamed ? {} : { name: autoName(file, next, many, imp.settings.sheet) }));
    else list.push(makeSpectrum(p, file, imp, next, many));
  }
  const rest = p.spectra.filter(s => s.importId !== imp.id);
  p.spectra = [...rest.slice(0, at), ...list, ...rest.slice(at)];
  return removed;
}
export const pruneFiles = p => { p.files = p.files.filter(f => p.imports.some(i => i.fileId === f.id) || [...p.datasets, ...p.retired.datasets].some(d => d.fileId === f.id)); };
/* Remove spectra; a file whose spectra are all gone leaves the project too. */
export function removeSpectra(p, ids) {
  p.spectra = p.spectra.filter(s => !ids.includes(s.id));
  p.imports = p.imports.filter(i => p.spectra.some(s => s.importId === i.id));
  pruneFiles(p);
  pruneSeries(p);
}
