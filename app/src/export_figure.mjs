// What goes into an exported figure, and what the reader of the file must know about it. No DOM.
import { points, curvePoints } from './plots.mjs';
import { curve, residuals, isFitStale } from './fit.mjs';
import { isEdited, stateOf } from './integrity.mjs';
import { TEMP_FIGURES, temperaturePanel, isSeriesStale, isArcOpen, arcJumps, oneArcNote } from './series.mjs';
import { starNote } from './results.mjs';
import { ohmUnit } from './scale.mjs';
import { figure, STYLE } from './figure.mjs';
import { APP_VERSION, LIBRARY_COMMIT } from './version.mjs';

export const FIGURES = { nyquist: 'Nyquist', bode: 'Bode: |Z| and phase', mod: 'Bode: |Z|', phase: 'Bode: phase', fitres: 'Residuals of the circuit fits', ...TEMP_FIGURES };
export const isTemp = kind => Object.hasOwn(TEMP_FIGURES, kind);
export const OHMS = { auto: null, 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6, 'mΩ': 1e-3 };
export const newOptions = () => ({ ...STYLE, font: 'Arial', dpi: 600, kind: 'nyquist', ohm: 'auto', perM: false, kelvin: false, fits: true, equal: true, xLabel: '', yLabel: '', y2Label: '', xMin: '', xMax: '', yMin: '', yMax: '' });
export const FONTS = { 'Arial': 'Arial, Helvetica, sans-serif', 'Times New Roman': "'Times New Roman', Times, serif", 'Calibri': 'Calibri, Carlito, sans-serif', 'Courier New': "'Courier New', Courier, monospace" };
export const FONT_NAMES = Object.keys(FONTS);
const hasUnit = l => /[([/][^)\]]*\S/.test(l);

/* What stands in the picture itself, because the notes inside a file are not seen outside the app: one line per remark with
   the samples it concerns. The full text of every warning stays in the notes */
function remarksOf() {
  const by = new Map();
  return { add: (text, name) => by.set(text, [...(by.get(text) || []), name]), list: () => [...by].map(([text, n]) => `${text}: ${n.slice(0, 6).join(', ')}${n.length > 6 ? ` and ${n.length - 6} more (named in the notes of the file)` : ''}`) };
}
const fitReasons = r => [!r.search.ok && 'the search ended at a limit', !r.quality.ok && 'the curve does not match the points', !r.ident.ok && 'parameters not determined', r.identity?.ok === false && 'membrane arc not stated', r.identity?.check && 'membrane arc uncertain', r.quality.passed?.length && 'residual larger than the scatter'].filter(Boolean);
const BRIEF = [[/^The membrane arc may change/, 'the membrane arc may not be the same at all temperatures'], [/^The identity of the membrane/, 'the identity of the membrane resistance is unresolved'], [/^You confirmed that the chosen arcs/, 'arcs confirmed by the user'], [/^You confirmed that the chosen resistors/, 'resistors confirmed by the user'], [/marked "check"/, 'a resistance is marked "check"'], [/same geometry/, 'different geometries'], [/in °C and in K/, 'temperatures in °C and in K'], [/different methods/, 'resistances from different methods'], [/not used\.$/, 'some values not used'], [/two values differ/, 'repeated values differ'],
  [/same temperature occurs/, 'a temperature occurs more than once'], [/already describes these points exactly|do not support VTF/, 'VTF not supported over Arrhenius'], [/too few to compare/, 'too few points to compare Arrhenius and VTF'], [/favours VTF/, 'VTF favoured over Arrhenius, Ea is an average'], [/weakly identified/, 'T₀ weakly identified']];
const seriesReasons = r => [...new Set(r.warnings.map(w => BRIEF.find(([re]) => re.test(w))?.[1] || (w.length > 90 ? `${w.slice(0, 89)}…` : w)))];

