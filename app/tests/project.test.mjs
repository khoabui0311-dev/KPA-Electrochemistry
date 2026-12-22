import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest } from '../src/importer.mjs';
import { newProject, addImport, planRemap, applyRemap, removeSpectra } from '../src/project.mjs';

const enc = t => new TextEncoder().encode(t);
const CSV = 'f/Hz,Re/Ohm,-Im/Ohm,Cycle\n100,5,2,1\n10,6,3,1\n100,7,4,2\n10,8,x,2\n';
const add = (p, text = CSV, name = 'a.csv') => addImport(p, { name, bytes: enc(text), source: 'file', settings: suggest(text) });

test('cycles become spectra; bytes, hash and row identity are kept', async () => {
  const p = newProject(), s = await add(p);
  assert.deepEqual(s.map(x => x.name), ['a (cycle 1)', 'a (cycle 2)']);
  assert.deepEqual(p.files[0].bytes, enc(CSV));
  assert.equal(p.files[0].sha256.length, 64);
  assert.deepEqual(s[1].rows.map(r => [r.rowId, r.status]), [['L4', 'ok'], ['L5', 'quarantined']]);
  assert.deepEqual(p.spectra.map(x => x.slot), [0, 1]);
});
test('a file that still needs an answer is refused', async () => {
  const p = newProject();
  await assert.rejects(add(p, 'f/Hz;Re/Ohm;Im/Ohm\n1,234;5;-2\n'), /decimal/);
  assert.equal(p.files.length, 0);
});
test('a new mapping keeps the identity of the spectra it still has', async () => {
  const p = newProject(), [a, b] = await add(p); await add(p, 'f/Hz,Re/Ohm,Im/Ohm\n1,2,-3\n', 'b.csv');
  a.name = 'mine'; a.renamed = true;
  const st = structuredClone(p.imports[0].settings); st.im.sign = 'im'; st.acknowledged = ['sign:2:im'];
  let plan = planRemap(p, a.importId, st);
  assert.equal(plan.removed.length, 0);
  assert.equal(a.rows[0].im, -2, 'planning changes nothing');
  applyRemap(p, plan, st);
  assert.deepEqual(p.spectra.map(x => x.name), ['mine', 'a (cycle 2)', 'b']);
  assert.equal(p.spectra[0].id, a.id); assert.equal(p.spectra[0].rows[0].im, 2);
  st.cycle.col = null; plan = planRemap(p, a.importId, st);
  assert.deepEqual(plan.removed.map(x => x.id), [b.id]);
  applyRemap(p, plan, st);
  assert.deepEqual(p.spectra.map(x => [x.id, x.rows.length]), [[a.id, 4], [p.spectra[1].id, 1]]);
  removeSpectra(p, [a.id]);
  assert.deepEqual([p.files.length, p.imports.length, p.spectra.length], [1, 1, 1]);
});
