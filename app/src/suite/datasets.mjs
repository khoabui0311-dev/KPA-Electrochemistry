// Technique datasets of a project: a file, a mapping, and what the user states about the measurement. The numbers are read
// from the original bytes each time the project is opened; nothing derived from them is stored as data.
import { decodeBytes } from '../importer.mjs';
import { sha256, id, stem, pruneFiles } from '../project.mjs';
import { readColumns, groupsIn, statedMeta, KINDS } from './columns.mjs';

const cache = new WeakMap();                                                  // dataset -> {key, data}
const texts = new WeakMap();                                                  // file -> text
export const fileOf = (p, d) => p.files.find(f => f.id === d.fileId);
export const textOf = f => { if (!texts.has(f)) texts.set(f, decodeBytes(f.name, f.bytes)); return texts.get(f); };
export function dataOf(p, d) {
  const key = JSON.stringify(d.mapping), had = cache.get(d);
  if (had?.key === key) return had.data;
  const data = readColumns(textOf(fileOf(p, d)), d.mapping);
  cache.set(d, { key, data });
  return data;
}
const freeSlot = p => { const used = p.datasets.map(x => x.slot); let k = 0; while (used.includes(k)) k++; return k; };

/* read a file as one dataset, or as one per value of the grouping column */
export async function addDatasets(p, { name, bytes, source, mapping, tech, meta = {} }) {
  const text = decodeBytes(name, bytes), all = readColumns(text, mapping);
  if (!all.ready) throw new Error(`${name}: ${[...all.problems, ...all.confirms.filter(c => !c.done)].map(x => x.text).join(' ')}`);
  const hash = await sha256(bytes);
  let file = p.files.find(f => f.sha256 === hash && f.name === name);
  if (!file) p.files.push(file = { id: id(p, 'F'), name, source, sha256: hash, bytes });
  const values = mapping.group ? groupsIn(text, mapping) : [undefined];
  return values.map(value => {
    const m = structuredClone(mapping);
    if (value !== undefined) m.group.value = value;
    const d = { id: id(p, 'D'), fileId: file.id, name: value === undefined ? stem(name) : `${stem(name)} (${all.table.header[m.group.col]} ${value})`, kind: m.kind, mapping: m, meta: {}, exclude: [], techs: { [tech]: true }, slot: freeSlot(p) };
    d.meta = { ...statedMeta(name, text, m).meta, ...(value === undefined ? meta : Object.fromEntries(Object.entries(meta).filter(([k]) => k !== 'rate' && k !== 'soc'))) };
    p.datasets.push(d);
    return d;
  });
}
export function remap(p, d, mapping) {
  const r = readColumns(textOf(fileOf(p, d)), mapping);
  if (!r.ready) throw new Error('The mapping is not complete.');
  if (mapping.kind !== d.mapping.kind || mapping.headerLine !== d.mapping.headerLine) d.exclude = [];
  d.mapping = structuredClone(mapping); d.kind = mapping.kind;
}
export function removeDataset(p, ident) { p.datasets = p.datasets.filter(d => d.id !== ident); pruneFiles(p); }
export const datasetsFor = (p, tech) => p.datasets.filter(d => Object.hasOwn(d.techs, tech));

/* what a calculation gets: plain arrays with the unusable and the left-out rows as NaN, and the line of every row */
export function payload(p, d) {
  const r = dataOf(p, d), out = new Set(d.exclude), cols = {};
  for (const [k, v] of Object.entries(r.cols)) cols[k] = Array.from(v, (x, i) => (out.size && out.has(r.line[i]) ? NaN : x));
  return { id: d.id, name: d.name, slot: d.slot, kind: d.kind, meta: structuredClone(d.meta), basis: r.basis, cols, line: r.line, dropped: r.n.bad, excluded: d.exclude.length };
}
/* what identifies the data of a dataset in a stored result */
export const signature = (p, d, metaKeys) => ({ id: d.id, sha256: fileOf(p, d).sha256, mapping: { ...d.mapping, ack: undefined }, exclude: [...d.exclude].sort((a, b) => a - b), meta: Object.fromEntries((metaKeys || Object.keys(d.meta)).filter(k => String(d.meta[k] ?? '') !== '').sort().map(k => [k, d.meta[k]])) });
export { KINDS };
