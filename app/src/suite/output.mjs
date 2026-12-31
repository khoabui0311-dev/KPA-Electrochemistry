// Results as files: one CSV or JSON record with everything a result was made from, and its figures in the shared renderer.
import { toCsv } from '../../lib/kpa_instrument_io.mjs';
import { csvGuard } from '../io/cells.mjs';
import { finishFigure, checkOptions } from '../export_figure.mjs';
import { parseNum } from './workflow.mjs';

/* a list of numbers starts with a sign without being a formula */
const numbers = s => s.trim().split(/[;\s]+/).every(q => Number.isFinite(parseNum(q).v));
const text = v => (typeof v === 'string' && numbers(v) ? v : csvGuard(v));
/* settings are stored as typed; a typed number is written as a number */
const setting = v => { const n = typeof v === 'string' ? parseNum(v).v : v; return Number.isFinite(n) ? n : say(v); };
const say = v => (v === null || v === undefined || v === '' ? 'not given' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export function resultRowsOf(r, stale, cell = text) {
  const sheets = r.inputs.datasets.some(d => d.mapping?.sheet !== undefined), files = r.inputs.datasets.map(d => [r.names[d.id] || d.id, d.sha256, Object.entries(d.meta).map(([k, v]) => `${k} = ${v}`).join('; '), d.exclude.length ? `left-out lines: ${d.exclude.join(' ')}` : '', ...(sheets ? [d.mapping?.sheet ?? ''] : [])]);
  const L = [['Result', r.title], ['Status', stale ? 'OUT OF DATE' : r.warnings.length ? 'check the warnings' : 'current'], ['Kind of data', 'calculated from the listed datasets'], ['Qualification', 'exploratory: this software version is not qualified against real instrument data'],
    ['Tool', r.tool], ['KPA Library commit', r.inputs.library], ...(r.inputs.libraryFile ? [['Library file', r.inputs.libraryFile.file], ['Git hash of the file', r.inputs.libraryFile.blob]] : []), ['App', r.app], ['Calculated (UTC)', r.computedAt], [], ['Dataset', 'File SHA-256', 'Stated by the user', 'Left out', ...(sheets ? ['Excel sheet'] : [])], ...files, [], ['Setting', 'Value'], ...Object.entries(r.inputs.params).map(([k, v]) => [k, setting(v)])];
  if (r.warnings.length) L.push([], ...r.warnings.map(w => ['Warning', w]));
  if (r.methods.length) L.push([], ...r.methods.map(w => ['Method', w]));
  if (r.values.length) L.push([], ['Quantity', 'Value', 'Standard error', 'Unit', 'Remark', 'Of'], ...r.values.map(v => [v.name, v.value, v.se, v.unit, v.note, v.of]));
  for (const t of r.tables) L.push([], [t.title], ...(t.note ? [[t.note]] : []), t.columns, ...t.rows);
  return L.map(l => l.map(c => cell(c ?? null)));
}
export const resultCsv = (r, stale, sep = ',') => toCsv({ rows: resultRowsOf(r, stale) }, sep);
export const resultRecord = (r, stale) => JSON.stringify({ format: 'kpa-electrochemistry-result', status: stale ? 'out of date' : 'current', ...r }, null, 1);

/* a stored figure -> panels of the shared renderer. A series without a line always has markers: results of earlier versions
   held the peaks of a CV without either, so they were never drawn */
/* the draft of 1.2 (ux.2) thinned interrupted lines without their gaps: such a saved line is one zigzag through all cycles and is not drawn */
const joined = s => s.gaps && !s.whole && s.y.length > 1000 && s.y.filter(v => v === null).length < s.y.length / 10;
export const panelsOf = f => f.panels.map(p => ({ x: { ...p.x }, y: { ...p.y }, zero: p.zero, series: p.series.map((s, i) => { const calc = s.kind !== 'measured';
  return { id: `s${i}`, name: `${s.name}${joined(s) ? ' (not drawn: saved without its gaps, calculate again)' : ''}`, slot: s.slot, line: s.line ?? true, markers: s.markers ?? (s.line === false || (!calc && s.x.length <= 200)), ...(calc && s.line !== false ? { dash: s.dash ?? null } : s.dash ? { dash: s.dash } : {}), ...(s.color ? { color: s.color } : {}), ...(s.open ? { open: true } : {}), ...(calc && s.line === false && s.x.length > 100 ? { plain: true } : {}), points: joined(s) ? [] : s.x.map((x, k) => ({ x, y: s.y[k], rowId: s.row ? s.row[k] : undefined, ...(s.err ? { err: s.err[k] } : {}), ...(s.open ? { open: true } : {}), ...(s.gaps && k && s.y[k - 1] === null ? { breakBefore: true } : {}) })).filter(q => q.x !== null && q.y !== null) }; }) }));

/* figures: [{title, panels, result?, stale?, sources?}] -> what the export dialog needs */
export function figureSource(figures) {
  return { figures: Object.fromEntries(figures.map((f, i) => [`r${i}`, f.name])), panels: k => figures[+k.slice(1)].figure.panels.length, help: 'Figures of the open technique.',
    build(o) {
      const f = figures[+o.kind.slice(1)], { errors } = checkOptions(o);
      if (errors.length) return { errors };
      const r = f.result, notes = [];
      if (r) { if (f.stale) notes.push('This result is OUT OF DATE.'); notes.push(...r.warnings); if (r.thinned) notes.push('Long curves are drawn with the lowest and highest point of each stretch.'); }
      const info = { notes, title: f.name, sources: r ? r.inputs.datasets.map(d => ({ dataset: r.names[d.id], sha256: d.sha256, ...(d.mapping?.sheet === undefined ? {} : { sheet: d.mapping.sheet }), stated: d.meta })) : f.sources, about: r ? { scienceTools: `KPA Library ${r.inputs.library}`, tool: r.tool, workflow: r.workflow, parameters: r.inputs.params, methods: r.methods, calculated: r.computedAt } : { data: 'measured values as read from the files' } };
      const panels = panelsOf(f.figure);
      if (!panels.some(p => p.series.some(s => s.points.length))) return { errors: ['There is nothing to draw.'] };
      return finishFigure(panels, o, info);
    } };
}
