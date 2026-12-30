// Results as files: one CSV or JSON record with everything a result was made from, and its figures in the shared renderer.
import { toCsv } from '../../lib/kpa_instrument_io.mjs';
import { csvGuard } from '../io/cells.mjs';
import { finishFigure, checkOptions, provenance, FONTS } from '../export_figure.mjs';
import { drawMap, mapRows, stretch } from './fieldmap.mjs';
import { parseNum } from './workflow.mjs';
import { asShown, limitName, NOT_RESOLVED } from './simulation.mjs';
import { NATURE, natureOf } from './nature.mjs';

/* a list of numbers starts with a sign without being a formula */
const numbers = s => s.trim().split(/[;\s]+/).every(q => Number.isFinite(parseNum(q).v));
const text = v => (typeof v === 'string' && numbers(v) ? v : csvGuard(v));
/* settings are stored as typed; a typed number is written as a number */
const setting = v => { const n = typeof v === 'string' ? parseNum(v).v : v; return Number.isFinite(n) ? n : say(v); };
const say = v => (v === null || v === undefined || v === '' ? 'not given' : typeof v === 'object' ? JSON.stringify(v) : String(v));
/* results of 1.1.0-rc.8+piezo-eis.1 name one commit under Tool and another as Library commit; the record stays as it was saved */
const twoCommits = r => { const m = String(r.tool).match(/KPA Library ([0-9a-f]{7,40})/); return m && r.inputs.library && !r.inputs.library.startsWith(m[1]) ? `This saved result names two Library commits. The tool that calculated it is in ${m[1]} (see Tool), not in ${r.inputs.library.slice(0, 7)}.` : null; };
export function resultRowsOf(stored, stale, cell = text) {
  const r = asShown(stored), kind = natureOf({ id: r.workflow, tech: r.tech, compares: r.workflow === 'sim-score' });
  const sheets = r.inputs.datasets.some(d => d.mapping?.sheet !== undefined), files = r.inputs.datasets.map(d => [r.names[d.id] || d.id, d.sha256, Object.entries(d.meta).map(([k, v]) => `${k} = ${v}`).join('; '), d.exclude.length ? `left-out lines: ${d.exclude.join(' ')}` : '', ...(sheets ? [d.mapping?.sheet ?? ''] : [])]);
  const L = [['Result', r.title], ['Status', stale ? 'OUT OF DATE' : r.warnings.length ? 'check the warnings' : 'current'], ['Kind of data', r.simulated ? 'SIMULATED (model prediction, not a measurement)' : 'calculated from the listed datasets'], ...(kind ? [['Kind of result', `${NATURE[kind][0]}: ${NATURE[kind][1]}`]] : []), ['Qualification', 'exploratory: this software version is not qualified against real instrument data'], ...(r.limit ? [['Limit', r.workflow === 'pz-bv' ? 'j₀ NOT QUALIFIED: a limiting current was fitted. Do not report j₀, or a number derived from it' : 'VOLTAGE NOT RESOLVED: do not use it, or a number derived from it']] : []),
    ['Tool', r.tool], ['KPA Library commit', r.inputs.library], ...(r.inputs.libraryFile ? [['Library file', r.inputs.libraryFile.file], ['Git hash of the file', r.inputs.libraryFile.blob]] : []), ...(twoCommits(r) ? [['Remark', twoCommits(r)]] : []), ['App', r.app], ['Calculated (UTC)', r.computedAt], [], ['Dataset', 'File SHA-256', 'Stated by the user', 'Left out', ...(sheets ? ['Excel sheet'] : [])], ...files, [], ['Setting', 'Value'], ...Object.entries(r.inputs.params).map(([k, v]) => [k, setting(v)])];
  if (r.warnings.length) L.push([], ...r.warnings.map(w => ['Warning', w]));
  if (r.methods.length) L.push([], ...r.methods.map(w => ['Method', w]));
  if (r.values.length) L.push([], ['Quantity', 'Value', 'Standard error', 'Unit', 'Remark', 'Of'], ...r.values.map(v => [v.name, v.value, v.se, v.unit, v.note, v.of]));
  for (const t of r.tables) L.push([], [t.title], ...(t.note ? [[t.note]] : []), t.columns, ...t.rows);
  for (const m of r.maps || []) L.push([], ...mapRows(m));
  return L.map(l => l.map(c => cell(c ?? null)));
}
export const resultCsv = (r, stale, sep = ',') => toCsv({ rows: resultRowsOf(r, stale) }, sep);
export const resultRecord = (stored, stale) => { const r = asShown(stored); return JSON.stringify({ format: 'kpa-electrochemistry-result', status: stale ? 'out of date' : 'current', ...(twoCommits(r) ? { remark: twoCommits(r) } : {}), ...r }, null, 1); };

const tag = { measured: '', fit: '', simulated: ' (simulated)' };
/* a stored figure -> panels of the shared renderer. A series without a line always has markers: results of earlier versions
   held the peaks of a CV without either, so they were never drawn */
