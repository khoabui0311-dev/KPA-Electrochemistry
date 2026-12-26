// Membrane resistance and conductivity of one spectrum. The numbers come from MEMBRANE-01 (membraneResistance,
// conductivity); this module checks the inputs, refuses answers to another question than the one asked, and records
// exactly what was used.
import { membraneResistance, conductivity } from '../lib/kpa_membrane.mjs';
import { APP_VERSION, MEMBRANE_COMMIT } from './version.mjs';
import { IMPORTER_VERSION } from './importer.mjs';
import { isEdited } from './integrity.mjs';
import { lookForArc } from './arc_check.mjs';

export const CHECKS = 3;                                  // version of the checks in this file; older graphical results are marked out of date
const MIN_AUTO = 8;                                       // with fewer points the Library tool cannot see an arc at all

export const METHODS = {
  auto: { name: 'Automatic', help: 'The tool chooses: arc or R + CPE fit, high-frequency intercept, or low-frequency line. The result says which one it used.' },
  hf: { name: 'High-frequency intercept', help: 'Z′ where −Z″ = 0 at high frequency. This is the membrane resistance only when no bulk arc is visible (blocking or fuel-cell type electrodes); with an arc it is the series resistance.' },
  arc: { name: 'Arc (circle)', help: 'A circle through the bulk arc. Needs the arc and the minimum after it inside the frequency range.' },
  point: { name: 'Measured point', help: 'Z′ of one measured row that you select in a plot or in the table.' },
  manual: { name: 'Typed value', help: 'A resistance you read elsewhere, for example from EC-Lab.' },
};
/* what kind of number each `used` of the tool is */
const KIND = { fit: 'fitted', hf: 'graphical estimate', arc: 'graphical estimate', spike: 'graphical estimate', point: 'measured point', manual: 'typed value' };
const USED = { fit: 'equivalent-circuit fit', hf: 'high-frequency intercept', arc: 'arc (circle)', spike: 'low-frequency line', point: 'measured point', manual: 'typed value' };
USED.circuit = 'equivalent-circuit fit (your circuit)';
export const methodName = m => (m === 'circuit' ? 'Circuit fit' : METHODS[m]?.name);
export const usedName = r => USED[r.used] || r.used;

export const GEOMETRY = {
  through: { name: 'Through-plane', formula: 'σ = thickness / (R · area)', fields: { thick: ['Thickness', 'µm'], area: ['Electrode area', 'cm²'] }, u: { dThick: 'Thickness', dArea: 'Area' },
    assume: 'Uniform current through the electrode area.' },
  in: { name: 'In-plane', formula: 'σ = electrode gap / (R · width · thickness)', fields: { thick: ['Thickness', 'µm'], gap: ['Electrode gap', 'cm'], width: ['Sample width', 'cm'] }, u: { dThick: 'Thickness', dGap: 'Gap', dWidth: 'Width' },
    assume: 'Uniform current along the film, through its cross-section width × thickness.' },
};
/* settings of a new spectrum; numbers stay as typed */
export const newAnalysis = () => ({ method: 'auto', take: 'total', fmin: '', fmax: '', blank: '', manualR: '', pointRow: null, geometry: { kind: '', thick: '', area: '', gap: '', width: '', dThick: '', dArea: '', dGap: '', dWidth: '' } });

/* a typed number, or an error text; empty -> null */
export function typed(text, name, { zero = false, below = Infinity } = {}) {
  const t = String(text ?? '').trim();
  if (!t) return { v: null };
  if (t.includes(',')) return { error: `${name}: use a decimal point, not a comma.` };
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) || !Number.isFinite(+t)) return { error: `${name}: "${t}" is not a number.` };
  if (+t < 0 || (!zero && +t === 0)) return { error: `${name} must be ${zero ? 'zero or more' : 'more than zero'}.` };
  if (+t >= below) return { error: `${name} must be below ${below}.` };
  return { v: +t };
}

