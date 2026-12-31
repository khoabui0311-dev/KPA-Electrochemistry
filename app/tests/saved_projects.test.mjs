// Projects of earlier versions, also with the piezoionic part that 2.1.0 no longer has; and the Library commit of every result.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newProject, add, run } from './suite_util.mjs';
import { storeResult, isStale } from '../src/suite/workflow.mjs';
import { removeDataset } from '../src/suite/datasets.mjs';
import { workflow, TECHS } from '../src/suite/registry.mjs';
import { resultCsv } from '../src/suite/output.mjs';
import { collect } from '../src/io/export_data.mjs';
import { saveProject, openProject, stateText } from '../src/project_file.mjs';
import { removeSpectra } from '../src/project.mjs';
import { QUALIFIED } from '../src/mpr.mjs';
import { LIBRARY_COMMIT, LIBRARY_PINS } from '../src/version.mjs';

const saved = v => readFileSync(new URL(`../../fixtures/synthetic/project/saved_by_${v}.kpa.json`, import.meta.url), 'utf8'), byId = l => [...(l || [])].sort((a, b) => +a.id.slice(1) - +b.id.slice(1));
const store = async (p, id, form) => { const r = await run(p, id, form); assert.equal(r.errors, undefined, r.errors?.join()); const { prepared, ...x } = r; return storeResult(p, workflow(id), prepared, x); };

test('each result names the Library commit of its own tool, in every file', async () => {
  const p = newProject(); for (const id of ['gcd', 'cat']) for (const f of TECHS.find(t => t.id === id).demo()) await add(p, id, f.kind, f.name, f.text, f.meta);
  await store(p, 'gcd-rate', { type: 'cap', setup: '2E', per: 'none', rest: false }); await store(p, 'cat-stab', {});
  const want = { 'gcd-rate': LIBRARY_PINS['toolbox/kpa_gcd.mjs'].commit, 'cat-stab': LIBRARY_COMMIT }, P = collect(p, {}).sheets.at(-1).rows; assert.equal(new Set(Object.values(want)).size, 2);
  for (const r of p.results) { const c = want[r.workflow]; assert.equal(r.inputs.library, c); assert.ok(resultCsv(r, false).includes(`KPA Library commit,${c}`)); assert.equal(P.find(l => l[1] === r.title && l[3] === c)?.[3], c); }
  assert.deepEqual(P[1], ['KPA Library commit', LIBRARY_COMMIT, ...Object.entries(LIBRARY_PINS).map(([f, v]) => `${f.split('/').pop()}: ${v.commit}`)]);
  const lock = JSON.parse(readFileSync(new URL('../../library.lock.json', import.meta.url), 'utf8')); assert.deepEqual(Object.fromEntries(Object.entries(LIBRARY_PINS).map(([f, v]) => [f, v.commit])), lock.pins); for (const [f, v] of Object.entries(LIBRARY_PINS)) assert.equal(lock.blobs[f], v.blob);
});
test('every saved project of an earlier version opens with its values, is saved as version 3 again, and no .mpr version counts as compared', async () => {
  for (const v of ['m1', 'rc1', 'rc2', 'rc3', 'rc4', 'pz_eis_1', '2.0.1']) {
    const t = saved(v), o = JSON.parse(t), { project: p } = await openProject(t), n = JSON.parse(saveProject(p)); assert.equal(n.version, 3, v); assert.deepEqual(n.files, o.files); assert.deepEqual(byId(n.results), byId(o.results)); assert.deepEqual(byId(n.datasets), byId(o.datasets)); assert.deepEqual(n.forms, o.forms ?? {});
    o.spectra.forEach((x, i) => { assert.deepEqual(n.spectra[i].result, x.result, v); assert.deepEqual(n.spectra[i].fitResult ?? null, x.fitResult ?? null, v); }); (o.series || []).forEach((x, i) => assert.deepEqual(n.series[i].result, x.result, v));
  }
  assert.equal(QUALIFIED.length, 0);
});
test('a project with piezoionic data: the rest works, the note says what is not shown, and nothing of it is lost by working and saving', async () => {
  const o = JSON.parse(saved('2.0.1')), { project: p, notes } = await openProject(saved('2.0.1')), say = notes.join(' ');
  assert.match(say, /no piezoionic part: 2 recordings and 3 results of it are not shown\. They stay in the project file/); assert.match(say, /still usable: polarization\./);
  assert.deepEqual(p.datasets.map(d => d.kind), ['cv', 'iv']); assert.deepEqual(p.results.map(r => r.workflow), ['cv-storage']); assert.equal(isStale(p, workflow('cv-storage'), p.results[0]), false); assert.ok(p.spectra[0].fitResult);
  // the export of the whole project holds what is shown
  assert.deepEqual(collect(p, {}).contents.data, ['gel', 'cv_100mVs', 'polarization']);
  // new work, and everything else removed: the old part keeps its files, and new numbers do not collide with it
  await add(p, 'cv', 'cv', 'new.csv', 'E (V),I (mA)\n0,1\n1,1\n0,-1\n', { rate: '10' }); for (const d of [...p.datasets]) removeDataset(p, d.id); removeSpectra(p, [p.spectra[0].id]); p.results = [];
  const n = JSON.parse(saveProject(p)), old = l => l.filter(x => ['piezo', 'load'].includes(x.kind) || /^(pz|sim)-/.test(x.workflow));
  assert.deepEqual(n.datasets, old(o.datasets)); assert.deepEqual(n.results, old(o.results)); assert.deepEqual(n.files.map(f => f.name), ['press.csv', 'log.csv']);
  const again = await openProject(JSON.stringify(n)); assert.equal(saveProject(again.project, {}, new Date(0)), saveProject(p, {}, new Date(0))); assert.equal(stateText(again.project), stateText(p));
});
test('a project without piezoionic data says nothing about it', async () => { for (const v of ['m1', 'rc4']) assert.doesNotMatch((await openProject(saved(v))).notes.join(), /piezoionic/); });