/* the draft of 1.2 (ux.2) thinned interrupted lines without their gaps: such a saved line is one zigzag through all cycles and is not drawn */
const joined = s => s.gaps && !s.whole && s.y.length > 1000 && s.y.filter(v => v === null).length < s.y.length / 10;
export const panelsOf = f => f.panels.map(p => ({ x: { ...p.x }, y: { ...p.y }, zero: p.zero, series: p.series.map((s, i) => { const calc = s.kind !== 'measured';
  return { id: `s${i}`, name: `${s.name}${joined(s) ? ' (not drawn: saved without its gaps, calculate again)' : ''}${/simulat/i.test(s.name) ? '' : tag[s.kind] || ''}`, slot: s.slot, line: s.line ?? true, markers: s.markers ?? (s.line === false || (!calc && s.x.length <= 200)), ...(calc && s.line !== false ? { dash: s.dash ?? null } : s.dash ? { dash: s.dash } : {}), ...(s.color ? { color: s.color } : {}), ...(s.open ? { open: true } : {}), ...(calc && s.line === false && s.x.length > 100 ? { plain: true } : {}), points: joined(s) ? [] : s.x.map((x, k) => ({ x, y: s.y[k], rowId: s.row ? s.row[k] : undefined, ...(s.err ? { err: s.err[k] } : {}), ...(s.open ? { open: true } : {}), ...(s.gaps && k && s.y[k - 1] === null ? { breakBefore: true } : {}) })).filter(q => q.x !== null && q.y !== null) }; }) }));

/* a field map in the size and font of the export dialog; axis limits are not offered, a cut map would hide its scale */
function finishMap(m, o, info) {
  const pt = 96 / 72, mm = 96 / 25.4, opt = { w: o.widthMm * mm, h: o.heightMm * mm, size: o.fontPt * pt, line: o.linePt * pt, font: FONTS[o.font] || FONTS.Arial, xLabel: o.xLabel.trim(), yLabel: o.yLabel.trim(), outer: { width: `${o.widthMm}mm`, height: `${o.heightMm}mm` } }, k = stretch(m, opt);
  if (['xMin', 'xMax', 'yMin', 'yMax'].some(q => String(o[q] ?? '').trim())) info.notes.push('Own axis limits are not used for a field map.');
  if (k && Math.abs(k - 1) > 0.05) info.notes.push(`Not to scale: the vertical axis is drawn ${+k.toPrecision(2)} times ${k > 1 ? 'larger' : 'smaller'} than the horizontal one.`);
  info.notes.push(`Colour scale from ${m.scale.from}. One rectangle per cell of the solver.`);
  const metadata = provenance({ ...info, about: { ...info.about, map: { quantity: m.name, unit: m.unit, where: m.plane, time: m.time, step: m.step, load: m.load, voltage: m.voltage, mesh: m.mesh, scale: m.scale } } }), d = drawMap(m, { ...opt, metadata });
  return d.errors ? d : { svg: d.svg, width: o.widthMm, height: o.heightMm, notes: info.notes, metadata };
}
/* figures: [{title, panels, result?, stale?, sources?}] -> what the export dialog needs */
export function figureSource(figures) {
  return { figures: Object.fromEntries(figures.map((f, i) => [`r${i}`, f.name])), panels: k => figures[+k.slice(1)].figure?.panels.length ?? 1, help: 'Figures of the open technique.',
    build(o) {
      const f = figures[+o.kind.slice(1)], { errors } = checkOptions(o);
      if (errors.length) return { errors };
      const r = asShown(f.result), notes = [];
      if (r) { if (f.stale) notes.push('This result is OUT OF DATE.'); notes.push(...r.warnings); if (r.simulated) notes.push('Simulated: a model prediction, not a measurement.'); else { const kind = natureOf({ id: r.workflow, tech: r.tech }); if (kind) notes.push(`${NATURE[kind][0][0].toUpperCase()}${NATURE[kind][0].slice(1)}: ${NATURE[kind][1]}`); } if (r.thinned) notes.push('Long curves are drawn with the lowest and highest point of each stretch.'); }
      const info = { notes, title: f.name, sources: r ? r.inputs.datasets.map(d => ({ dataset: r.names[d.id], sha256: d.sha256, ...(d.mapping?.sheet === undefined ? {} : { sheet: d.mapping.sheet }), stated: d.meta })) : f.sources, about: r ? { scienceTools: `KPA Library ${r.inputs.library}`, tool: r.tool, workflow: r.workflow, simulated: !!r.simulated, ...(r.limit ? { limit: r.limit } : {}), parameters: r.inputs.params, methods: r.methods, calculated: r.computedAt } : { data: 'measured values as read from the files' } };
      if (f.map) return finishMap(r?.limit ? { ...f.map, limit: NOT_RESOLVED } : f.map, o, info);
      const panels = panelsOf(f.figure);
      if (!panels.some(p => p.series.some(s => s.points.length))) return { errors: ['There is nothing to draw.'] };
      if (r?.limit) info.remarks = [r.workflow === 'pz-bv' ? limitName(r) : 'Voltage not resolved'];
      return finishFigure(panels, o, info);
    } };
}
