// The rules behind the screens: what counts as own work, what an example would replace, comparison.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject } from '../src/project.mjs';
import { hasOwn, replaced } from '../src/ui/examples.mjs';
import { sideBySide } from '../src/suite/compare_view.mjs';

test('own work: a file that is not a demo, or a typed setting; a demo as loaded is not', () => {
  const p = newProject(), demo = { cv: { A: '1' } }; assert.equal(hasOwn(p, demo), false);
  p.files.push({ source: 'demo' }); p.forms.cv = { A: '1' }; assert.equal(hasOwn(p, demo), false);
  p.forms.cv.A = '2'; assert.equal(hasOwn(p, demo), true); p.forms.cv.A = '1'; p.files.push({ source: 'paste' }); assert.equal(hasOwn(p, demo), true);
});
test('an example replaces an untouched example without a question, and names every typed value it would replace', () => {
  const a = { E: '100', geo: 'disc', L: '2' }, b = { E: '150', geo: 'strip', L: '2' }; assert.deepEqual(replaced(a, b, [a, b]), []);
  const got = replaced({ ...a, E: '77' }, b, [a, b]); assert.deepEqual(got.find(([k]) => k === 'E'), ['E', '77', b.E]); assert.ok(got.every(([, x, y]) => String(x) !== String(y)));
});
test('side by side: a quantity is the same only with name, unit and curve; missing stays empty, remarks stay', () => {
  const v = (name, value, unit, of = '', note = '') => ({ name, value, unit, of, note, se: null });
  const t = sideBySide([{ values: [v('R', 1, 'Ω'), v('V', 2, 'mV', 'a', 'exploratory')] }, { values: [v('R', 3, 'kΩ'), v('V', 4, 'mV', 'a')] }]);
  assert.equal(t.length, 3); assert.deepEqual(t.map(r => r.cells.map(c => c?.value ?? null)), [[1, null], [2, 4], [null, 3]]); assert.equal(t[1].cells[0].note, 'exploratory');
  assert.equal(sideBySide([{ values: [v('P', 1, 'V'), v('P', 2, 'V')] }]).length, 2, 'equal names in one result are both kept');
});
