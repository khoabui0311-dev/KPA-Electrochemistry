// One project with impedance and every other technique; and the feature table against the tools themselves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newProject } from '../src/project.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { addDatasets } from '../src/suite/datasets.mjs';
import { suggestMapping } from '../src/suite/columns.mjs';
import { prepareRun, execute, storeResult, isStale, formKey } from '../src/suite/workflow.mjs';
import { TECHS, workflow, workflows } from '../src/suite/registry.mjs';
import { suggest } from '../src/importer.mjs';
import { addImport } from '../src/project.mjs';
import { setCircuit, fitNow } from '../src/fit.mjs';
import { freqs, arc, csv } from './synthetic.mjs';
import { resultCsv, resultRecord } from '../src/suite/output.mjs';

const old = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_m1.kpa.json', import.meta.url), 'utf8');

test('every calculation of every technique runs on its example data in one project with old impedance results, which reopens unchanged', async () => {
  const { project: p } = await openProject(old), arcs = csv(freqs(1e6, 1, 10), arc(50, 1000, 1e-5)), [x] = await addImport(p, { name: 'gel.csv', bytes: new TextEncoder().encode(arcs), source: 'file', settings: suggest(arcs) });
  setCircuit(x.fit, 'R1-p(R2,C1)'); x.fitResult = fitNow(p, x).result; const eis = JSON.stringify(p.spectra); assert.ok(p.spectra.some(s => s.result));
  for (const T of TECHS) {
    for (const f of T.demo()) await addDatasets(p, { name: f.name, bytes: new TextEncoder().encode(f.text), source: 'demo', mapping: suggestMapping(f.text, f.kind), tech: T.id, meta: f.meta || {} });
    for (const [k, form] of Object.entries(T.demoForms)) p.forms[workflow(k) ? formKey(workflow(k)) : k] ||= structuredClone(form);
  }
  // what the user has to choose: a model, the load log, and a recording taken over from another technique
  p.forms['cv-kinetics'].model = 'rev'; p.forms.pzlog = { ...p.forms.pzlog, log: p.datasets.find(d => d.techs.piezo && d.kind === 'load').id }; p.datasets.find(d => d.techs.rfb && d.kind === 'timeE').techs.gcd = true;
  // the impedance calculation needs a fit that the user confirms
  { const w = workflow('pz-eis'), f = p.forms['pz-eis'] = { fit: x.id, model: 'interface', Rb: 'R1', Rp: 'R2', Q: 'C1', cell: 'symmetric' }; f.okFit = w.fields.find(q => q.k === 'okFit').options(f, p)[0][0]; }
  const failed = [], done = [];
  for (const wf of workflows) {
    // a calculation of one dataset: the first example that it accepts; the ticks stay as they were
    const mine = p.datasets.filter(d => d.techs[wf.tech] && wf.kinds?.includes(d.kind)), tries = [null, ...mine]; let why = '';
    for (const only of tries) {
      for (const d of mine) d.techs[wf.tech] = !only || d === only;
      const q = prepareRun(p, wf); if (q.errors) { why = q.errors.join(' '); continue; }
      try { const r = await storeResult(p, wf, q, await execute(wf, structuredClone(q.job))); r.kept = true; done.push(wf.id); why = ''; break; } catch (e) { why = e.message; }
    }
    for (const d of mine) d.techs[wf.tech] = true; if (why) failed.push(`${wf.id}: ${why}`);
  }
  assert.deepEqual(failed, []); assert.equal(done.length, workflows.length);
  const text = saveProject(p), again = await openProject(text), q = again.project; assert.deepEqual(again.notes, (await openProject(old)).notes);
  assert.equal(JSON.stringify(q.spectra), eis); assert.deepEqual(q.results, JSON.parse(JSON.stringify(p.results))); assert.deepEqual(q.datasets, JSON.parse(JSON.stringify(p.datasets)));
  for (const r of q.results) { const wf = workflow(r.workflow); assert.equal(isStale(q, wf, r), false, r.workflow); assert.equal(r.simulated, !!wf.simulated); assert.match(resultCsv(r, false), new RegExp(wf.tool)); const j = JSON.parse(resultRecord(r, false)); assert.equal(j.workflow, r.workflow); assert.equal(/SIMULATED/.test(resultCsv(r, false)), !!wf.simulated); }
  // one changed dataset: exactly the results made from it go out of date, and no value moves
  const d = q.datasets.find(x => q.results.some(r => r.inputs.datasets.some(s => s.id === x.id))), values = JSON.stringify(q.results); d.exclude = [5];
  for (const r of q.results) assert.equal(isStale(q, workflow(r.workflow), r), r.inputs.datasets.some(s => s.id === d.id), r.workflow); assert.equal(JSON.stringify(q.results), values);
});
test('the feature table names every function that the five tools export', async () => {
  const doc = readFileSync(new URL('../../FEATURES.md', import.meta.url), 'utf8'), missing = [];
  for (const lib of ['kpa_cv', 'kpa_gcd', 'kpa_echem_basic', 'kpa_piezo', 'kpa_pzsim', 'kpa_pzsim_analysis']) { const part = doc.split(/^## /m).find(s => s.includes(`${lib}.mjs`)); assert.ok(part, lib); for (const k of Object.keys(await import(`../lib/${lib}.mjs`))) if (!new RegExp(`\\b${k}\\b`).test(part)) missing.push(`${lib}: ${k}`); }
  assert.deepEqual(missing, []);
});
