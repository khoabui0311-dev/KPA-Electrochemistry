import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { suggest, decodeBytes } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { calculate, isStale } from '../src/analysis.mjs';
import { setCircuit, fitNow, fitConductivity, isFitStale, isSigmaStale } from '../src/fit.mjs';
import { ensureSeries, calculateSeries } from '../src/series.mjs';
import { resultRows } from '../src/results.mjs';
import { saveProject, openProject, stateText } from '../src/project_file.mjs';

async function demo() {
  const p = newProject();
  for (const [dir, name] of [['../demo/', 'demo_A_blocking_2cycles.mpt'], ['../demo/', 'demo_B_arc.csv'], ['../../fixtures/synthetic/import/', 'A_french_decimal.csv']]) {
    const bytes = new Uint8Array(readFileSync(new URL(dir + name, import.meta.url)));
    await addImport(p, { name, bytes, source: 'file', settings: suggest(decodeBytes(name, bytes)) });
  }
  for (const x of p.spectra.slice(0, 3)) { Object.assign(x.analysis.geometry, { kind: 'through', thick: '50', area: '1', dArea: '2' }); x.result = calculate(p, x).result; }
  const b = p.spectra[2]; setCircuit(b.fit, 'R1-p(R2,CPE1)-CPE2'); b.fit.use = ['R2']; b.fitResult = fitNow(p, b).result; b.fitSigma = fitConductivity(p, b).result;
  p.spectra.slice(0, 3).forEach((x, i) => { x.group = 'M'; x.temp.value = String(30 + 20 * i); }); ensureSeries(p, 'M').settings.source = 'graph'; const sr = calculateSeries(p, 'M'); assert.ok(sr.result, String(sr.errors)); ensureSeries(p, 'M').result = sr.result;
  p.name = 'Série 1';
  return p;
}
const broken = async (change, re) => { const d = JSON.parse(saveProject(await demo())); change(d); await assert.rejects(openProject(JSON.stringify(d)), re); };

test('save, open and save again gives the same project, results and CSV', async () => {
  const p = await demo(), now = new Date(0), text = saveProject(p, { tab: 'results' }, now), { project: q, view, notes } = await openProject(text);
  assert.deepEqual(q, p); assert.deepEqual(notes, []);
  assert.equal(saveProject(q, view, now), text);
  assert.equal(stateText(q), stateText(p)); assert.deepEqual(resultRows(q), resultRows(p));
  assert.ok(q.spectra.slice(0, 3).every(x => !isStale(q, x))); assert.equal(isFitStale(q, q.spectra[2]) || isSigmaStale(q, q.spectra[2]), false); assert.equal(resultRows(q).length, 5);
});
test('old results are kept as saved and marked, never recalculated', async () => {
  const d = JSON.parse(saveProject(await demo()));
  const r = d.spectra[0].result; r.inputs.library = '0'.repeat(40); r.R = 26; r.sigma = 50e-4 / 26; r.sigmaSm = 50e-2 / 26;
  const { project: q, notes } = await openProject(JSON.stringify(d));
  assert.equal(q.spectra[0].result.R, 26); assert.equal(isStale(q, q.spectra[0]), true); assert.equal(isStale(q, q.spectra[1]), false);
  assert.match(notes[0], /marked out of date/);
});
test('a stale result is still stale after reopening', async () => {
  const p = await demo(); p.spectra[1].analysis.geometry.thick = '60';
  const { project: q } = await openProject(saveProject(p));
  assert.deepEqual(q.spectra.slice(0, 3).map(x => isStale(q, x)), [false, true, false]);
});
test('damaged or foreign files are refused with a reason', async () => {
  await assert.rejects(openProject('{"a":'), /damaged/); await assert.rejects(openProject('{}'), /not a KPA/); await assert.rejects(openProject('null'), /not a KPA/);
  await broken(d => { d.version = 99; }, /newer version/);
  await broken(d => { d.files[1].base64 = 'AAAA'; }, /checksum/);
  await broken(d => { d.spectra[0].rows[3].re += 1; }, /differ from its original file/);
  await broken(d => { d.imports[0].settings.f.unit = 'kHz'; }, /cannot be applied|differ/);
  await broken(d => { d.spectra[1].id = d.spectra[0].id; }, /not unique/);
  await broken(d => { d.spectra[0].result.R = 'x'; }, /result of/);
  await broken(d => { d.spectra[0].result.sigma *= 10; }, /result of/);
  await broken(d => { d.spectra[2].fitResult.params[1].value = null; }, /circuit fit of/); await broken(d => { d.spectra[2].fitSigma.R *= 2; }, /result of/);
  await broken(d => { delete d.spectra; }, /parts are missing/);
});
test('a project saved by M1 opens with every value unchanged; graphical results are marked for a new check', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_m1.kpa.json', import.meta.url), 'utf8'), d = JSON.parse(text);
  const { project: q, notes } = await openProject(text);
  assert.deepEqual(q.spectra.map(x => x.result), d.spectra.map(x => x.result)); assert.deepEqual(q.spectra.map(x => x.rows), d.spectra.map(x => x.rows));
  assert.deepEqual(q.spectra.map(x => isStale(q, x)), [true, true, true, true], 'the conductivity tool is a newer one'); { const r = calculate(q, q.spectra[1]).result, was = q.spectra[1].result; assert.deepEqual([r.R, r.sigma, r.uRel], [was.R, was.sigma, was.uRel]); }
  assert.match(notes.join(), /before the checks for missed arcs/);
  assert.match(calculate(q, q.spectra[3]).errors[0], /shows an arc/, 'M1 reported 5 ohm here');
});
