// EIS (#30) and technique (#31) changes in one project: old results of both keep their values and stay out of date beside new ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openProject, saveProject } from '../src/project_file.mjs';
import { seriesRows } from '../src/results.mjs';
import { addDatasets } from '../src/suite/datasets.mjs';
import { suggestMapping } from '../src/suite/columns.mjs';
import { prepareRun, execute, formKey, storeResult, isStale } from '../src/suite/workflow.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { APP_VERSION } from '../src/version.mjs';

const saved = v => readFileSync(new URL(`../../fixtures/synthetic/project/saved_by_${v}.kpa.json`, import.meta.url), 'utf8'), again = async p => (await openProject(saveProject(p))).project;
/* 1 F and 2 Ω at ±20 mA; every 2.4 s, so no switch time is in the file */
const cell = () => { const L = ['time (s),V (V),I (mA)']; for (let t = 0; t < 290; t += 2.4) { const u = t % 96, i = u <= 48 ? 20 : -20; L.push(`${t.toFixed(1)},${((u <= 48 ? u : 96 - u) * 0.02 + i * 0.002).toFixed(6)},${i}`); } return `${L.join('\n')}\n`; };
async function calculate(p) {
  const wf = workflow('gcd-rate'), text = cell(); await addDatasets(p, { name: 'cell.csv', bytes: new TextEncoder().encode(text), source: 'file', mapping: suggestMapping(text, 'gcd'), tech: 'gcd', meta: {} });
  p.datasets.forEach(d => { d.techs.gcd = d.name === 'cell'; }); p.forms[formKey(wf)] = { type: 'cap', setup: '2E', per: 'none', rest: false }; const q = prepareRun(p, wf); assert.equal(q.errors, undefined, q.errors?.join());
  await storeResult(p, wf, q, await execute(wf, structuredClone(q.job))); return p.results.at(-1);
}
const limitsOf = r => { const t = r.tables.find(x => /^Limits/.test(x.title)), k = t.columns.findIndex(c => /^Discharge capacity.*lowest/.test(c)); return t.rows[0].slice(k, k + 2); };

test('an old EIS series and a new charge–discharge result in one project', async () => {
  const old = JSON.parse(saved('rc3')).series[0].result, { project: p } = await openProject(saved('rc3')), r = await calculate(p), q = await again(await again(p));
  assert.deepEqual(q.series[0].result, old); assert.match(seriesRows(q)[1][1], /^OUT OF DATE/); assert.deepEqual(q.doubts, {});
  const [x] = q.results; assert.equal(x.app, APP_VERSION); assert.deepEqual(x, JSON.parse(JSON.stringify(r))); assert.equal(isStale(q, workflow('gcd-rate'), x), false);
  const [lo, hi] = limitsOf(x), want = 0.96 / 3.6; assert.ok(lo < want && want < hi && hi - lo < 0.1 * want, `${lo} to ${hi}`);
});
test('old technique results stay out of date and unchanged beside a new one', async () => {
  const old = JSON.parse(saved('rc4')).results, { project: p } = await openProject(saved('rc4')); await calculate(p); const q = await again(p);
  for (const o of old) { const r = q.results.find(x => x.id === o.id); if (!r) { assert.equal(o.workflow, 'gcd-rate', 'only the calculation done again replaces its old result'); continue; } assert.deepEqual(r, o); assert.equal(isStale(q, workflow(r.workflow), r), true); }
  assert.equal(isStale(q, workflow('gcd-rate'), q.results.find(x => x.workflow === 'gcd-rate' && x.app === APP_VERSION)), false);
});
