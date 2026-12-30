// Data and results as sheets of a workbook (or CSV files). A data sheet starts with the column names and can be imported
// again: working units, signs as used, every stored digit. Rows that calculations do not use keep their cells as text in
// the last column, so that they cannot come back as measured values. The sheet "Provenance" names the source of each sheet.
import { exportSheets } from '../../lib/kpa_instrument_io.mjs';
import { originalCells } from '../project.mjs';
import { REASONS, decodeBytes, review } from '../importer.mjs';
import { csvText, letters } from './cells.mjs';
import { dataOf, fileOf, datasetsFor } from '../suite/datasets.mjs';
import { KINDS } from '../suite/columns.mjs';
import { workflow } from '../suite/registry.mjs';
import { isStale } from '../suite/workflow.mjs';
import { resultRowsOf } from '../suite/output.mjs';
import { resultRows, resultsOf, seriesRows } from '../results.mjs';
import { APP_VERSION, LIBRARY_COMMIT, LIBRARY_PINS } from '../version.mjs';
import { MPR_WARNING } from '../mpr.mjs';

export const FORMATS = { book: 'One Excel workbook, one sheet for each dataset', files: 'One Excel workbook for each dataset (zip)', csv: 'CSV files, decimal points (zip)', csvfr: 'CSV files, 1,5 and ; (zip)' };
export const MAX_ROWS = 1048576;
/* tools of another Library commit; the table of results names the commit of each result */
const PINNED = Object.entries(LIBRARY_PINS).map(([f, v]) => `${f.split('/').pop()}: ${v.commit}`);
const keep = v => v, NOT_USED = 'Not used: cells of the file';
/* a sheet name Excel accepts and that is safe as a file name; unique within `taken` */
export function sheetName(name, taken) {
  const b = String(name).replace(/[\u0000-\u001f[\]:*?/\\<>|"]+/g, '_').replace(/^[\s'.]+|[\s'.]+$/g, '').slice(0, 31).trim() || 'Sheet', base = /^history$/i.test(b) ? `${b}_` : b;
  let x = base;
  for (let k = 2; taken.has(x.toLowerCase()); k++) x = `${base.slice(0, 30 - String(k).length)}~${k}`;
  taken.add(x.toLowerCase());
  return x;
}
/* the column name of a role, such that an import finds the role and the unit by itself */
const NAMES = { t: 'Time', E: 'Potential', V: 'Voltage', I: 'Current', M: 'Load', u: 'Displacement', soc: 'SOC', sig: 'Uncertainty', cycle: 'Cycle number' };
const LOAD = { P: 'kPa', F: 'N', S: '%', D: 'µm', A: 'V' }, UNIT = { time: 's', volt: 'V', length: 'm', soc: 'fraction', count: '' };
export function columnName(kind, role, basis) {
  const { q } = KINDS[kind].roles[role], name = (kind === 'piezo' && role === 'u' ? 'Displacement beside the load' : NAMES[role]) || (q === 'current' ? 'Current' : 'Voltage'), unit = q === 'current' ? basis : q === 'load' ? LOAD[basis] : UNIT[q];
  return unit ? `${name} (${unit})` : name;
}
const joined = cells => (cells || []).join(' | ').slice(0, 32000);

/* one spectrum: f in Hz, Re and Im in ohm, Im with its own sign */
function spectrumSheet(p, x) {
  const orig = originalCells(p, x.importId).cells, cyc = x.cycle !== null;
  return [['freq/Hz', 'Re(Z)/Ohm', 'Im(Z)/Ohm', ...(cyc ? ['cycle number'] : []), 'Row in the file', 'State', NOT_USED],
    ...x.rows.map(r => { const ok = r.status === 'ok'; return [...(ok ? [r.f, r.re, r.im] : [null, null, null]), ...(cyc ? [ok ? r.cycle : null] : []), r.line, ok ? 'used' : REASONS[r.reason], ok ? null : joined(orig.get(r.line))]; })];
}
function datasetSheet(p, d) {
  const r = dataOf(p, d), roles = Object.keys(r.cols), out = new Set(d.exclude), cells = new Map(r.table.records.map(q => [q.line, q.cells]));
  return [[...roles.map(q => columnName(d.kind, q, r.basis[q])), 'Row in the file', 'State', NOT_USED],
    ...r.line.map((l, i) => { const why = r.reason[i] ? REASONS[r.reason[i]] : out.has(l) ? 'left out by the user' : null; return [...roles.map(q => (why ? null : r.cols[q][i])), l, why || 'used', why ? joined(cells.get(l)) : null]; })];
}

/* where a sheet comes from */
export const SOURCE_HEAD = ['Sheet', 'Name', 'Kind of data', 'File', 'File SHA-256', 'Origin', 'Sheet in the file', 'Column names in row', 'Columns: used as = name in the file, unit in the file', 'Choices confirmed by the user', 'Rows used', 'Rows not usable', 'Rows left out by the user', 'Stated by the user'];
/* names of columns can occur twice: the letter or number tells them apart */
const place = (header, col, sheet) => `${header[col] ? `${header[col]} ` : ''}[column ${sheet === undefined ? col + 1 : letters(col)}]`;
/* what the user ticked, in words, and what the file asks now but was never ticked (a project of an earlier version) */
const consent = list => [...list.filter(c => c.done).map(c => `confirmed: ${c.said || c.text}`), ...list.filter(c => !c.done).map(c => `NOT CONFIRMED: ${c.said || c.text}`)].join('; ') || null;
const origin = (f, warnings) => ({ file: warnings.includes(MPR_WARNING) ? 'binary .mpr file read by this app; this kind of file has not been compared with an EC-Lab text export' : 'file', paste: 'pasted text', demo: 'SYNTHETIC demo data, not a measurement' })[f.source] || f.source;
export function spectrumSource(p, x, sheet) {
  const imp = p.imports.find(i => i.id === x.importId), f = p.files.find(q => q.id === imp.fileId), s = imp.settings, h = originalCells(p, imp.id).header, asked = review(decodeBytes(f.name, f.bytes, s.sheet), s).confirms, ok = x.rows.filter(r => r.status === 'ok').length;
  const cols = [['frequency', s.f], ['Re(Z)', s.re], ['Im(Z)', s.im], ['cycle number', s.cycle]].filter(([, c]) => c.col !== null).map(([n, c]) => `${n} = ${place(h, c.col, s.sheet)}${c.unit ? `, ${c.unit}` : ''}${c.sign === 'neg' ? ' (holds −Im(Z); sign changed)' : ''}`);
  return [sheet, x.name, 'EIS spectrum', f.name, f.sha256, origin(f, x.warnings), s.sheet ?? null, s.headerLine, cols.join('; '), consent(asked), ok, x.rows.length - ok, 0, [x.group && `series ${x.group}`, x.temp?.value && `temperature ${x.temp.value} ${x.temp.unit}`].filter(Boolean).join('; ') || null];
}
export function datasetSource(p, d, sheet) {
  const f = fileOf(p, d), r = dataOf(p, d), m = d.mapping, out = r.line.filter((l, i) => !r.reason[i] && d.exclude.includes(l)).length;
  const cols = Object.keys(r.cols).map(q => `${KINDS[d.kind].roles[q].label} = ${place(r.table.header, m.cols[q].col, m.sheet)}${m.cols[q].unit ? `, ${m.cols[q].unit}` : ''}${m.cols[q].flip ? ' (sign reversed by the user)' : ''}`);
  return [sheet, d.name, KINDS[d.kind].name, f.name, f.sha256, origin(f, r.warnings), m.sheet ?? null, m.headerLine, [...cols, ...(m.group ? [`only rows with ${place(r.table.header, m.group.col, m.sheet)} = ${m.group.value}`] : [])].join('; '), consent(r.confirms), r.n.ok - out, r.n.bad, out, Object.entries(d.meta).filter(([, v]) => String(v ?? '') !== '').map(([k, v]) => `${k} = ${v}`).join('; ') || null];
}

/* tech: 'eis', the id of a technique, or null for the whole project; only: ticked data only.
   -> {sheets: [{name, rows}], data, results, contents}; throws when a sheet does not fit into Excel.
   contents names what the sheets hold, for the user to read before saving: data: names, results: [{what, n, of: names,
   apart: names of those the choice `only` leaves out of the data but whose results are written all the same,
   gone: names of those that are no longer in the project}] */
export function collect(p, { tech = null, only = false, data = true, results = true, now = new Date() } = {}) {
  const taken = new Set(['provenance']), sheets = [], sources = [], made = [], eis = tech === null || tech === 'eis';
  const add = (name, rows, extra = {}) => { if (rows.length > MAX_ROWS) throw new Error(`"${name}" has ${rows.length} rows; an Excel sheet holds ${MAX_ROWS}.`); const s = { name: sheetName(name, taken), rows, freeze: 1, boldRows: [0], ...extra }; sheets.push(s); return s.name; };
  const spectra = eis ? p.spectra.filter(x => !only || x.visible) : [], sets = tech === 'eis' ? [] : (tech === null ? p.datasets : datasetsFor(p, tech)).filter(d => !only || (tech === null ? Object.values(d.techs).some(Boolean) : d.techs[tech]));
  if (data) {
    for (const x of spectra) sources.push(spectrumSource(p, x, add(x.name, spectrumSheet(p, x))));
    for (const d of sets) sources.push(datasetSource(p, d, add(d.name, datasetSheet(p, d))));
  }
  const nData = sheets.length;
  if (results) {
    if (eis && p.spectra.some(x => resultsOf(p, x).length)) add('EIS results', resultRows(p, keep));
    if (eis && p.series.some(o => o.result)) add('EIS temperature series', seriesRows(p, keep));
    for (const r of p.results) { const wf = workflow(r.workflow); if (tech === null || r.tech === tech) made.push([null, r.title, r.tool, r.inputs.library, r.app, r.computedAt, add(`${r.title}${r.kept ? ` ${r.label || 'kept'}` : ''}`, resultRowsOf(r, isStale(p, wf, r), keep), { freeze: 0 })]); }
    for (const m of made) m[0] = m.pop();
  }
  const nResults = sheets.length - nData;
  if (sheets.length) sheets.push({ name: 'Provenance', rows: [['KPA Electrochemistry', APP_VERSION], ['KPA Library commit', LIBRARY_COMMIT, ...PINNED], ['Project', p.name], ['Written (UTC)', now.toISOString()], ['Data sheets', 'Working units and signs as used by the calculations. Numbers are not rounded. No cell holds a formula; in CSV files an apostrophe stands in front of text that a spreadsheet could run as one.'], [], SOURCE_HEAD, ...sources, ...(made.length ? [[], ['Sheet', 'Result', 'Tool', 'KPA Library commit of the tool', 'App', 'Calculated (UTC)'], ...made] : [])], boldRows: [6] });
  const lives = id => p.spectra.some(x => x.id === id) || p.datasets.some(x => x.id === id), inData = new Set([...spectra, ...sets].map(x => x.id)), held = [], hold = (what, n, list) => { const q = [...new Map(list)]; held.push({ what, n, of: q.map(([, name]) => name), apart: only ? q.filter(([id]) => !inData.has(id) && lives(id)).map(([, name]) => name) : [], gone: q.filter(([id]) => !lives(id)).map(([, name]) => name) }); };
  if (results) {
    const nameOf = id => p.spectra.find(x => x.id === id)?.name ?? id, ids = eis ? p.spectra.flatMap(x => resultsOf(p, x).map(() => [x.id, x.name])) : [];
    if (ids.length) hold('EIS results', ids.length, ids);
    if (eis) for (const o of p.series.filter(q => q.result)) hold(`EIS temperature series ${o.group}`, 1, o.result.points.flatMap(q => q.members).map(id => [id, nameOf(id)]));
    // the names a result was saved with, as in its sheet; a circuit fit it was made from is named there too
    for (const r of p.results) if (tech === null || r.tech === tech) hold(`${r.title}${r.kept ? ` ${r.label || 'kept'}` : ''}`, 1, [...r.inputs.datasets.map(d => [d.id, r.names[d.id] || d.id]), ...(r.inputs.linked?.fit ? [[r.inputs.linked.fit.id, `${nameOf(r.inputs.linked.fit.id)} (EIS fit)`]] : [])]);
  }
  return { sheets, data: nData, results: nResults, contents: { data: data ? [...spectra, ...sets].map(x => x.name) : [], results: held } };
}
/* a result as one workbook sheet, for the button next to CSV */
export const bookOf = (sheets, stem) => exportSheets(sheets.map(s => ({ ...s, name: sheetName(s.name, new Set()) })), { fmt: 'book', stem });
export const safeStem = name => String(name).replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'export';
/* -> {name, data: Uint8Array}; everything is built before anything is saved. Cells of a workbook have a type, so text stays
   text there; a CSV file has no types, so text that looks like a formula gets an apostrophe */
export const exportFile = (sheets, fmt, stem) => exportSheets(/^csv/.test(fmt) ? sheets.map(s => ({ ...s, rows: s.rows.map(r => r.map(csvText)) })) : sheets, { fmt, stem: safeStem(stem) });
