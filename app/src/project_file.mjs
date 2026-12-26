// Saving and opening a project (file version 3: with technique datasets and results; 4: the same, with Excel workbooks among the files; versions 1 and 2 open unchanged): one JSON file with the original bytes of every data file, how it was read, the spectra,
// the settings and the results as they were calculated. Opening checks the data and never recalculates a result.
import { sha256 } from './project.mjs';
import { decodeBytes, review, IMPORTER_VERSION } from './importer.mjs';
import { isWorkbook, openSource } from './io/sources.mjs';
import { newFit, readCircuit, runsAway } from './fit.mjs';
import { newTemp, newSettings } from './series.mjs';
import { newAnalysis, METHODS, GEOMETRY, CHECKS } from './analysis.mjs';
import { conductivity } from '../lib/kpa_membrane.mjs';
import { suiteState, saveSuite, openSuite } from './suite/persist.mjs';
import { doubtsOf, sealsOf } from './integrity.mjs';
import { verify } from './verify.mjs';
import { markReadable, markOf } from './reporting.mjs';
import { resultsOf } from './results.mjs';
import { APP_VERSION, LIBRARY_COMMIT, LIBRARY_PINS, MEMBRANE_COMMIT } from './version.mjs';

export const FORMAT = 'kpa-electrochemistry-project', VERSION = 4, EXTENSION = '.kpa.json';

const toBase64 = u8 => { let t = ''; for (let i = 0; i < u8.length; i += 0x8000) t += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(t); };
const fromBase64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));

/* everything the user would lose without saving, as text (the file bytes never change, their hash stands for them) */
export const stateText = p => JSON.stringify([p.name, p.files.map(f => [f.id, f.sha256]), p.imports, p.spectra, p.series, suiteState(p)]);

export function saveProject(p, view = {}, now = new Date()) {
  return JSON.stringify({ format: FORMAT, version: p.files.some(f => isWorkbook(f.bytes)) ? VERSION : 3, savedAt: now.toISOString(), app: APP_VERSION, library: LIBRARY_COMMIT, libraryPins: LIBRARY_PINS, name: p.name, nextId: p.nextId,
    files: p.files.map(({ bytes, ...f }) => ({ ...f, size: bytes.length, base64: toBase64(bytes) })), imports: p.imports, spectra: p.spectra, series: p.series, doubts: doubtsOf(p), seals: sealsOf(p), ...saveSuite(p), view }, null, 1);
}