/* the settings that matter for the present choice, as text: what a result depends on */
export function inputsOf(project, x) {
  const a = x.analysis, g = a.geometry, imp = project.imports.find(i => i.id === x.importId), file = project.files.find(f => f.id === imp.fileId);
  const graph = ['auto', 'hf', 'arc'].includes(a.method), geo = GEOMETRY[g.kind], pick = (o, keys) => Object.fromEntries(keys.map(k => [k, String(o[k] ?? '').trim()]));
  return {
    data: { sha256: file.sha256, settings: { ...imp.settings, acknowledged: undefined }, cycle: x.cycle, sweep: x.sweep, importer: IMPORTER_VERSION },
    method: a.method, ...(a.method === 'arc' ? { take: a.take } : {}), ...(graph ? pick(a, ['fmin', 'fmax', 'blank']) : {}),
    ...(a.method === 'manual' ? pick(a, ['manualR']) : {}), ...(a.method === 'point' ? { pointRow: a.pointRow, ...pick(a, ['blank']) } : {}),
    geometry: { kind: g.kind, ...(geo ? pick(g, [...Object.keys(geo.fields), ...Object.keys(geo.u)]) : {}) },
    library: MEMBRANE_COMMIT, ...(graph ? { checks: CHECKS } : {}),
  };
}
const keyOf = inputs => JSON.stringify(inputs);
export const isStale = (project, x) => !!x.result && (keyOf(x.result.inputs) !== keyOf(inputsOf(project, x)) || isEdited(project, `${x.id}.result`, x.result));

/* -> {result} or {errors: [text]} (then there is no resistance to report) */
export function calculate(project, x, now = new Date()) {
  const a = x.analysis, errors = [], warnings = [], ok = x.rows.filter(r => r.status === 'ok');
  const need = (r, missing) => { if (r.error) errors.push(r.error); else if (r.v === null && missing) errors.push(missing); return r.v ?? null; };
  const out = { inputs: JSON.parse(keyOf(inputsOf(project, x))), computedAt: now.toISOString(), app: APP_VERSION, tool: `MEMBRANE-01 (KPA Library ${MEMBRANE_COMMIT.slice(0, 7)})`,
    R: null, quantity: 'total', used: a.method, kind: KIND[a.method] || null, note: '', window: null, blank: null, marker: null, rejected: null, flagged: false, warnings,
    sigma: null, sigmaSm: null, uRel: null, geometry: null, sigmaError: null };

  if (a.method === 'manual') {
    out.R = need(typed(a.manualR, 'Resistance'), 'Type a resistance.');
    out.note = 'typed by the user, not determined from this spectrum';
    out.marker = out.R;
  } else if (a.method === 'point') {
    const r = ok.find(o => o.rowId === a.pointRow), blank = need(typed(a.blank, 'Cell resistance', { zero: true }));
    if (!r) errors.push('Select a usable row in a plot or in the table, then press "Use selected row".');
    else {
      Object.assign(out, { R: r.re - (blank || 0), blank, marker: r.re, note: `Z′ at line ${r.line}${r.f ? `, f = ${+r.f.toPrecision(5)} Hz` : ''}` });
      // Z′ of a point well above the axis contains more than an ohmic resistance
      if (Math.abs(r.im) > 0.1 * Math.abs(r.re)) { out.flagged = true; warnings.push(`At this point |Z″| is ${(100 * Math.abs(r.im / r.re)).toFixed(0)} % of Z′: it is not a purely resistive point.`); }
    }
  } else if (['auto', 'hf', 'arc'].includes(a.method)) graphical(a, ok, out, errors, need);
  else errors.push('Choose a method.');
  if (errors.length) return { errors };
  if (!(out.R > 0)) return { errors: [`The resistance is ${Number.isFinite(out.R) ? `${+out.R.toPrecision(5)} Ω` : 'not a number'}; it must be more than zero.`] };
  geometryResult(a.geometry, out);
  return { result: out };
}

/* The points in order of falling frequency; the first place where −Z″ has risen to a maximum and fallen again by 30 % while
   Z′ grew by at least half that maximum: an arc. A blocking cell only rises. -> {top, low} (indices) or null */
