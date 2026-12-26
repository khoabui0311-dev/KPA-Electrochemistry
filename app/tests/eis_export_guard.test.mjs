// New figures and fit columns from saved results (independent review of #30, CP3): nothing is calculated from parameters that
// are not verified, and a usable result with a warning carries it in the picture itself.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { newProject, addImport } from '../src/project.mjs';
import { suggest } from '../src/importer.mjs';
import { calculate } from '../src/analysis.mjs';
import { setCircuit, fitNow } from '../src/fit.mjs';
import { calculateSeries, ensureSeries, temperaturePanel } from '../src/series.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { buildFigure, newOptions } from '../src/export_figure.mjs';
import { figure } from '../src/figure.mjs';
import { seriesRows } from '../src/results.mjs';
import { freqs, arc, csv } from './synthetic.mjs';

const SIGMA = [0.001402, 0.001947, 0.002706, 0.003675, 0.004599, 0.006249, 0.007794], EIS = ['fitres', 'nyquist', 'bode', 'mod', 'phase'], TEMP = ['sigma', 'arrhenius', 'vtf', 'tempres'];
async function put(p, name, z) { const t = csv(freqs(1e6, 1, 8), z); return (await addImport(p, { name: `${name}.csv`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }))[0]; }
const noisy = f => arc(5, 100, 1e-7, 1e-3)(f).map((v, i) => v * (1 + 0.004 * Math.sin(37 * Math.log(f) + i)));
/* two samples with fits (A, B) and two series of typed resistances (M, N) */
const base = await (async () => {
  const p = newProject();
  for (const n of ['A', 'B']) { const x = await put(p, n, noisy); setCircuit(x.fit, 'R1-p(R2,CPE1)-CPE2'); x.fit.use = ['R2']; x.fitResult = fitNow(p, x).result; }
  for (const g of ['M', 'N']) { for (const [i, s] of SIGMA.entries()) { const x = await put(p, `${g}${20 + 10 * i}`, arc(1, 9, 1e-7)); Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '1' }); Object.assign(x.analysis, { method: 'manual', manualR: String(0.01 / s) }); x.group = g; Object.assign(x.temp, { value: String(20 + 10 * i) }); x.result = calculate(p, x).result; } ensureSeries(p, g).settings.source = 'graph'; p.series.at(-1).result = calculateSeries(p, g).result; }
  return p;
})(), text = saveProject(base);
const open = async (change = () => {}) => { const d = JSON.parse(text); change(d); return (await openProject(JSON.stringify(d))).project; };
const make = (p, kind, o = {}) => buildFigure(p, { ...newOptions(), kind, widthMm: 170, heightMm: 120, ...o }), ids = r => [...r.svg.matchAll(/data-series="([^"]*)"/g)].map(m => m[1]), art = r => [...r.svg.matchAll(/<text class="remark"[^>]*>([^<]*)/g)].map(m => m[1]).join(' ');
const only = (p, ...names) => { p.spectra.forEach(x => { x.visible = names.some(n => x.name.startsWith(n)); }); return p; };

