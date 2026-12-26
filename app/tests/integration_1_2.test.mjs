// Excel (#34), Piezo-EIS (#33) and simulation studies (#35) in one project: what none of the three could test alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newProject, add, run, csv } from './suite_util.mjs';
import { rawBook, rowsXml } from './io_util.mjs';
import { freqs, arc, csv as eisCsv } from './synthetic.mjs';
import { suggest, decodeBytes } from '../src/importer.mjs';
import { addImport } from '../src/project.mjs';
import { setCircuit, fitNow } from '../src/fit.mjs';
import { addDatasets, dataOf, remap } from '../src/suite/datasets.mjs';
import { suggestMapping } from '../src/suite/columns.mjs';
import { storeResult, isStale } from '../src/suite/workflow.mjs';
import { workflow, TECHS } from '../src/suite/registry.mjs';
import { formOfCase } from '../src/suite/simulation.mjs';
import { resultCsv, resultRecord, figureSource } from '../src/suite/output.mjs';
import { collect, exportFile } from '../src/io/export_data.mjs';
import { openWorkbook } from '../src/io/xlsx.mjs';
import { openSource } from '../src/io/sources.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { newOptions } from '../src/export_figure.mjs';
import { QUALIFIED } from '../src/mpr.mjs';
import { LIBRARY_COMMIT, LIBRARY_PINS, SIM_LIBRARY_COMMIT } from '../src/version.mjs';

const enc = t => new TextEncoder().encode(t), cells = text => text.trim().split('\n').map((l, i) => l.split(',').map(c => (i ? +c : c))), PIN = f => LIBRARY_PINS[`toolbox/${f}.mjs`].commit;
const store = async (p, id, form) => { const r = await run(p, id, form); assert.equal(r.errors, undefined, r.errors?.join()); const { prepared, ...x } = r; return storeResult(p, workflow(id), prepared, x); };
const kept = r => JSON.parse(JSON.stringify([r.values, r.tables, r.figures, r.maps, r.warnings, r.limit, r.digest, r.app, r.inputs]));
/* fast: 1D gel layer, open at the top; kC on an open electrode is the case without a resolved voltage */
const LAYER = { ...formOfCase('charged'), geo: '1d', nz: '24', levels: '10', hold: '10', rest: '5', d_side: false, d_free: false, d_top: true }, OPEN = { ...LAYER, ...formOfCase('eutecto'), geo: '1d', nz: '24', levels: '10', hold: '5', rest: '2', d_side: false, d_free: false, d_top: true };
async function piezoEis(p, bytes, name, sheet) {
  await openSource(name, bytes);
  const [x] = await addImport(p, { name, bytes, source: 'file', settings: { ...suggest(decodeBytes(name, bytes, sheet)), ...(sheet ? { sheet } : {}) } });
  setCircuit(x.fit, 'R1-p(R2,C1)'); x.fitResult = fitNow(p, x).result; assert.ok(x.fitResult);
  const form = { fit: x.id, model: 'interface', Rb: 'R1', Rp: 'R2', Q: 'C1', cell: 'symmetric', geo: 'stack', L: '2', A: '4' }, wf = workflow('pz-eis'); form.okFit = wf.fields.find(f => f.k === 'okFit').options(form, p)[0][0];
  return { x, r: await store(p, 'pz-eis', form) };
}
const text = () => eisCsv(freqs(1e6, 1, 10), arc(50, 1000, 1e-5)), other = () => eisCsv(freqs(1e6, 1, 10), arc(80, 400, 1e-5));

