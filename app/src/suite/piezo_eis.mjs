// Piezoionic cell: time scales and transport from a circuit fit made under EIS. All science: PIEZO-EIS-01. The user chooses
// the fit, says what its elements are, and confirms it; the confirmation names one fit with its values, so a new fit, another
// choice or another element asks again. Nothing is taken over by itself, and nothing is written back to EIS.
import { impedanceTransport, transientDiffusivity, ionDiffusivities, LIMITS } from '../../lib/kpa_piezo_eis.mjs';
import { isStale, refuse } from './workflow.mjs';
import { isFitStale } from '../fit.mjs';
import { LIBRARY_PINS } from '../version.mjs';
import { checksum, isEdited, doubtOf } from '../integrity.mjs';

const FILE = 'toolbox/kpa_piezo_eis.mjs', PIN = LIBRARY_PINS[FILE];
const TOOL = `PIEZO-EIS-01, KPA Library ${PIN.commit.slice(0, 7)}`, fin = Number.isFinite;
const cap = t => `${t[0].toUpperCase()}${t.slice(1)}`, at = t => t.slice(0, 19).replace('T', ' ');
const fitOf = (p, form) => p?.spectra.find(x => x.id === form.fit && x.fitResult) || null;
const names = (r, re) => [...new Set((r?.params || []).map(q => q.key.split('.')[0]))].filter(n => re.test(n)).map(n => [n, n]);
const TIMES = { taud: 'Decay time τ_d', taur: 'Rise time τ_r' }, timeIn = (r, k) => r.values.find(v => v.name === TIMES[k] && fin(v.value) && v.value > 0);
/* EIS judges the match of a fit; its own limit is asked again because a circuit with every value fixed gets no remark there */
const misses = f => !f.quality.ok || !(f.chi <= f.limit);
/* the text a confirmation stands for: another value, fit or role gives another one */
const fitToken = (x, form) => (x && form.model && form.Rb && form.Q && (form.model !== 'interface' || form.Rp) ? `fit-${checksum(JSON.stringify([x.id, x.fitResult, form.model, form.Rb, form.model === 'interface' ? form.Rp : '', form.Q]))}` : null);
/* 'name (remark)' of the tool -> both parts, so that the remark stands beside the value */
export const labelOf = t => { const m = t.match(/^(.*?) \((.*)\)$/); return m ? [m[1], m[2]] : [t, '']; };
const isTau = f => f.tauFrom === 'result', arc = f => f.model === 'interface';