test('a fit that is not verified gives no curve and no residual, with and without checksums', async () => {
  const EDITS = { parameter: r => { r.params.find(q => q.key === 'R2').value *= 3; }, 'fitted R': r => { r.R *= 3; }, 'standard error': r => { r.params[1].se *= 5; }, circuit: r => { r.params[3].value = 0.5; } };
  for (const bare of [false, true]) for (const [name, change] of Object.entries(EDITS)) {
    if (bare && name === 'standard error') continue;                                                     // without a checksum only the limits of an error can be checked
    const p = only(await open(d => { change(d.spectra[0].fitResult); if (bare) delete d.seals; }), 'A'), [x] = p.spectra, saved = JSON.stringify(p.spectra), tag = `${name} ${bare}`;
    const res = make(p, 'fitres'); assert.match(res.errors.join(), /A: the saved fit is NOT VERIFIED, so no residuals/, tag); assert.equal(res.svg, undefined);
    for (const kind of EIS.slice(1)) {
      const r = make(p, kind); assert.ok(ids(r).length && ids(r).every(i => i === x.id), `${tag} ${kind}`); assert.match(art(r), /Fitted curve left out, saved fit NOT VERIFIED: A/); assert.match(r.notes.join(), /NOT VERIFIED/);
      const s = r.metadata.sources[0]; assert.match(s.fit.status, /^NOT VERIFIED/); assert.equal(s.fit.drawn, false); assert.ok(s.fit.why.length); assert.doesNotMatch(r.svg, /class="line"/);
    }
    // the verified neighbour keeps its curve and residuals
    only(p, 'A', 'B'); const y = p.spectra[1].id; assert.deepEqual(ids(make(p, 'fitres')), [`${y}-re`, `${y}-im`]); assert.match(art(make(p, 'fitres')), /Residuals left out, saved fit NOT VERIFIED: A/); assert.deepEqual(ids(make(p, 'nyquist')), [x.id, y, `${y}-fit`]);
    assert.equal(JSON.stringify(p.spectra.map(q => ({ ...q, visible: true }))), JSON.stringify(JSON.parse(saved).map(q => ({ ...q, visible: true }))), 'saved values stay');
    only(p, 'A'); x.fitResult = fitNow(p, x).result; assert.deepEqual(ids(make(p, 'fitres')), [`${x.id}-re`, `${x.id}-im`]); assert.equal(make(p, 'fitres').metadata.sources[0].fit.status, 'current');
  }
});
test('a series that is not verified gives no figure and no fit columns', async () => {
  const EDITS = { Ea: r => { r.arr.Ea *= 2; }, 'ln σ₀': r => { r.arr.lnS0 += 1; r.arr.s0 = Math.exp(r.arr.lnS0); }, T0: r => { r.vtf.T0 += 40; }, 'a point': r => { r.points[2].sigma *= 10; }, warnings: r => { r.warnings = []; } };
  for (const [name, change] of Object.entries(EDITS)) {
    const p = only(await open(d => { change(d.series[0].result); }), 'M'), r0 = JSON.stringify(p.series[0].result);
    for (const kind of TEMP) { const r = make(p, kind); assert.match(r.errors?.join(), /M: the saved series is NOT VERIFIED, so no figure/, `${name} ${kind}`); assert.equal(r.svg, undefined); }
    only(p, 'M', 'N'); for (const kind of TEMP) { const r = make(p, kind); assert.ok(ids(r).length && ids(r).every(i => i.startsWith('N')), kind); assert.match(art(r), /Left out, saved series NOT VERIFIED: M/); assert.equal(r.metadata.sources[0].drawn, false); assert.equal(r.metadata.sources[0].arrhenius, undefined); }
    const [head, ...rows] = seriesRows(p), col = n => head.indexOf(n), M = rows.slice(0, 7), N = rows.slice(7, 14);
    assert.ok(M.every(q => /^NOT VERIFIED/.test(q[1]) && q[col('Conductivity (S/cm)')] > 0 && q[col('Arrhenius fit (S/cm)')] === null && q[col('VTF fit (S/cm)')] === null)); assert.ok(N.every(q => q[1] === 'check' && q[col('Arrhenius fit (S/cm)')] > 0 && q[col('VTF fit (S/cm)')] > 0));
    assert.ok(rows.some(q => q[0] === 'M' && q[3] === 'Ea' && q[4] === p.series[0].result.arr.Ea / 1000), 'the saved parameter is still listed'); assert.equal(JSON.stringify(p.series[0].result), r0);
    // on screen: the saved points, without curves
    for (const kind of TEMP) { const { panel, missing } = temperaturePanel(kind, [{ group: 'M', slot: 0, result: p.series[0].result, edited: true }]); assert.ok(panel.series.every(s => s.id === 'M')); assert.equal(panel.series.length, ['sigma', 'arrhenius'].includes(kind) ? 1 : 0); assert.match(missing.join(), /not verified/); }
  }
});
test('usable results with a warning are drawn, and the warning is in the picture and in the file', async () => {
  const p = only(await open(), 'A'), [x] = p.spectra; assert.equal(x.fitResult.flagged, false); const clean = make(p, 'nyquist'); assert.equal(art(clean), ''); assert.equal(clean.metadata.remarksInFigure, undefined); assert.equal(make(p, 'nyquist', { fits: false }).metadata.sources[0].fit, undefined);
  // a circuit without the arc: does not match, still the user's fit
  setCircuit(x.fit, 'R1-CPE1'); x.fit.use = ['R1']; x.fitResult = fitNow(p, x).result; assert.equal(x.fitResult.quality.ok, false);
  for (const kind of EIS) { const r = make(p, kind); assert.ok(ids(r).some(i => i !== x.id)); assert.match(art(r), /Check the fit, the curve does not match the points: A/); assert.deepEqual(r.metadata.remarksInFigure.length > 0, true); assert.equal(r.metadata.sources[0].fit.status, 'check'); }
  assert.equal(art(make(p, 'nyquist', { fits: false })), '');
  x.fit.fmin = '10'; assert.match(art(make(p, 'fitres')), /Fit OUT OF DATE: A/); assert.match(make(p, 'fitres').metadata.sources[0].fit.status, /^OUT OF DATE/);
  // a series: the evidence and the weak T₀ of the review; then a changed temperature; then a member that is not verified
  only(p, 'M'); for (const kind of TEMP) assert.match(art(make(p, kind)), /VTF not supported over Arrhenius: M Check: T₀ weakly identified: M/);
  p.spectra.find(q => q.name === 'M20').temp.value = '21'; assert.match(art(make(p, 'arrhenius')), /Series OUT OF DATE: M/);
  const q = only(await open(d => { const r = d.spectra.find(s => s.name === 'M20').result; r.R /= 10; r.sigma *= 10; r.sigmaSm *= 10; }), 'M'); assert.match(art(make(q, 'sigma')), /OUT OF DATE \(a conductivity is not verified\): M/);
  // without checksums, and the wrong arc saved by the reviewed version
  const bare = only(await open(d => { delete d.seals; }), 'A', 'M'); assert.match(art(make(bare, 'fitres')), /Fit saved without checksum: A/); assert.match(art(make(bare, 'sigma')), /Series saved without checksum: M/);
  const old = (await openProject(readFileSync(new URL('../../fixtures/synthetic/project/saved_by_rc2.kpa.json', import.meta.url), 'utf8'))).project; assert.match(art(make(old, 'arrhenius')), /OUT OF DATE \(the chosen arcs do not belong together\): M/);
});
test('remarks fit into the picture: wrapped, long names, many samples, and refused when there is no room', () => {
  const panel = { x: { label: 'x (s)' }, y: { label: 'y (V)' }, series: [{ id: 'a', name: 'a', slot: 0, points: [{ x: 0, y: 0 }, { x: 1, y: 2 }] }] }, draw = (remarks, o = {}) => figure({ panels: [structuredClone(panel)], ...(remarks ? { remarks } : {}) }, o);
  assert.equal(draw(null).svg, draw([]).svg); const long = ['Check the fit, the curve does not match the points: a <b> & "c", d', 'x'.repeat(200)], r = draw(long), lines = [...r.svg.matchAll(/<text class="remark" x="5" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]*)/g)];
  assert.ok(lines.length >= 5); assert.ok(lines.every(m => +m[1] <= r.height && +m[1] > r.panels[0].box[3] + 8)); assert.equal(lines.map(m => m[3]).join('').match(/x{3,}/g).join('').length, 200); assert.match(r.svg, /&lt;b&gt; &amp;/);
  assert.throws(() => draw(Array(40).fill('a remark')), /too small for its text \(with the remarks/);
});