export function arcIn(points, from = 0) {
  const y = points.map((p, i) => { const w = points.slice(Math.max(0, i - 1), i + 2).map(q => q.y).sort((a, b) => a - b); return points.length < MIN_AUTO || w.length < 3 ? p.y : w[1]; });
  let top = from;
  for (let i = from + 1; i < y.length; i++) {
    if (y[i] > y[top]) top = i;
    else if (y[top] > 0.05 * Math.abs(points[top].x) && y[i] < 0.7 * y[top] && points[i].x - points[from].x > 0.5 * y[top]) {
      let low = i;
      for (let k = i; k < y.length && y[k] < y[top]; k++) if (y[k] < y[low]) low = k;
      return { top, low, open: y[low] / y[top] };           // open: how much of the arc is missing at its low-frequency end
    }
  }
  return null;
}

function graphical(a, ok, out, errors, need) {
  const fmin = need(typed(a.fmin, 'Lowest frequency')), fmax = need(typed(a.fmax, 'Highest frequency')), blank = need(typed(a.blank, 'Cell resistance', { zero: true }));
  const hasF = ok.length > 0 && ok.every(r => r.f > 0), take = a.method === 'arc' && a.take === 'diam' ? 'diam' : 'total';
  if ((fmin || fmax) && !hasF) errors.push('This spectrum has no frequencies, so a frequency window cannot be used.');
  if (fmin && fmax && fmin >= fmax) errors.push('The lowest frequency must be below the highest.');
  if (blank && take === 'diam') errors.push('An arc diameter does not contain the cell resistance: leave that field empty.');
  if (errors.length) return;
  const used = ok.filter(r => (!fmin || r.f >= fmin) && (!fmax || r.f <= fmax));
  if (used.length < 3) { errors.push(`Only ${used.length} usable point${used.length === 1 ? '' : 's'}${fmin || fmax ? ' in the frequency window' : ''}; at least 3 are needed.`); return; }
  if (a.method === 'auto' && used.length < MIN_AUTO) { errors.push(`Only ${used.length} points: the automatic method needs at least ${MIN_AUTO} to tell an arc from a straight line. Choose a method yourself, or use a measured point.`); return; }
  const spectrum = { f: hasF ? ok.map(p => p.f) : null, x: ok.map(p => p.re), y: ok.map(p => -p.im) }, opt = { ...(fmin ? { fmin } : {}), ...(fmax ? { fmax } : {}) };
  const r = membraneResistance(spectrum, { method: a.method, take, ...opt, ...(blank ? { blank } : {}) });
  if (r.error) { errors.push(r.error); return; }
  // the tool can miss an arc (no low-frequency line, cable inductance) and then answers with the series resistance
  const line = r.s ? r.s.x.map((x, i) => ({ x, y: r.s.y[i] })) : [], missed = r.arc ? null : arcIn(line);
  if (a.method === 'auto' && missed && !(r.used === 'spike' && missed.open < 0.1)) {
    errors.push('The spectrum shows an arc whose low-frequency end the automatic method cannot determine; it would report the series resistance instead. Fit a circuit, or use a measured point at the low-frequency end of the arc.');
    return;
  }
  // the low-frequency end can be cut off before the tool sees an arc: compare with one arc fitted to the same points
  const seen = !r.arc && !missed && hasF ? lookForArc({ f: r.s.f, x: r.s.x, y: r.s.y }) : null, arcAt = seen?.arc && `${+seen.arc.f.toPrecision(2)} Hz${seen.arc.inside ? '' : ', below the measured frequencies'}`;
  if (a.method === 'auto' && seen?.arc) {
    errors.push(`Two readings are possible: the points follow an arc that is cut off at its low-frequency end (top near ${arcAt}), and the high-frequency end alone would be the series resistance R_s. The automatic method does not decide this. Measure to lower frequency, fit a circuit and tick the membrane resistor, or choose "High-frequency intercept" if you know that the membrane is R_s.`);
    return;
  }
  // the tool falls back to the intercept when it finds no arc: that is another quantity, so it is refused here
  if (a.method === 'arc' && r.used !== 'arc') { errors.push('No complete arc was found (an arc needs a maximum and a minimum of −Z″ inside the window). Use another method or window.'); return; }
  const f = used.map(p => p.f), marker = r.used === 'arc' && r.arc ? r.arc.hi : r.R + (blank || 0);
  Object.assign(out, { R: r.R, quantity: take, used: r.used, kind: KIND[r.used] || r.used, note: r.note, flagged: !!r.flagged, blank, marker,
    window: { fmin, fmax, points: used.length, fLow: hasF ? Math.min(...f) : null, fHigh: hasF ? Math.max(...f) : null },
    rejected: r.rejected ? { R: r.rejected.R, used: r.rejected.used } : null });
  const warn = t => { out.flagged = true; out.warnings.push(t); };
  if (r.warning) out.warnings.push(...r.warning.split('; '));
  if (/last point/.test(r.note)) warn('−Z″ never becomes positive: Z′ of the last point was used, not an intercept.');
  if (a.method === 'hf' && used.length < MIN_AUTO) warn(`Only ${used.length} points: an arc cannot be recognised.`);
  if (a.method === 'hf' && (r.arc || missed)) warn('An arc is visible, so this is the series resistance (R_s), not the membrane arc.');
  if (a.method === 'hf' && seen?.arc) warn(`The points follow an arc that is cut off at its low-frequency end (top near ${arcAt}): this is the series resistance (R_s) at the high-frequency end; the arc is not included.`);
  else if (seen && !seen.match && r.used !== 'spike') warn(`The points do not follow a resistor with a blocking electrode (misfit ${(100 * seen.chi).toPrecision(2)} % of |Z|), which this reading assumes: check in a circuit fit what the high-frequency end contains.`);
  if (r.arc && r.arcIdx && r.used !== 'hf' && arcIn(line, r.arcIdx.cusp)) warn('There is another arc at lower frequency. This resistance ends at the first arc and does not contain the second.');
  // intercept or line through the first points: compare with the R + CPE (+ L) model of the same tool
  if (r.used === 'hf' && !r.arc && !missed && hasF && used.length >= 6) {
    const m = membraneResistance(spectrum, { method: 'fit', ...opt });
    if (m.used === 'fit' && m.fit?.chi < 0.05 && Math.abs(m.R / (r.R + (blank || 0)) - 1) > 0.05) warn(`An R + CPE model of the same points gives ${+m.R.toPrecision(4)} Ω, more than 5 % away: the first points are curved or inductive, so the intercept is uncertain.`);
  }
  if (!hasF) warn('No frequencies: the high-frequency end was guessed from the shape of the curve.');
}