/* -> {project, view, notes}; throws an Error with a readable reason and leaves nothing half-open */
export async function openProject(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('This is not a project file, or it is damaged (it cannot be read as JSON).'); }
  if (!d || d.format !== FORMAT) throw new Error('This is not a KPA Electrochemistry project file.');
  if (!Number.isInteger(d.version) || d.version < 1) throw new Error('The project file has no valid version.');
  if (d.version > VERSION) throw new Error(`This project was saved by a newer version of the app (file version ${d.version}, this app reads up to ${VERSION}).`);
  const check = (ok, what) => { if (!ok) throw new Error(`The project file is damaged: ${what}.`); };
  const list = v => Array.isArray(v) && v.every(o => o && typeof o === 'object');
  const isText = v => typeof v === 'string', num = v => v === null || (typeof v === 'number' && Number.isFinite(v));
  check(list(d.files) && list(d.imports) && list(d.spectra) && Number.isInteger(d.nextId), 'parts are missing');
  for (const k of ['datasets', 'results']) check(d[k] === undefined || list(d[k]), 'parts are missing');
  const ids = [...d.files, ...d.imports, ...d.spectra, ...(d.datasets || []), ...(d.results || [])].map(o => o.id);
  check(ids.every(i => /^[FISDR]\d+$/.test(i) && +i.slice(1) < d.nextId) && new Set(ids).size === ids.length, 'identifiers are not unique');

  const files = [];
  for (const { base64, size, ...f } of d.files) {
    let bytes = null;
    try { bytes = fromBase64(base64); } catch { /* reported below */ }
    check(isText(f.name) && bytes && bytes.length === size && await sha256(bytes) === f.sha256, `the data of "${f.name}" do not match their checksum`);
    if (isWorkbook(bytes)) { try { await openSource(f.name, bytes); } catch (e) { check(false, e.message.replace(/\.$/, '')); } }
    files.push({ ...f, bytes });
  }
  const notes = [], seen = new Map();
  for (const imp of d.imports) {
    const file = files.find(f => f.id === imp.fileId);
    check(file && imp.settings && imp.meta, 'an import has no file');
    // the stored rows must be what the original file gives with the stored mapping
    if (imp.settings.version === IMPORTER_VERSION) {
      let r = null;
      try { r = review(decodeBytes(file.name, file.bytes, imp.settings.sheet), imp.settings); } catch { /* reported below */ }
      check(r && !r.problems.length, `the mapping of "${file.name}" cannot be applied`);
      const doubts = r.confirms.filter(c => !c.done);
      if (doubts.length) notes.push(`${file.name}: check the mapping (Edit mapping…). ${doubts.map(c => c.text).join(' ')}`);
      seen.set(imp.id, r.spectra);
    } else notes.push(`${file.name} was read by another version of the importer; the saved values are kept.`);
  }
  const spectra = d.spectra.map(x => {
    check(isText(x.name) && Array.isArray(x.rows) && list(x.rows) && Number.isInteger(x.slot) && x.slot >= 0 && Array.isArray(x.warnings) && x.warnings.every(isText) && d.imports.some(i => i.id === x.importId), 'a sample is incomplete');
    if (seen.has(x.importId)) {
      const same = seen.get(x.importId).find(s => s.cycle === x.cycle && s.sweep === x.sweep);
      check(same && JSON.stringify(same.rows) === JSON.stringify(x.rows), `the values of "${x.name}" differ from its original file`);
    } else check(x.rows.every(r => isText(r.rowId) && [r.f, r.re, r.im].every(num)), `the values of "${x.name}" cannot be read`);
    const base = newAnalysis(), analysis = { ...base, ...x.analysis, geometry: { ...base.geometry, ...x.analysis?.geometry } };
    check(METHODS[analysis.method], `the settings of "${x.name}" cannot be read`);
    const fit = { ...newFit(), ...x.fit };
    check(isText(fit.circuit) && fit.place && typeof fit.place === 'object' && [fit.use, fit.exclude].every(l => Array.isArray(l) && l.every(isText)) && fit.pars && typeof fit.pars === 'object', `the fit settings of "${x.name}" cannot be read`);
    if (x.fitResult) check(fitOk(x.fitResult, isText), `the circuit fit of "${x.name}" cannot be read`);
    // JSON has no Infinity: a free capacitance that ran away (an electrode CPE that the points do not show) is stored as null and
    // read back as it was. Any other missing value stays missing: verify() marks the fit, and nothing is calculated from it
    if (x.fitResult) { const c = readCircuit(x.fitResult.circuit); for (const q of x.fitResult.params) if (q.value === null && runsAway(c, { ...q, value: Infinity })) q.value = Infinity; }
    if (x.fitSigma) checkResult(x.fitSigma, ok => check(ok && x.fitSigma.inputs.fit && Array.isArray(x.fitSigma.use) && num(x.fitSigma.Rse), `the result of "${x.name}" cannot be read`), num, isText);
    if (x.result) checkResult(x.result, ok => check(ok, `the result of "${x.name}" cannot be read`), num, isText);
    const { report, ...rest } = x, marked = markReadable(report) ? { report } : {};
    if (report && !marked.report) notes.push(`${x.name}: the mark for reporting cannot be read and was left out. Mark the result again.`);
    return { ...rest, ...marked, visible: !!x.visible, analysis, result: x.result || null, fit, fitResult: x.fitResult || null, fitSigma: x.fitSigma || null, group: isText(x.group) ? x.group : '', temp: { ...newTemp(), ...x.temp } };
  });
  const series = (d.series || []).map(o => { check(isText(o.group) && (!o.result || seriesOk(o.result)), `the temperature series "${o.group}" cannot be read`); return { group: o.group, settings: { ...newSettings(), ...o.settings }, result: o.result || null }; });
  if (spectra.some(x => x.result?.window && x.result.inputs.checks !== CHECKS)) notes.push('Some results were calculated before the checks for missed arcs were added or extended. They are shown as saved and marked out of date: press Calculate to check them.');
  if (spectra.some(x => [[x.result, MEMBRANE_COMMIT], [x.fitResult, LIBRARY_COMMIT], [x.fitSigma, MEMBRANE_COMMIT]].some(([r, c]) => r && r.inputs.library !== c))) notes.push('Some results were calculated with another version of the scientific tools. They are shown as saved and marked out of date.');
  if (series.some(o => o.result && !o.result.evidence)) notes.push('Some temperature series were calculated before the comparison of Arrhenius and VTF was added. They are shown as saved and marked out of date.');
  if (spectra.some(x => x.fitResult && !x.fitResult.identity)) notes.push('Some circuit fits were made before the app named each arc by its frequency. They are kept; where the arcs can change places they are marked out of date until you state which one is the membrane.');
  const project = { name: isText(d.name) ? d.name : 'Untitled', nextId: d.nextId, files, imports: d.imports, spectra, series, doubts: {} };
  notes.push(...verify(project, d));
  const lapsed = spectra.filter(x => x.report && !resultsOf(project, x).some(o => markOf(project, x, o)?.ok)).map(x => x.name);
  if (lapsed.length) notes.push(`Marked for reporting, but the mark no longer holds: ${lapsed.join(', ')}. See Results.`);
  return { project: { ...project, ...await openSuite(d, files, notes, check) }, view: d.view && typeof d.view === 'object' ? d.view : {}, notes };
}
const seriesOk = r => {
  const fin = Number.isFinite, model = (m, keys) => m && (typeof m.withheld === 'string' || keys.every(k => fin(m[k])));
  return r.inputs?.settings && Array.isArray(r.points) && r.points.every(p => fin(p.C) && (p.sigma === null || p.sigma > 0) && Array.isArray(p.members)) && (r.range === null || r.range?.every(fin)) && Array.isArray(r.warnings) && typeof r.tool === 'string'
    && model(r.arr, ['Ea', 'EaEV', 'lnS0', 's0', 'r2']) && model(r.vtf, ['lnA', 'A', 'B', 'T0', 'r2']);
};
const fitOk = (r, isText) => {
  const c = isText(r.circuit) ? readCircuit(r.circuit) : { error: 1 }, fin = Number.isFinite;
  return !c.error && r.inputs?.data && Array.isArray(r.params) && c.params.length === r.params.length && c.params.every((p, i) => r.params[i].key === p.key && (r.params[i].value === null && r.params[i].se === null && r.params[i].fixed === false || r.params[i].value > 0 && typeof r.params[i].value === 'number') && (r.params[i].se === null || fin(r.params[i].se)))
    && Array.isArray(r.rows) && r.rows.every(isText) && [r.chi, r.limit, r.window?.fLow, r.window?.fHigh].every(fin) && [r.search, r.quality, r.ident].every(v => v && Array.isArray(v.notes) && v.notes.every(isText)) && Array.isArray(r.use) && (r.R === null || fin(r.R)) && isText(r.computedAt) && isText(r.tool);
};
function checkResult(r, check, num, isText) {
  check(r.inputs && (METHODS[r.inputs.method] || r.inputs.method === 'circuit') && r.inputs.data && typeof r.R === 'number' && r.R > 0 && [r.sigma, r.sigmaSm, r.uRel, r.marker, r.blank].every(num));
  check(Array.isArray(r.warnings) && r.warnings.every(isText) && [r.used, r.note, r.tool, r.computedAt].every(isText) && Number.isFinite(Date.parse(r.computedAt)));
  check((r.sigma === null) === (r.sigmaSm === null) && (r.sigma === null || (GEOMETRY[r.geometry?.kind] && r.sigma > 0)) && (r.uRel === null || Array.isArray(r.uFrom)));
  if (r.sigma !== null) { const c = conductivity(r.R, r.geometry), same = (a, b) => Math.abs(a / b - 1) < 1e-9; check(!c.error && same(r.sigma, c.sig) && same(r.sigmaSm, c.sig * 100)); }
}
