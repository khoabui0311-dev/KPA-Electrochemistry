// Results of all samples: rows for the table and for the CSV file.
import { toCsv } from '../lib/kpa_instrument_io.mjs';
import { isStale, usedName, methodName, GEOMETRY } from './analysis.mjs';
import { isSigmaStale } from './fit.mjs';

// a text cell that a spreadsheet would run as a formula gets a leading apostrophe
const text = v => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

const COLUMNS = [
  ['Sample', (x) => x.name], ['File', (x, r, c) => c.file.name], ['Cycle', x => x.cycle], ['Sweep', x => x.sweep],
  ['Status', (x, r, c) => (c.stale ? 'OUT OF DATE' : r.flagged ? 'check' : 'current')],
  ['R (ohm)', (x, r) => r.R], ['R quantity', (x, r) => quantityName(r)],
  ['Method chosen', (x, r) => methodName(r.inputs.method)], ['Method used', (x, r) => usedName(r)], ['Kind of value', (x, r) => r.kind], ['Method detail', (x, r) => r.note],
  ['f min used (Hz)', (x, r) => r.window?.fLow], ['f max used (Hz)', (x, r) => r.window?.fHigh], ['Points used', (x, r) => r.window?.points], ['Subtracted cell resistance (ohm)', (x, r) => r.blank],
  ['Geometry', (x, r) => (r.geometry ? GEOMETRY[r.geometry.kind].name : null)], ['Thickness (um)', (x, r) => r.geometry?.thick], ['Area (cm2)', (x, r) => r.geometry?.area], ['Gap (cm)', (x, r) => r.geometry?.gap], ['Width (cm)', (x, r) => r.geometry?.width],
  ['Conductivity (S/cm)', (x, r) => r.sigma], ['Conductivity (S/m)', (x, r) => r.sigmaSm],
  ['Relative uncertainty, geometry only (%)', (x, r) => (r.uRel === null ? null : r.uRel * 100)], ['Uncertainty from', (x, r) => r.uFrom?.join(' + ')],
  ['Warnings', (x, r) => [...r.warnings, r.sigmaError].filter(Boolean).join(' ')], ['Calculated (UTC)', (x, r) => r.computedAt], ['Tool', (x, r) => r.tool], ['File SHA-256', (x, r) => r.inputs.data.sha256],
  ['Circuit', (x, r) => r.circuit], ['Resistors used', (x, r) => r.use?.join(' + ')], ['Standard error of R from the fit (ohm)', (x, r) => r.Rse], ['Left-out rows', (x, r) => r.inputs.fit?.exclude.join(' ') || null],
];
export const quantityName = r => (r.quantity === 'diam' ? 'arc diameter' : r.quantity === 'circuit' ? r.use.join(' + ') : r.used === 'hf' ? 'high-frequency intercept' : 'total');
/* the results of a sample: graphical (or typed) and from the circuit fit, each with its own state */
export const resultsOf = (project, x) => [x.result && { source: 'graph', r: x.result, stale: isStale(project, x) }, x.fitSigma && { source: 'fit', r: x.fitSigma, stale: isSigmaStale(project, x) }].filter(Boolean);
/* header and one row per result */
export function resultRows(project) {
  const rows = project.spectra.flatMap(x => {
    const imp = project.imports.find(i => i.id === x.importId), file = project.files.find(f => f.id === imp.fileId);
    return resultsOf(project, x).map(({ r, stale }) => COLUMNS.map(([, get]) => text(get(x, r, { file, stale }) ?? null)));
  });
  return [COLUMNS.map(([name]) => name), ...rows];
}
/* sep ',' with decimal points, or ';' with decimal commas (Excel in French, German, Vietnamese…) */
export const resultsCsv = (project, sep = ',') => toCsv({ rows: resultRows(project) }, sep);