/* conductivity of out.R with the typed geometry g, written into out */
export function geometryResult(g, out) {
  const geo = GEOMETRY[g.kind];
  if (!geo) { out.sigmaError = 'Choose the geometry to get a conductivity.'; return; }
  const v = { kind: g.kind }, bad = [], missing = [];
  for (const [k, [name]] of Object.entries(geo.fields)) { const t = typed(g[k], name); if (t.error) bad.push(t.error); else if (t.v === null) missing.push(name.toLowerCase()); else v[k] = t.v; }
  for (const [k, name] of Object.entries(geo.u)) { const t = typed(g[k], `${name} uncertainty`, { zero: true, below: 100 }); if (t.error) bad.push(t.error); else if (t.v !== null) v[k] = t.v; }
  if (missing.length) bad.unshift(`Missing: ${missing.join(', ')}.`);
  if (bad.length) { out.sigmaError = bad.join(' '); return; }
  const c = conductivity(out.R, v);
  if (c.error || !(c.sig > 0)) { out.sigmaError = c.error || 'The conductivity could not be calculated.'; return; }
  const given = Object.keys(geo.u).filter(k => v[k] !== undefined);
  Object.assign(out, { geometry: v, sigma: c.sig, sigmaSm: c.sig * 100, uRel: given.length ? c.uRel : null, uFrom: given.map(k => geo.u[k].toLowerCase()) });
  if (v.thick < 1 || v.thick > 5000) out.warnings.push(`Thickness ${v.thick} µm is unusual for a membrane: check the unit.`);
  if (given.length && given.length < Object.keys(geo.u).length) out.warnings.push(`The uncertainty covers only: ${out.uFrom.join(', ')}.`);
}
