// Results of all samples: rows for the table and for the CSV file.
import { toCsv } from '../lib/kpa_instrument_io.mjs';
import { csvGuard } from './io/cells.mjs';
import { isStale, usedName, methodName, GEOMETRY } from './analysis.mjs';
import { isSigmaStale } from './fit.mjs';
import { stateOf } from './integrity.mjs';
import { placeName } from './arcs.mjs';
import { markOf, markText } from './reporting.mjs';
import { TK, SOURCES, isSeriesStale, oneArcNote, arrheniusAt, vtfAt } from './series.mjs';

// a text cell that a spreadsheet would run as a formula gets a leading apostrophe
const text = csvGuard;

const arcOf = r => (r.arcs || []).filter(a => r.use.includes(a.R));
const COLUMNS = [
  ['Sample', (x) => x.name], ['File', (x, r, c) => c.file.name], ['Cycle', x => x.cycle], ['Sweep', x => x.sweep],
  ['Status', (x, r, c) => stateOf(c.project, c.key, r, c.stale, r.flagged).csv],
  ['R (ohm)', (x, r) => r.R], ['R quantity', (x, r) => quantityName(r)],
  ['Method chosen', (x, r) => methodName(r.inputs.method)], ['Method used', (x, r) => usedName(r)], ['Kind of value', (x, r) => r.kind], ['Method detail', (x, r) => r.note],
  ['f min used (Hz)', (x, r) => r.window?.fLow], ['f max used (Hz)', (x, r) => r.window?.fHigh], ['Points used', (x, r) => r.window?.points], ['Subtracted cell resistance (ohm)', (x, r) => r.blank],
  ['Geometry', (x, r) => (r.geometry ? GEOMETRY[r.geometry.kind].name : null)], ['Thickness (um)', (x, r) => r.geometry?.thick], ['Area (cm2)', (x, r) => r.geometry?.area], ['Gap (cm)', (x, r) => r.geometry?.gap], ['Width (cm)', (x, r) => r.geometry?.width],
  ['Conductivity (S/cm)', (x, r) => r.sigma], ['Conductivity (S/m)', (x, r) => r.sigmaSm],
  ['Relative uncertainty, geometry only (%)', (x, r) => (r.uRel === null ? null : r.uRel * 100)], ['Uncertainty from', (x, r) => r.uFrom?.join(' + ')],
  ['Warnings', (x, r) => [...r.warnings, r.sigmaError].filter(Boolean).join(' ')], ['Calculated (UTC)', (x, r) => r.computedAt], ['Tool', (x, r) => r.tool], ['File SHA-256', (x, r) => r.inputs.data.sha256],
  ['Circuit', (x, r) => r.circuit], ['Resistors used', (x, r) => r.use?.join(' + ')], ['Standard error of R from the fit (ohm)', (x, r) => r.Rse], ['Left-out rows', (x, r) => r.inputs.fit?.exclude.join(' ') || null],
  ['Top of the membrane arc (Hz)', (x, r) => arcOf(r).map(a => +a.f.toPrecision(6)).join(' + ') || null], ['Place of the arc stated by the user', (x, r) => arcOf(r).filter(a => a.stated).map(a => `${a.R}: ${placeName(a.stated, a.of)}`).join(' | ') || null],
  ['Remark on the status', (x, r, c) => stateOf(c.project, c.key, r, c.stale, r.flagged).why.join(' ') || null],
];
export const quantityName = r => (r.quantity === 'diam' ? 'arc diameter' : r.quantity === 'circuit' ? r.use.join(' + ') : r.used === 'hf' ? 'high-frequency intercept' : 'total');
/* where a result comes from: which of the two ways, and what the user chose there */
export const sourceText = r => (r.inputs.method === 'circuit' ? `Circuit fit: ${r.use.join(' + ')} of ${r.circuit}` : `Resistance panel: ${methodName(r.inputs.method)}`);
/* the results of a sample: graphical (or typed) and from the circuit fit, each with its own state */
export const resultsOf = (project, x) => [x.result && { source: 'graph', key: `${x.id}.result`, r: x.result, stale: isStale(project, x) }, x.fitSigma && { source: 'fit', key: `${x.id}.fitSigma`, r: x.fitSigma, stale: isSigmaStale(project, x) }].filter(Boolean);
/* σ of the ★ result and σ of the series, where they are not the same saved result: said, nothing is exchanged. inputs: of the
   stored series, or of the one that would be calculated now -> text or '' */