test('a workbook sheet gives the same Piezo-EIS result as a text file, and only that sheet', async () => {
  const book = await rawBook({ 'gel A': rowsXml(cells(text())), 'gel B': rowsXml(cells(other())) }), a = await piezoEis(newProject(), enc(text()), 'gel.csv'), p = newProject(), b = await piezoEis(p, book, 'gels.xlsx', 'gel A');
  assert.deepEqual(b.r.values, a.r.values); assert.ok(Math.abs(b.r.values.find(v => /onductivity/.test(v.name)).value / (0.05 / 50) - 1) < 1e-6);
  assert.notDeepEqual((await piezoEis(newProject(), book, 'gels.xlsx', 'gel B')).r.values, a.r.values);
  assert.match(JSON.stringify(b.r.tables.find(t => t.title === 'Sources').rows), /gel A/);
  const saved = JSON.parse(saveProject(p)); assert.equal(saved.version, 4); assert.deepEqual(saved.libraryPins, LIBRARY_PINS);
  const { project: q, notes } = await openProject(JSON.stringify(saved)), r = q.results[0]; assert.deepEqual(kept(r), kept(b.r)); assert.equal(isStale(q, workflow('pz-eis'), r), false); assert.ok(!notes.some(n => /another version/.test(n)), notes.join());
});
test('a recording from a workbook is compared with the model as from text; a new sign makes the comparison out of date', async () => {
  const t = Array.from({ length: 60 }, (_, i) => i * 0.25), body = csv(['Time (s)', 'Voltage (mV)'], t, t.map(x => +(5 * Math.exp(-x / 6)).toFixed(6))), F = { ...LAYER, s_shift: '0', s_from: '1', s_to: '12', s_w: 'points', s_align: 'none', s_scale: 'no' };
  const a = newProject(); await add(a, 'sim', 'piezo', 'rec.csv', body); const ra = await store(a, 'sim-score', F);
  const p = newProject(), bytes = await rawBook({ rec: rowsXml(cells(body)) }); await openSource('rec.xlsx', bytes);
  const sheetText = decodeBytes('rec.xlsx', bytes, 'rec'), [d] = await addDatasets(p, { name: 'rec.xlsx', bytes, source: 'file', mapping: { ...suggestMapping(sheetText, 'piezo'), sheet: 'rec' }, tech: 'sim', meta: {} }), rb = await store(p, 'sim-score', F);
  assert.deepEqual(rb.values, ra.values); const { project: q } = await openProject(saveProject(p)); assert.equal(isStale(q, workflow('sim-score'), q.results[0]), false);
  const m = structuredClone(d.mapping); m.cols.V.flip = true; const e = q.datasets[0]; remap(q, e, m); assert.equal(dataOf(q, e).cols.V[0], -dataOf(p, d).cols.V[0]); assert.equal(isStale(q, workflow('sim-score'), q.results[0]), true); assert.deepEqual(kept(q.results[0]), kept(rb));
});
test('a voltage fit to one curve of a sheet, beside rows labelled "-": the same numbers as from its own text file, and the mesh warning in every file', async () => {
  const F = { ...LAYER, nz: '40', rest0: '0', ramp: '0.3', hold: '5', rest: '2', mshift: '0', fit_kap: true }, t = Array.from({ length: 60 }, (_, i) => i * 0.12), V = t.map(x => +(40 * Math.exp(-x / 3)).toFixed(6)), H = ['Time (s)', 'Voltage (mV)'];
  const a = newProject(); await add(a, 'sim', 'piezo', 'rec.csv', csv(H, t, V)); const ra = await store(a, 'sim-volt', F);
  const p = newProject(), bytes = await rawBook({ rec: rowsXml([[...H, 'Sample'], ...t.map((x, i) => [x, V[i], 'A']), ...t.map((x, i) => [x, -3 * V[i], '-'])]) }); await openSource('rec.xlsx', bytes);
  const made = await addDatasets(p, { name: 'rec.xlsx', bytes, source: 'file', mapping: { ...suggestMapping(decodeBytes('rec.xlsx', bytes, 'rec'), 'piezo'), sheet: 'rec', group: { col: 2 } }, tech: 'sim', meta: {} }), d = made.find(x => x.mapping.group.value === 'A'); assert.equal(made.length, 2);
  for (const x of made) if (x !== d) x.techs.sim = false; const rb = await store(p, 'sim-volt', F);
  assert.equal(dataOf(p, d).cols.V.filter(Number.isFinite).length, 60); assert.deepEqual(rb.values, ra.values); assert.deepEqual(rb.warnings, ra.warnings);
  const W = /fitted values take up this error of the mesh/; assert.ok(rb.warnings.some(w => W.test(w))); assert.match(resultCsv(rb, false), W); assert.match(resultRecord(rb, false), W); assert.match(JSON.stringify(collect(p, {}).sheets.map(s => s.rows)), W);
  const { project: q } = await openProject(saveProject(p)); assert.deepEqual(kept(q.results[0]), kept(rb)); assert.equal(isStale(q, workflow('sim-volt'), q.results[0]), false);
});
test('a voltage that is not resolved is marked in every way out: CSV, record, Excel, CSV zip, figure, map, reopened project', async () => {
  const p = newProject(), r = await store(p, 'sim-map', { ...OPEN, mapT: '1', q_psi: true }), s = await store(p, 'sim-run', OPEN); p.name = '=1+1';
  for (const x of [r, s]) {
    assert.ok(x.limit); for (const sep of [',', ';']) assert.match(resultCsv(x, false, sep), /VOLTAGE NOT RESOLVED/); assert.equal(JSON.parse(resultRecord(x, false)).limit, x.limit);
    for (const v of x.values.filter(q => q.unit === 'mV' && q.value !== null)) assert.match(v.note, /voltage not resolved/);
  }
  const { sheets, results } = collect(p, {}); assert.equal(results, 2);
  for (const q of sheets.filter(k => k.name !== 'Provenance')) { const flat = JSON.stringify(q.rows); assert.match(flat, /VOLTAGE NOT RESOLVED/); assert.match(flat, /SIMULATED/); assert.match(flat, /exploratory/); }
  const book = await openWorkbook(new Uint8Array((await exportFile(sheets, 'book', 'x')).data)); assert.ok(book.sheets.every(k => !k.error)); assert.equal(book.sheets.filter(k => /VOLTAGE NOT RESOLVED/.test(k.text)).length, 2);
  const zip = Buffer.from((await exportFile(sheets, 'csv', 'x')).data).toString('latin1'); assert.equal(zip.match(/VOLTAGE NOT RESOLVED/g)?.length, 2);
  const src = figureSource([{ name: 'map', map: r.maps.find(m => m.field === 'psi'), result: r }, { name: 'curve', figure: s.figures[0], result: s }]);
  for (const k of ['r0', 'r1']) { const f = src.build({ ...newOptions(), kind: k, heightMm: 120, widthMm: 160 }); assert.equal(f.errors, undefined, f.errors?.join()); assert.match(f.svg.replace(/<metadata[\s\S]*?<\/metadata>/, ''), /ot resolved/i); assert.match(f.metadata.scienceTools, new RegExp(SIM_LIBRARY_COMMIT)); }
  const { project: q } = await openProject(saveProject(p)); q.results.forEach((x, i) => { assert.deepEqual(kept(x), kept(p.results[i])); assert.equal(isStale(q, workflow(x.workflow), x), false); });
});
test('each result names the Library commit of its own tool, in every file', async () => {
  const p = newProject(); await piezoEis(p, enc(text()), 'gel.csv'); await store(p, 'sim-run', LAYER); const C = TECHS.find(t => t.id === 'gcd'); for (const f of C.demo().slice(0, 1)) await add(p, 'gcd', f.kind, f.name, f.text, f.meta); await store(p, 'gcd-rate', { type: 'cap', setup: '2E', per: 'none', rest: false });
  const want = { 'pz-eis': PIN('kpa_piezo_eis'), 'sim-run': PIN('kpa_pzsim_analysis'), 'gcd-rate': PIN('kpa_gcd') }, P = collect(p, {}).sheets.at(-1).rows; assert.equal(new Set(Object.values(want)).size, 3);
  for (const r of p.results) { const c = want[r.workflow]; assert.equal(r.inputs.library, c); assert.ok(resultCsv(r, false).includes(`KPA Library commit,${c}`)); assert.doesNotMatch(resultCsv(r, false), /two Library commits/); assert.equal(P.find(l => l[1] === r.title && l[3] === c)?.[3], c); }
  assert.deepEqual(P[1], ['KPA Library commit', LIBRARY_COMMIT, ...Object.entries(LIBRARY_PINS).map(([f, v]) => `${f.split('/').pop()}: ${v.commit}`)]);
  const says = collect(p, { tech: 'piezo', only: true, data: false }).contents.results; assert.deepEqual(says.map(q => q.what), [p.results[0].title]); assert.deepEqual(says[0].of, [`${p.spectra[0].name} (EIS fit)`], 'the fit a result was made from is named in its sheet, so the export says it'); assert.ok(p.results[0].tables.some(q => q.rows.some(l => l.includes(p.spectra[0].name))));
  // the engine that the simulation calls beside the pinned file is the copy of the common commit
  const lock = JSON.parse(readFileSync(new URL('../../library.lock.json', import.meta.url), 'utf8')); assert.equal(lock.blobs['toolbox/kpa_pzsim.mjs'], '0c8985bfeadc2b81bfc2a2c90030abd0e9e3634f'); assert.deepEqual(Object.fromEntries(Object.entries(LIBRARY_PINS).map(([f, v]) => [f, v.commit])), lock.pins); for (const [f, v] of Object.entries(LIBRARY_PINS)) assert.equal(lock.blobs[f], v.blob);
});
test('every saved project of an earlier version opens with its values, is saved as version 3 again, and no .mpr version counts as compared', async () => {
  for (const v of ['m1', 'rc1', 'rc2', 'rc3', 'rc4', 'pz_eis_1']) {
    let t; try { t = readFileSync(new URL(`../../fixtures/synthetic/project/saved_by_${v}.kpa.json`, import.meta.url), 'utf8'); } catch { continue; }
    const o = JSON.parse(t), { project: p } = await openProject(t), n = JSON.parse(saveProject(p)); assert.equal(n.version, 3, v); assert.deepEqual(n.files, o.files); assert.deepEqual(n.results, o.results ?? []);
    o.spectra.forEach((x, i) => { assert.deepEqual(n.spectra[i].result, x.result, v); assert.deepEqual(n.spectra[i].fitResult ?? null, x.fitResult ?? null, v); }); (o.series || []).forEach((x, i) => assert.deepEqual(n.series[i].result, x.result, v));
  }
  assert.equal(QUALIFIED.length, 0);
});