export const impedanceWorkflow = sources => {
  const timed = p => (p?.results || []).filter(r => sources.some(w => w.id === r.workflow) && (timeIn(r, 'taud') || timeIn(r, 'taur'))), resultOf = (p, form) => timed(p).find(r => r.id === form.tau) || null, tauToken = r => (r ? `tau-${r.id}-${r.digest.slice(0, 16)}` : null);
  return {
    id: 'pz-eis', title: 'Impedance: time scales, transport', tool: TOOL, library: { file: FILE, ...PIN }, verb: 'Calculate',
    about: 'What a circuit fit of the impedance says about the cell: conductivity, double layer, interface and voltmeter time constants, and, with further statements, diffusion coefficients. Make the fit under EIS first.',
    fields: [
      { type: 'head', label: 'Circuit fit' },
      { k: 'fit', label: 'Fit of the spectrum', type: 'select', req: true, def: '', options: (f, p) => (p?.spectra || []).filter(x => x.fitResult).map(x => [x.id, `${x.id} · ${x.name} · ${x.fitResult.circuit}${isFitStale(p, x) ? ' (cannot be used: out of date)' : misses(x.fitResult) ? ' (cannot be used: the curve misses the points)' : ''}`]), help: 'Fits of this project, made under EIS.' },
      { k: 'model', label: 'Model of the cell', type: 'select', req: true, def: '', options: [['interface', 'gel in series with an interface arc'], ['blocking', 'gel in series with blocking electrodes']] },
      { k: 'Rb', label: 'Resistance of the gel', type: 'select', req: true, def: '', options: (f, p) => names(fitOf(p, f)?.fitResult, /^R\d/) },
      { k: 'Rp', label: 'Resistance of the interface', type: 'select', req: true, def: '', options: (f, p) => names(fitOf(p, f)?.fitResult, /^R\d/), show: arc },
      { k: 'Q', label: 'Double layers', type: 'select', req: true, def: '', options: (f, p) => names(fitOf(p, f)?.fitResult, /^(CPE|C)\d/) },
      { k: 'okFit', label: 'I confirm this fit and these elements', type: 'select', req: true, def: '', options: (f, p) => { const x = fitOf(p, f), t = fitToken(x, f); return t ? [[t, `yes: ${x.id}, fitted ${at(x.fitResult.computedAt)}`]] : []; }, help: 'Asked again after a new fit or another choice.' },
      { type: 'head', label: 'Cell' },
      { k: 'cell', label: 'Electrodes', type: 'select', req: true, def: '', options: [['symmetric', 'two equal electrodes'], ['other', 'different electrodes, or a third one']] },
      { k: 'geo', label: 'Geometry', type: 'select', req: true, def: 'none', options: [['none', 'not given'], ['stack', 'gel between two electrodes'], ['plane', 'strip, electrodes side by side']] },
      { k: 'L', label: 'Thickness of the gel', unit: 'mm', type: 'num', pos: true, req: true, show: f => f.geo !== 'none' }, { k: 'd', label: 'Gap between the electrodes', unit: 'mm', type: 'num', pos: true, req: true, show: f => f.geo === 'plane' }, { k: 'w', label: 'Width of the strip', unit: 'mm', type: 'num', pos: true, req: true, show: f => f.geo === 'plane' },
      { k: 'A', label: 'Area of one electrode', unit: 'cm²', type: 'num', pos: true, help: 'Between two electrodes it is also the cross-section of the gel.' }, { k: 'uk', label: 'Standard error of the geometry', unit: '% of σ', type: 'num', min: 0, max: 100, show: f => f.geo !== 'none' },
      { k: 'Rin', label: 'Input resistance of the voltmeter', unit: 'MΩ', type: 'num', pos: true }, { k: 'T', label: 'Temperature', unit: '°C', type: 'num', min: -273 },
      { type: 'head', label: 'Electrode reaction (optional)', show: arc },
      { k: 'couple', label: 'Reaction', type: 'select', def: '', options: [['redox', 'both species dissolved'], ['metal', 'metal and its ion']], show: arc }, { k: 'n', label: 'Electrons n', type: 'num', pos: true, int: true, show: arc }, { k: 'c', label: 'Concentration of the reacting species', unit: 'mmol/L', type: 'num', pos: true, show: arc, help: 'Both species at this concentration.' },
      { type: 'head', label: 'Voltage transient (optional)' },
      { k: 'tauFrom', label: 'Rise and decay time', type: 'select', req: true, def: 'none', options: [['none', 'not used'], ['result', 'from a result of this project'], ['typed', 'typed']] },
      { k: 'tau', label: 'Result', type: 'select', req: true, def: '', show: isTau, options: (f, p) => timed(p).map(r => [r.id, `${r.id} · ${r.title}${r.kept ? ` (${r.label || 'kept'})` : ''} · ${at(r.computedAt)}`]) },
      { k: 'okTau', label: 'I confirm that it belongs to this cell', type: 'select', req: true, def: '', show: isTau, options: (f, p) => { const r = resultOf(p, f); return r ? [[tauToken(r), `yes: ${r.id}${timeIn(r, 'taud') ? `, τ_d = ${+timeIn(r, 'taud').value.toPrecision(4)} s` : ''}${timeIn(r, 'taur') ? `, τ_r = ${+timeIn(r, 'taur').value.toPrecision(4)} s` : ''}`]] : []; } },
      { k: 'taud', label: 'Decay time τ_d', unit: 's', type: 'num', pos: true, show: f => f.tauFrom === 'typed' }, { k: 'taur', label: 'Rise time τ_r', unit: 's', type: 'num', pos: true, show: f => f.tauFrom === 'typed' },
      { k: 'Lion', label: 'Distance the ions cross', unit: 'mm', type: 'num', pos: true, show: f => f.tauFrom !== 'none', help: 'For D = L²/(π² τ_d): the thickness between two electrodes, the gap of a strip.' }, { k: 'ell', label: 'Drainage length', unit: 'mm', type: 'num', pos: true, show: f => f.tauFrom !== 'none', help: 'For D ~ ℓ²/τ_r: how far the liquid flows to leave the pressed zone.' },
      { type: 'head', label: 'Salt (optional)', show: f => f.tauFrom !== 'none' },
      { k: 'salt', label: 'Salt in the gel', type: 'select', def: '', options: [['1:1', 'one dissolved 1:1 salt, neutral gel']], show: f => f.tauFrom !== 'none', help: 'Needed to split the conductivity into the two ions.' }, { k: 'cs', label: 'Salt concentration', unit: 'mol/L', type: 'num', pos: true, req: true, show: f => f.tauFrom !== 'none' && f.salt === '1:1' }, { k: 'x', label: 'Ionicity', type: 'num', pos: true, req: true, show: f => f.tauFrom !== 'none' && f.salt === '1:1', help: 'Measured over Nernst–Einstein conductivity; 1 only if the ions move independently.' },
      { k: 'bulk', label: 'I take the decay as diffusion of the salt over this distance', type: 'bool', show: f => f.tauFrom !== 'none' && f.salt === '1:1', help: 'An assumption: the recording alone does not show it.' },
    ],
    linked(p, form) {
      const errors = [], x = fitOf(p, form), r = isTau(form) ? resultOf(p, form) : null, imp = x && p.imports.find(i => i.id === x.importId), file = imp && p.files.find(f => f.id === imp.fileId);
      if (!x) errors.push('The chosen fit is no longer in the project.');
      else if (isFitStale(p, x)) errors.push(isEdited(p, `${x.id}.fitResult`, x.fitResult) ? `The saved fit of ${x.name} is not verified: fit again under EIS.` : `The fit of ${x.name} is out of date: fit again under EIS.`);
      else if (!x.fitResult.search.ok) errors.push(`The fit of ${x.name} did not end well: ${x.fitResult.search.notes.join(' ')}`);
      else if (misses(x.fitResult)) errors.push(`The fit of ${x.name} does not match its points: ${x.fitResult.quality.notes.join('; ') || `rms residual ${(100 * x.fitResult.chi).toPrecision(3)} % of |Z|, limit ${(100 * x.fitResult.limit).toPrecision(2)} %`}. Nothing is derived from it. The fit stays under EIS: look at the residuals there; the circuit, the frequency range and the points left out are your choice.`);
      const w = r && sources.find(q => q.id === r.workflow), old = r && isStale(p, w, r);
      if (isTau(form) && !r) errors.push('The chosen result is no longer in the project.'); else if (old) errors.push(`The result ${r.id} (${r.title}) is out of date: calculate it again.`);
      const f = x?.fitResult, time = k => { const v = r && timeIn(r, k); return v ? { value: v.value, se: v.se ?? null, note: v.note } : null; };
      return { errors,
        data: { fit: f && { id: x.id, name: x.name, file: file?.name, sha256: file?.sha256, at: f.computedAt, tool: f.tool, library: f.inputs.library, matches: !misses(f), circuit: f.circuit, params: f.params, window: f.window, notes: [...f.quality.notes, ...f.ident.notes, ...(f.quality.passed || []), ...(doubtOf(p, `${x.id}.fitResult`, f)?.why || [])] },
          tau: r && { id: r.id, title: r.title, tool: r.tool, library: r.inputs.library, at: r.computedAt, digest: r.digest, files: r.inputs.datasets.map(d => [d.id, r.names[d.id], d.sha256]), warnings: r.warnings.length, taud: time('taud'), taur: time('taur') } },
        signature: { fit: x ? { id: x.id, at: f.computedAt, sum: checksum(JSON.stringify(f)), sha256: file?.sha256 ?? null, usable: !isFitStale(p, x) } : null, tau: r ? { id: r.id, digest: r.digest, usable: !old } : null } };
    },
    run({ linked: { fit, tau } }, p, R) {
      const cm = v => (fin(v) ? v / 10 : null), stack = p.geo === 'stack', plane = p.geo === 'plane', typed = p.tauFrom === 'typed', T = fin(p.T) ? p.T + 273.15 : null;
      if (T !== null && !(T > 0)) refuse('The temperature must be above −273.15 °C.');
      if (stack && !p.A) refuse('Enter Area of one electrode: it is the cross-section of the gel.');
      const k = stack ? cm(p.L) / p.A : plane ? cm(p.d) / (cm(p.w) * cm(p.L)) : null, spacing = stack ? cm(p.L) : plane ? cm(p.d) : null;
      const r = impedanceTransport({ circuit: fit.circuit, params: Object.fromEntries(fit.params.map(q => [q.key, q])), model: p.model, roles: { Rb: p.Rb, Rp: p.Rp || '', Q: p.Q }, fit: { matches: fit.matches, notes: fit.notes }, fmin: fit.window.fLow, fmax: fit.window.fHigh, cell: p.cell, k, ukRel: fin(p.uk) ? p.uk / 100 : null, Rin: fin(p.Rin) ? p.Rin * 1e6 : null, Ae: p.A, n: p.n ?? null, T, c: fin(p.c) ? p.c * 1e-6 : null, couple: p.couple || '', spacing });
      if (r.error) refuse(`${cap(r.error)}.`);
      R.warn(fit.notes.map(t => `Fit ${fit.id}: ${t}`), r.warnings);
      const groups = [['spectrum', r.items]], none = r.withheld.map(q => [q.label, cap(q.reason)]), put = (from, list) => { for (const q of list) R.value(labelOf(q.label)[0], q.value, q.unit, { of: from, se: q.seKind === 'standard-error' ? q.se : null, note: `${q.basis}${labelOf(q.label)[1] && `: ${labelOf(q.label)[1]}`}${q.seKind === 'upper-bound' ? `; ± at most ${+q.se.toPrecision(3)}` : ''}` }); };
      put('spectrum', r.items);
      // the transient
      const time = q => (typed ? (fin(p[q]) ? { value: p[q], se: null } : null) : tau?.[q] || null), td = time('taud'), tr = time('taur');
      if (p.tauFrom !== 'none') {
        if (!td && !tr) refuse(typed ? 'Enter τ_d or τ_r, or choose "not used".' : 'This result has neither τ_d nor τ_r.');
        if (tau?.warnings) R.warn(`The result ${tau.id} has ${tau.warnings} warning${tau.warnings === 1 ? '' : 's'}: read them there.`);
        if (tau?.files.length > 1) R.warn(`The times of ${tau.id} come from ${tau.files.length} recordings together: check that all belong to this cell.`);
        const t = transientDiffusivity({ taud: td?.value, seTaud: td?.se, L: fin(p.Lion) ? p.Lion * 1e-3 : null, taur: tr?.value, seTaur: tr?.se, ell: fin(p.ell) ? p.ell * 1e-3 : null });
        if (t.error) refuse(`${cap(t.error)}.`);
        put('transient', t.items); none.push(...t.withheld.map(q => [q.label, cap(q.reason)])); R.warn(t.warnings); groups.push(['transient', t.items]);
        const D = t.items.find(q => q.id === 'Damb'), s = r.items.find(q => q.id === 'sigma'), split = 'D₊, D₋ and transport numbers', miss = p.salt !== '1:1' ? 'State the salt: only for one dissolved 1:1 salt' : !s ? 'The conductivity is not known (see above)' : !D ? 'The diffusivity from the decay is not known (see above)' : !p.bulk ? 'State that you take the decay as diffusion of the salt' : T === null ? 'Enter the temperature' : null;
        if (miss) none.push([split, miss]);
        else {
          const i = ionDiffusivities({ salt: p.salt, Damb: D.value, seDamb: D.se, sigma: s.value, seSigma: s.se, cSalt: p.cs * 1e-3, ionicity: p.x, T });
          if (i.error) refuse(`${cap(i.error)}.`);
          put('spectrum and transient', i.items); none.push(...i.withheld.map(q => [q.label, cap(q.reason)])); R.warn(i.warnings); groups.push(['spectrum and transient', i.items]);
        }
      }
      const role = { [p.Rb]: 'gel', [p.Rp || '-']: 'interface', [p.Q]: 'double layers' };
      R.table('Taken from the fit', ['Parameter', 'Stated as', 'Value', '±', 'Unit', 'Origin'], r.inputs.map(q => [q.key, role[q.key.split('.')[0]] || 'diffusion', q.value, q.se, q.unit, q.from]), 'Input, not calculated here. The values are those of the fit, for the whole cell.');
      if (td || tr) R.table('Taken from the transient', ['Time', 'Value (s)', '± (s)', 'Origin'], [['τ_d', td], ['τ_r', tr]].filter(q => q[1]).map(([n, q]) => [n, q.value, q.se, typed ? 'typed by you' : `${tau.id} · ${tau.title}${q.note ? `, ${q.note}` : ''}`]), 'Input, not calculated here.');
      R.table('How each value was obtained', ['Quantity', 'From', 'Basis', 'Value', '±', 'Kind of ±', 'Unit', 'Equation'], groups.flatMap(([from, l]) => l.map(q => [labelOf(q.label)[0], from, q.basis, q.value, q.se, { 'standard-error': 'standard error', 'upper-bound': 'upper limit for any correlation', none: 'not known' }[q.seKind], q.unit, q.equation])), 'Derived: follows from the circuit and your statements. Exploratory: also rests on an assumption that these data cannot check.');
      const times = r.items.filter(q => q.unit === 's'), over = (q, t) => (t ? q.value / t.value : null);
      if ((td || tr) && times.length) R.table('Time constants side by side', ['Time constant of the cell', 'Value (s)', 'Divided by τ_d', 'Divided by τ_r'], times.map(q => [q.label, q.value, over(q, td), over(q, tr)]), 'A ratio near 1 does not show the mechanism: change the thickness, the electrodes or the voltmeter and see which time follows.');
      if (none.length) R.table('Not given', ['Quantity', 'Why'], none);
      R.table('Not offered by this method', ['What', 'Why'], LIMITS.map(([a, b]) => [a, cap(b)]));
      R.table('Sources', ['What', 'ID', 'Name', 'Calculated (UTC)', 'Tool', 'KPA Library commit', 'File', 'File SHA-256'], [['circuit fit', fit.id, fit.name, fit.at, fit.tool, fit.library, fit.file, fit.sha256], ...(tau ? tau.files.map(([d, n, h]) => ['transient', `${tau.id} (${d})`, n, tau.at, tau.tool, tau.library, null, h]) : [])]);
      R.method(`Tool: PIEZO-EIS-01 of KPA Library commit ${PIN.commit} (${FILE}, git hash ${PIN.blob}), from code of Thuan PHAM, used with permission.`, `Circuit ${fit.circuit}, fitted from ${+fit.window.fLow.toPrecision(3)} to ${+fit.window.fHigh.toPrecision(3)} Hz; the user stated ${p.Rb} as the gel${p.Rp ? `, ${p.Rp} as the interface` : ''} and ${p.Q} as the double layers.`,
        p.cell === 'symmetric' && 'Two equal electrodes in series: each has half of the interface resistance and twice the capacitance of the cell.', '± from the fit: with one fitted parameter its standard error; with several, an upper limit, because the fit does not give their correlations. Errors of the electrode area, the concentrations and the ionicity are not included.', 'Checked with calculated data only; not compared with a real piezoionic cell.');
    },
  };
};
