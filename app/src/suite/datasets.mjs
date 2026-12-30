// Technique datasets of a project: a file, a mapping, and what the user states about the measurement. The numbers are read
// from the original bytes each time the project is opened; nothing derived from them is stored as data.
import { decodeBytes } from '../importer.mjs';
import { sha256, id, stem, pruneFiles } from '../project.mjs';
import { openSource, labelOf } from '../io/sources.mjs';
import { isSheetTick } from '../io/cells.mjs';
import { readColumns, groupsIn, curveOf, statedMeta, KINDS } from './columns.mjs';

const cache = new WeakMap();                                                  // dataset -> {key, data}
const texts = new WeakMap();                                                  // file -> its text, or one per sheet of a workbook
export const fileOf = (p, d) => p.files.find(f => f.id === d.fileId);
export const textOf = (f, sheet) => { if (!texts.has(f)) texts.set(f, new Map()); const m = texts.get(f); if (!m.has(sheet)) m.set(sheet, decodeBytes(f.name, f.bytes, sheet)); return m.get(sheet); };
export function dataOf(p, d) {
  const key = JSON.stringify(d.mapping), had = cache.get(d);
  if (had?.key === key) return had.data;
  const data = readColumns(textOf(fileOf(p, d), d.mapping.sheet), d.mapping);
  cache.set(d, { key, data });
  return data;
}
/* the mapping of a saved dataset, applied to its file; null when it does not fit. Projects of the first draft of the Excel
   import (#34, 40d8e45) may use values of formulas that nobody confirmed for that sheet, and name a curve as it was written in
   the cell. They open with a note, and the changed mapping puts the results made from them out of date.
   The drafts could also read other rows for a curve: 40d8e45 only the cells written alike, 91a09b7 the rows labelled "-" with
   every curve. byLabel says that the rows of this dataset were read by the label alone; it is set only where that makes a
   difference and is part of the signature, so results without it are out of date */
export function readStored(file, d, notes) {
  const m = d.mapping, text = textOf(file, m.sheet), saved = m.group?.value;
  if (m.sheet !== undefined && m.group?.value !== undefined && !groupsIn(text, m).includes(m.group.value)) m.group = { ...m.group, value: curveOf(m.group.value, m) };
  const r = readColumns(text, m), open = r.confirms.filter(c => !c.done);
  if (r.problems.length || !open.every(c => isSheetTick(c.id))) return null;
  if (open.length) { m.v = 2; notes.push(`${d.name}: check the mapping (Edit mapping…). ${open.map(c => c.text).join(' ')}`); }
  if (r.otherRows && !d.byLabel) {
    const count = `${r.n.ok + r.n.bad} row${r.n.ok + r.n.bad > 1 ? 's' : ''}`;
    d.byLabel = true;
    notes.push(`${d.name}: uses the ${count} with ${r.table.header[m.group.col]} = ${m.group.value}${saved === m.group.value ? '' : ', however the value is written. If another dataset has this label, both hold the same rows'}.`);
  }
  return r;
}
const freeSlot = p => { const used = p.datasets.map(x => x.slot); let k = 0; while (used.includes(k)) k++; return k; };

/* read a file as one dataset, or as one per value of the grouping column */
export async function addDatasets(p, { name, bytes, source, mapping, tech, meta = {} }) {
  await openSource(name, bytes);
  const text = decodeBytes(name, bytes, mapping.sheet), all = readColumns(text, mapping), label = mapping.sheet === undefined ? stem(name) : `${stem(name)} › ${mapping.sheet}`;
  if (!all.ready) throw new Error(`${labelOf({ name, sheet: mapping.sheet })}: ${[...all.problems, ...all.confirms.filter(c => !c.done)].map(x => x.text).join(' ')}`);
  const hash = await sha256(bytes);
  let file = p.files.find(f => f.sha256 === hash && f.name === name);
  if (!file) p.files.push(file = { id: id(p, 'F'), name, source, sha256: hash, bytes });
  const values = mapping.group ? groupsIn(text, mapping) : [undefined];
  return values.map(value => {
    const m = structuredClone(mapping);
    if (value !== undefined) m.group.value = value;
    const d = { id: id(p, 'D'), fileId: file.id, name: value === undefined ? label : `${label} (${all.table.header[m.group.col]} ${value})`, kind: m.kind, mapping: m, meta: {}, exclude: [], techs: { [tech]: true }, slot: freeSlot(p) };
    d.meta = { ...statedMeta(name, text, m).meta, ...(value === undefined ? meta : Object.fromEntries(Object.entries(meta).filter(([k]) => k !== 'rate' && k !== 'soc'))) };
    p.datasets.push(d);
    if (dataOf(p, d).otherRows) d.byLabel = true;
    return d;
  });
}
export function remap(p, d, mapping) {
  const r = readColumns(textOf(fileOf(p, d), mapping.sheet), mapping);
  if (!r.ready) throw new Error('The mapping is not complete.');
  if (mapping.kind !== d.mapping.kind || mapping.headerLine !== d.mapping.headerLine) d.exclude = [];
  d.mapping = structuredClone(mapping); d.kind = mapping.kind; if (r.otherRows) d.byLabel = true;
}
export function removeDataset(p, ident) { p.datasets = p.datasets.filter(d => d.id !== ident); pruneFiles(p); }
export const datasetsFor = (p, tech) => p.datasets.filter(d => Object.hasOwn(d.techs, tech));

/* what a calculation gets: plain arrays with the unusable and the left-out rows as NaN, and the line of every row */
export function payload(p, d) {
  const r = dataOf(p, d), out = new Set(d.exclude), cols = {};
  for (const [k, v] of Object.entries(r.cols)) cols[k] = Array.from(v, (x, i) => (out.size && out.has(r.line[i]) ? NaN : x));
  const f = fileOf(p, d), columns = Object.fromEntries(Object.keys(r.cols).map(k => { const c = d.mapping.cols[k]; return [k, { header: r.table.header[c.col], unit: c.unit || '', flip: !!c.flip }]; }));
  return { id: d.id, source: { file: f.name, sha256: f.sha256, curve: d.mapping.group?.value ?? null, columns }, name: d.name, slot: d.slot, kind: d.kind, meta: structuredClone(d.meta), basis: r.basis, cols, line: r.line, dropped: r.n.bad, excluded: d.exclude.length };
}
/* what identifies the data of a dataset in a stored result */
export const signature = (p, d, metaKeys) => ({ id: d.id, sha256: fileOf(p, d).sha256, mapping: { ...d.mapping, ack: undefined }, exclude: [...d.exclude].sort((a, b) => a - b), meta: Object.fromEntries((metaKeys || Object.keys(d.meta)).filter(k => String(d.meta[k] ?? '') !== '').sort().map(k => [k, d.meta[k]])), ...(d.byLabel ? { byLabel: true } : {}) });
export { KINDS };
