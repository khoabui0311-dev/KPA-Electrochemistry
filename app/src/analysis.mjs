// Membrane resistance and conductivity of one spectrum. The numbers come from MEMBRANE-01 (membraneResistance,
// conductivity); this module checks the inputs, refuses answers to another question than the one asked, and records
// exactly what was used.
import { membraneResistance, conductivity } from '../lib/kpa_membrane.mjs';
import { APP_VERSION, LIBRARY_COMMIT } from './version.mjs';
import { IMPORTER_VERSION } from './importer.mjs';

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
    library: LIBRARY_COMMIT,
  };
}
const keyOf = inputs => JSON.stringify(inputs);
export const isStale = (project, x) => !!x.result && keyOf(x.result.inputs) !== keyOf(inputsOf(project, x));

/* -> {result} or {errors: [text]} (then there is no resistance to report) */
export function calculate(project, x, now = new Date()) {
  const a = x.analysis, errors = [], warnings = [], ok = x.rows.filter(r => r.status === 'ok');
  const need = (r, missing) => { if (r.error) errors.push(r.error); else if (r.v === null && missing) errors.push(missing); return r.v ?? null; };
  const out = { inputs: JSON.parse(keyOf(inputsOf(project, x))), computedAt: now.toISOString(), app: APP_VERSION, tool: `MEMBRANE-01 (KPA Library ${LIBRARY_COMMIT.slice(0, 7)})`,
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
  geometry(a.geometry, out);
  return { result: out };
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
  const r = membraneResistance({ f: hasF ? ok.map(p => p.f) : null, x: ok.map(p => p.re), y: ok.map(p => -p.im) }, { method: a.method, take, ...(fmin ? { fmin } : {}), ...(fmax ? { fmax } : {}), ...(blank ? { blank } : {}) });
  if (r.error) { errors.push(r.error); return; }
  // the tool falls back to the intercept when it finds no arc: that is another quantity, so it is refused here
  if (a.method === 'arc' && r.used !== 'arc') { errors.push('No complete arc was found (an arc needs a maximum and a minimum of −Z″ inside the window). Use another method or window.'); return; }
  const f = used.map(p => p.f), marker = r.used === 'arc' && r.arc ? r.arc.hi : r.R + (blank || 0);
  Object.assign(out, { R: r.R, quantity: take, used: r.used, kind: KIND[r.used] || r.used, note: r.note, flagged: !!r.flagged, blank, marker,
    window: { fmin, fmax, points: used.length, fLow: hasF ? Math.min(...f) : null, fHigh: hasF ? Math.max(...f) : null },
    rejected: r.rejected ? { R: r.rejected.R, used: r.rejected.used } : null });
  const warn = t => { out.flagged = true; out.warnings.push(t); };
  if (r.warning) out.warnings.push(...r.warning.split('; '));
  if (/last point/.test(r.note)) warn('−Z″ never becomes positive: Z′ of the last point was used, not an intercept.');
  if (a.method === 'hf' && r.arc) warn('An arc is visible, so this is the series resistance (R_s), not the membrane arc.');
  if (!hasF) warn('No frequencies: the high-frequency end was guessed from the shape of the curve.');
}

function geometry(g, out) {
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