export function starNote(project, inputs) {
  const from = inputs.settings.source; if (!SOURCES[from]) return '';
  const list = inputs.points.flatMap(p => { const x = project.spectra.find(q => q.id === p.id), o = x && resultsOf(project, x).find(q => markOf(project, x, q)?.ok); return o && p.sigma !== null && (o.source !== from || o.r.computedAt !== p.at) ? [`${x.name}: ${p.sigma.toExponential(3)} S/cm here, ★ ${o.r.sigma === null ? 'without σ' : `${o.r.sigma.toExponential(3)} S/cm`} (${sourceText(o.r)})`] : []; });
  return list.length ? `This series uses conductivities from "${SOURCES[from]}" that are not the results marked ★ for reporting. ${list.join('; ')}. Nothing was exchanged: choose the other source of the series, or mark the other result, if this is not intended.` : '';
}
// only in a project where the user marked something; other files keep the columns they always had
const MARK = ['Marked for reporting by the user', (x, r, c) => markText(markOf(c.project, x, c.o))];
/* header and one row per result; cell: how text is made safe (a workbook needs nothing, its text cells are never formulas) */
export function resultRows(project, cell = text) {
  const sheetOf = x => project.imports.find(i => i.id === x.importId).settings.sheet, cols = [...COLUMNS, ...(project.spectra.some(x => x.report) ? [MARK] : []), ...(project.spectra.some(x => sheetOf(x) !== undefined) ? [['Excel sheet', x => sheetOf(x)]] : [])], rows = project.spectra.flatMap(x => {
    const imp = project.imports.find(i => i.id === x.importId), file = project.files.find(f => f.id === imp.fileId);
    return resultsOf(project, x).map(o => cols.map(([, get]) => cell(get(x, o.r, { file, key: o.key, stale: o.stale, project, o }) ?? null)));
  });
  return [cols.map(([name]) => name), ...rows];
}
/* sep ',' with decimal points, or ';' with decimal commas (Excel in French, German, Vietnamese…) */
export const resultsCsv = (project, sep = ',') => toCsv({ rows: resultRows(project) }, sep);

/* temperature series: one row per point, then the fitted parameters with their units */
export function seriesRows(project, cell = text) {
  const names = new Map(project.spectra.map(x => [x.id, x.name])), rows = [['Series', 'Status', 'Conductivity from', 'T (degC)', 'T (K)', 'Conductivity (S/cm)', 'Conductivity (S/m)', 'Relative uncertainty, geometry and repeats (%)', 'Branch', 'Used in fit', 'Arrhenius fit (S/cm)', 'VTF fit (S/cm)', 'Samples']], pars = [['Series', 'Status', 'Model', 'Parameter', 'Value', 'Standard error', 'Unit', 'Remark']];
  for (const o of project.series.filter(q => q.result)) {
    const r = o.result, state = stateOf(project, `series.${o.group}`, r, isSeriesStale(project, o), r.warnings.length > 0), st = state.csv, a = r.arr, v = r.vtf, blank = state.edited, range = r.range ? `fit range ${r.range.map(C => +C.toFixed(2)).join(' to ')} degC` : '';
    for (const p of r.points) rows.push([o.group, st, SOURCES[r.inputs.settings.source], p.C, p.C + TK, p.sigma, p.sigma === null ? null : p.sigma * 100, p.uRel ? p.uRel * 100 : null, p.branch, p.used ? 'yes' : p.failed || 'no', a.withheld || blank || !p.used ? null : arrheniusAt(a, p.C), v.withheld || blank || !p.used ? null : vtfAt(v, p.C), p.members.map(id => names.get(id)).join(' | ')]);
    const add = (m, list) => list.forEach(([n, val, se, unit, rem]) => pars.push([o.group, st, m, n, val, se, unit, rem || range]));
    if (a.withheld) add('Arrhenius', [['not given', null, null, null, a.withheld]]);
    else add(a.form === 'sT' ? 'ln(sigma T) = ln(s0) - Ea/(R T)' : 'ln(sigma) = ln(s0) - Ea/(R T)', [['Ea', a.Ea / 1000, a.seEa === null ? null : a.seEa / 1000, 'kJ/mol'], ['Ea', a.EaEV, a.seEaEV, 'eV'], ['s0', a.s0, null, a.form === 'sT' ? 'S K/cm' : 'S/cm'], ['ln(s0)', a.lnS0, a.seLnS0, null], ['r2', a.r2]]);
    if (v.withheld) add('VTF', [['not given', null, null, null, v.withheld]]);
    else add(v.form === 'sqrt' ? 'sigma = A T^-0.5 exp(-B/(T-T0))' : 'sigma = A exp(-B/(T-T0))', [['A', v.A, null, v.form === 'sqrt' ? 'S K^0.5/cm' : 'S/cm'], ['ln(A)', v.lnA, v.seLnA], ['B', v.B, v.seB, 'K', `${range}; not an activation energy`], ['T0', v.T0, v.seT0, 'K', v.free ? '' : 'fixed by the user'], ['r2', v.r2]]);
    if (r.evidence) add('Evidence', [['AICc Arrhenius', r.evidence.arr], ['AICc VTF', r.evidence.vtf, null, null, 'lower is better supported; no model is chosen']]);
    for (const w of state.why) pars.push([o.group, st, state.edited ? 'Not verified' : 'Saved without checksum', w]);
    if (blank) pars.push([o.group, st, 'Not verified', 'The fit columns are empty: nothing is calculated from parameters that are not verified.']);
    for (const w of r.warnings) pars.push([o.group, st, 'Warning', w]);
    const note = oneArcNote(project, o.group); if (note) pars.push([o.group, st, 'Interpretation', note]);
    const star = starNote(project, r.inputs); if (star) pars.push([o.group, st, 'Other result marked', star]);
  }
  return [...rows, [], ...pars].map(l => l.map(c => cell(c ?? null)));
}
export const seriesCsv = (project, sep = ',') => toCsv({ rows: seriesRows(project) }, sep);