/* -> {svg, width, height, panels, notes: [text]} or {errors} */
export function buildFigure(project, o, now = new Date()) {
  const notes = [], shown = project.spectra.filter(x => x.visible), { errors } = checkOptions(o);
  if (errors.length) return { errors };
  const panels = [], sources = [], remarks = remarksOf(), again = 'The saved values stay in the project.';
  if (isTemp(o.kind)) {
    const list = project.series.filter(q => q.result && shown.some(x => x.group === q.group)).map((q, i) => ({ group: q.group, slot: i, result: q.result, stale: isSeriesStale(project, q), edited: isEdited(project, `series.${q.group}`, q.result), state: stateOf(project, `series.${q.group}`, q.result, isSeriesStale(project, q), q.result.warnings.length > 0) }));
    if (!list.length) return { errors: ['No temperature series with a result has a plotted sample. Calculate one in the Temperature sheet first.'] };
    const refused = list.filter(q => q.edited).map(q => `${q.group}: the saved series is NOT VERIFIED, so no figure is made from it. Calculate the series again. ${again}`), good = list.filter(q => !q.edited);
    if (!good.length) return { errors: refused };
    notes.push(...refused);
    const { panel, missing } = temperaturePanel(o.kind, good, o);
    notes.push(...missing);
    if (!panel || !panel.series.some(s => s.points.length)) return { errors: [...refused, ...missing] };
    if (!o.fits && o.kind !== 'tempres') panel.series = panel.series.filter(s => s.markers !== false);
    panels.push(panel);
    for (const q of list) {
      if (q.edited) { remarks.add('Left out, saved series NOT VERIFIED', q.group); sources.push({ series: q.group, status: q.state.csv, drawn: false, why: q.state.why, calculated: q.result.computedAt }); continue; }
      const doubt = project.spectra.some(x => x.group === q.group && x.temp.use && ['result', 'fitSigma'].some(k => (k === 'fitSigma') === (q.result.inputs.settings.source === 'fit') && isEdited(project, `${x.id}.${k}`, x[k])));
      if (q.stale) { const why = doubt ? ' (a conductivity is not verified)' : isArcOpen(project, q.group) ? arcJumps(project, q.group).some(j => j.unresolved) ? ' (the identity of the membrane resistance is unresolved)' : ' (the chosen arcs do not belong together)' : ''; notes.push(`${q.group}: the series result is OUT OF DATE${why}.`); remarks.add(`Series OUT OF DATE${why}`, q.group); }
      if (/without checksum/.test(q.state.csv)) { notes.push(`${q.group}: ${q.state.why.join(' ')}`); remarks.add('Series saved without checksum', q.group); }
      for (const w of seriesReasons(q.result)) remarks.add(`Check: ${w}`, q.group);
      if (q.result.warnings.length) notes.push(`${q.group}: ${q.result.warnings.join(' ')}`);
      const note = oneArcNote(project, q.group); if (note) { notes.push(`${q.group}: ${note}`); remarks.add('One arc in the fit: membrane or electrode is the user\'s assignment, the fit cannot establish it', q.group); }
      const star = starNote(project, q.result.inputs); if (star) { notes.push(`${q.group}: ${star}`); remarks.add('Not the results marked ★ for reporting: other conductivities of the same samples', q.group); }
      const open = q.result.points.filter(p => p.sigma !== null && !p.used).length;
      if (open) notes.push(`${q.group}: ${open} point${open > 1 ? 's' : ''} outside the fit ${o.kind === 'tempres' ? 'left out' : 'drawn open'}.`);
      sources.push({ series: q.group, status: q.state.csv, stale: q.stale, arrhenius: q.result.arr, vtf: q.result.vtf, points: q.result.points.length, calculated: q.result.computedAt });
    }
  } else {
    if (!shown.length) return { errors: ['No sample is plotted.'] };
    // a fit that is not verified gives no curve and no residual: they would be new values from parameters that are in doubt
    const wanted = o.kind === 'fitres' || o.fits ? shown.filter(x => x.fitResult) : [], held = wanted.filter(x => isEdited(project, `${x.id}.fitResult`, x.fitResult)), fits = wanted.filter(x => !held.includes(x));
    const what = o.kind === 'fitres' ? 'residuals' : 'curve', refused = held.map(x => `${x.name}: the saved fit is NOT VERIFIED, so no ${what} ${what === 'curve' ? 'is' : 'are'} calculated from it. Fit again. ${again}`);
    if (o.kind === 'fitres') {
      if (!fits.length) return { errors: refused.length ? refused : ['No plotted sample has a circuit fit.'] };
      const names = fits.length > 1 ? x => `${x.name}, ` : () => '';
      for (const [k, label] of [['re', 'Re'], ['im', 'Im']]) panels.push({ x: { label: 'Frequency (Hz)', scale: 'log' }, y: { label: `Δ${label}(Z) / |Z| (%)`, scale: 'linear' }, zero: true, series: fits.map(x => ({ id: `${x.id}-${k}`, name: names(x) ? x.name : 'fit − measured', slot: x.slot, line: false, points: residuals(x.fitResult, x).map(p => ({ x: p.f, y: p[k], rowId: p.rowId })) })) });
    } else for (const kind of o.kind === 'bode' ? ['mod', 'phase'] : [o.kind]) {
      const raw = shown.map(x => ({ x, pts: points(x.rows, kind) })), all = raw.flatMap(q => (kind === 'nyquist' ? q.pts.flatMap(p => [p.x, p.y]) : kind === 'mod' ? q.pts.map(p => p.y) : []));
      const f = kind === 'phase' ? 1 : OHMS[o.ohm] ?? (all.length ? ohmUnit([Math.max(...all.map(Math.abs))]).f : 1), u = Object.keys(OHMS).find(k => OHMS[k] === f);
      const at = p => ({ ...p, x: kind === 'nyquist' ? p.x / f : p.x, y: p.y / f });
      const series = raw.map(({ x, pts }) => ({ id: x.id, name: x.name, slot: x.slot, ...(wanted.includes(x) && o.markers ? { line: false } : {}), points: pts.map(at) }));
      for (const x of fits) series.push({ id: `${x.id}-fit`, name: 'lines: circuit fits', legend: x === fits[0], slot: x.slot, markers: false, line: true, dash: null, color: shown.length > 1 ? null : '#000', points: curvePoints(curve(x.fitResult, 40), kind).map(at) });
      if (kind !== 'nyquist' && raw.some(q => !q.pts.length)) notes.push(`No frequencies, not shown: ${raw.filter(q => !q.pts.length).map(q => q.x.name).join(', ')}.`);
      panels.push(kind === 'nyquist' ? { x: { label: `Z′ (${u})`, scale: 'linear' }, y: { label: `−Z″ (${u})`, scale: 'linear' }, equal: o.equal, zero: true, series } : { x: { label: 'Frequency (Hz)', scale: 'log' }, y: kind === 'mod' ? { label: `|Z| (${u})`, scale: 'log' } : { label: 'Phase of Z (°)', scale: 'linear' }, series });
    }
    if (!panels.some(p => p.series.some(s => s.points.length))) return { errors: ['There is nothing to draw: no plotted sample has frequencies.'] };
    notes.push(...refused);
    for (const x of held) remarks.add(`${what === 'curve' ? 'Fitted curve' : 'Residuals'} left out, saved fit NOT VERIFIED`, x.name);
    for (const x of shown) {
      const imp = project.imports.find(i => i.id === x.importId), file = project.files.find(q => q.id === imp.fileId), bad = x.rows.filter(r => r.status !== 'ok').length, r = fits.includes(x) ? x.fitResult : null, stale = r && isFitStale(project, x);
      if (bad) notes.push(`${x.name}: ${bad} unusable row${bad > 1 ? 's' : ''} of the file not drawn.`);
      const state = held.includes(x) || r ? stateOf(project, `${x.id}.fitResult`, x.fitResult, isFitStale(project, x), x.fitResult.flagged) : null;
      if (stale) { notes.push(`${x.name}: the fit is OUT OF DATE.`); remarks.add('Fit OUT OF DATE', x.name); }
      if (r && /without checksum/.test(state.csv)) { notes.push(`${x.name}: ${state.why.join(' ')}`); remarks.add('Fit saved without checksum', x.name); }
      if (r) for (const w of fitReasons(r)) remarks.add(`Check the fit, ${w}`, x.name);
      if (r?.flagged) notes.push(`${x.name}: check the fit. ${[...r.search.notes, ...r.quality.notes, ...r.ident.notes, ...(r.identity?.notes || []), ...(r.identity?.doubts || [])].join(' ')}`);
      else if (r?.quality.passed?.length) notes.push(`${x.name}: ${r.quality.passed[0]}`);
      sources.push({ sample: x.name, file: file.name, sha256: file.sha256, cycle: x.cycle, sweep: x.sweep, rowsDrawn: x.rows.length - bad, ...(held.includes(x) ? { fit: { status: state.csv, drawn: false, why: state.why, calculated: x.fitResult.computedAt } } : r ? { fit: { circuit: r.circuit, status: state.csv, stale, flagged: r.flagged, residualRms: r.chi, calculated: r.computedAt } } : {}) });
    }
  }
  return finishFigure(panels, o, { notes, sources, title: FIGURES[o.kind], now, remarks: remarks.list() });
}
/* what every exported figure shares: checked sizes and limits, own labels, provenance inside the file, notes on what is cut off */
export function checkOptions(o) {
  const errors = [], num = (k, name) => { const v = String(o[k] ?? '').trim(); if (!v) return null; if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v)) { errors.push(`${name}: "${v}" is not a number.`); return null; } return +v; };
  const xLim = [num('xMin', 'x from'), num('xMax', 'x to')], yLim = [num('yMin', 'y from'), num('yMax', 'y to')];
  for (const [k, name, lo, hi] of [['widthMm', 'Width', 20, 400], ['heightMm', 'Height', 20, 400], ['dpi', 'Resolution', 50, 1200], ['fontPt', 'Font size', 4, 30], ['linePt', 'Line width', 0.1, 6], ['markerPt', 'Marker size', 0.3, 10]]) if (!(o[k] >= lo && o[k] <= hi)) errors.push(`${name} must be between ${lo} and ${hi}.`);
  return { errors, xLim, yLim };
}
/* what is written inside every exported picture */
export const provenance = ({ notes, sources, title, now = new Date(), about = {}, remarks = [] }) => ({ creator: `KPA Electrochemistry ${APP_VERSION}`, scienceTools: `KPA Library ${LIBRARY_COMMIT}`, created: now.toISOString(), figure: title, ...about, ...(remarks.length ? { remarksInFigure: remarks } : {}), qualification: 'Results are estimates of the named methods; this software version is not qualified against real instrument data.', sources, notes });
export function finishFigure(panels, o, { notes, sources, title, now = new Date(), about = {}, remarks = [] }) {
  const { xLim, yLim } = checkOptions(o);
  panels.forEach((p, i) => { p.x.lim = xLim; if (i === 0) p.y.lim = yLim; });
  const own = [[panels.at(-1).x, o.xLabel], [panels[0].y, o.yLabel], ...(panels[1] ? [[panels[1].y, o.y2Label]] : [])];
  for (const [axis, label] of own) if (String(label || '').trim()) { axis.label = label.trim(); if (!hasUnit(label)) notes.push(`The axis label "${label.trim()}" names no unit.`); }
  if (panels[1] && o.xLabel.trim()) panels[0].x.label = o.xLabel.trim();
  if (panels[0].equal && [...xLim, ...yLim].some(v => v !== null)) notes.push('With your own axis limits the Nyquist axes no longer have equal scales.');
  const metadata = provenance({ notes, sources, title, now, about, remarks });
  let r;
  const style = { ...o, font: FONTS[o.font] || FONTS.Arial };
  try { r = figure({ id: 'kpa', panels, remarks }, style); } catch (e) { return { errors: [e.message] }; }
  const clipped = r.panels.reduce((n, p) => n + p.clipped, 0), dropped = r.panels.reduce((n, p) => n + p.dropped, 0);
  if (clipped) notes.push(`${clipped} point${clipped > 1 ? 's lie' : ' lies'} outside the axis limits and ${clipped > 1 ? 'are' : 'is'} cut off.`);
  if (dropped) notes.push(`${dropped} point${dropped > 1 ? 's have' : ' has'} no place on a logarithmic axis.`);
  return { ...figure({ id: 'kpa', panels, metadata, remarks }, style), notes, metadata };
}

/* ---------- PNG: size in pixels, and resolution and notes inside the file ---------- */
export const pixels = o => ({ w: Math.round(o.widthMm / 25.4 * o.dpi), h: Math.round(o.heightMm / 25.4 * o.dpi) });
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(data, 8);
  let c = 0xffffffff; for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  dv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}
/* put the resolution (pHYs) and the metadata (iTXt, UTF-8) after the header of a PNG */
export function pngWithInfo(png, dpi, metadata) {
  const phys = new Uint8Array(9), dv = new DataView(phys.buffer), perM = Math.round(dpi / 0.0254);
  dv.setUint32(0, perM); dv.setUint32(4, perM); phys[8] = 1;
  const info = new TextEncoder().encode(`Description\0\0\0\0\0${JSON.stringify(metadata)}`), parts = [png.subarray(0, 33), chunk('pHYs', phys), chunk('iTXt', info)];
  for (let i = 33; i < png.length;) { const n = 12 + new DataView(png.buffer, png.byteOffset + i).getUint32(0); if (String.fromCharCode(...png.subarray(i + 4, i + 8)) !== 'pHYs') parts.push(png.subarray(i, i + n)); i += n; }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
