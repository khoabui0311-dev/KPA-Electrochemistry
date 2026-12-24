// The rules behind the screens: what counts as own work, what an example would replace, how a simulation is ordered, comparison.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../src/project.mjs';
import { hasOwn, replaced } from '../src/ui/examples.mjs';
import { partsOfForm, partOfTab, partOfTable, PARTS } from '../src/suite/groups.mjs';
import { sideBySide } from '../src/suite/compare_view.mjs';
import { shownFields, defaults } from '../src/suite/workflow.mjs';
import { tech } from '../src/suite/registry.mjs';
import { formOfCase } from '../src/suite/simulation.mjs';

test('own work: a file that is not a demo, or a typed setting; a demo as loaded is not', () => {
  const p = newProject(), demo = { cv: { A: '1' } }; assert.equal(hasOwn(p, demo), false);
  p.files.push({ source: 'demo' }); p.forms.cv = { A: '1' }; assert.equal(hasOwn(p, demo), false);
  p.forms.cv.A = '2'; assert.equal(hasOwn(p, demo), true); p.forms.cv.A = '1'; p.files.push({ source: 'paste' }); assert.equal(hasOwn(p, demo), true);
});
test('an example replaces an untouched example without a question, and names every typed value it would replace', () => {
  const a = formOfCase('neutral'), b = formOfCase('plane'); assert.deepEqual(replaced(a, b, [a, b]), []);
  const got = replaced({ ...a, E: '77' }, b, [a, b]); assert.deepEqual(got.find(([k]) => k === 'E'), ['E', '77', b.E]); assert.ok(got.every(([, x, y]) => String(x) !== String(y)));
});
test('the parts of a simulation hold every field exactly once, for every calculation and example', () => {
  for (const wf of tech('sim').workflows) for (const c of ['neutral', 'charged', 'eutecto', 'plane', 'bench']) {
    const fields = shownFields(wf, { ...defaults(wf), ...formOfCase(c) }, newProject()), q = partsOfForm(wf, fields), back = [...q.intro, ...q.input.flatMap(g => g.fields), ...q.run, ...q.validation], keys = l => l.filter(f => f.type !== 'head').map(f => f.k || f.label).sort();
    assert.deepEqual(keys(back), keys(fields), `${wf.id} ${c}`); assert.ok(q.input.length >= 3); assert.ok(PARTS[partOfTab('sim', wf.id)]);
  }
  assert.equal(PARTS[partOfTab('sim', 'sim-conv')], 'Validation'); assert.equal(partOfTable('something new'), 1);
});
test('side by side: a quantity is the same only with name, unit and curve; missing stays empty, remarks stay', () => {
  const v = (name, value, unit, of = '', note = '') => ({ name, value, unit, of, note, se: null });
  const t = sideBySide([{ values: [v('R', 1, 'Ω'), v('V', 2, 'mV', 'a', 'voltage not resolved')] }, { values: [v('R', 3, 'kΩ'), v('V', 4, 'mV', 'a')] }]);
  assert.equal(t.length, 3); assert.deepEqual(t.map(r => r.cells.map(c => c?.value ?? null)), [[1, null], [2, 4], [null, 3]]); assert.equal(t[1].cells[0].note, 'voltage not resolved');
  assert.equal(sideBySide([{ values: [v('P', 1, 'V'), v('P', 2, 'V')] }]).length, 2, 'equal names in one result are both kept');
});
