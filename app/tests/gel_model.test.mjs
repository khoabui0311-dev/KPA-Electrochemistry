// The toy gel: against closed forms, and the mystery gel can always be solved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { START, MEMORY, STORIES, TESTS, play, trial, possible } from '../src/suite/gel_model.mjs';
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`), at = (r, t) => r.V[r.t.findIndex(v => v >= t - 1e-6)];
/* ramp of 0.3 s through dz/dt = du/dt − z/τ, and the slow part through ds/dt = (−3u − s)/τ */
const R = 0.3, z = (t, tau) => (t <= 0 ? 0 : t < R ? tau / R * (1 - Math.exp(-t / tau)) : tau / R * (Math.exp(-(t - R) / tau) - Math.exp(-t / tau))), u = t => Math.min(1, Math.max(0, t / R)), one = (t, ts) => 3 * z(t, 1.5) + 2 * z(t, 8) - 3 * (u(t) - z(t, ts));
test('a gel whose release is the reverse of a press is the sum of its presses and releases', () => {
  const p = { ...START, mirror: 1 }, r = play([[true, 20], [false, 30], [true, 5], [false, 20]], p), sum = t => [[0, 1], [20, -1], [50, 1], [55, -1]].reduce((s, [a, g]) => s + g * one(t - a, MEMORY.medium), 0); for (const t of [0.3, 2, 19, 20.3, 25, 49, 50.3, 54, 60, 74]) near(at(r, t), sum(t), 0.02);
});
test('memory, drift and a weak release do what their switches say', () => {
  const two = m => { const r = play([[true, 20], [false, 30]], { ...START, memory: m }); return Math.abs(at(r, 50)); }; assert.ok(two('short') < 0.1 && two('medium') > 0.4); near(at(play([[false, 60]], { ...START, drift: 1 }), 60), 1, 0.01);
  const dip = m => { const r = play([[true, 20], [false, 5]], { ...START, mirror: m }); return at(r, 20) - at(r, 20.3); }; near(dip(START.mirror) / dip(1), START.mirror, 0.05);
});
test('mystery gel: the stories give one curve, no single test is enough for all, two always are', () => {
  const k = Object.keys(STORIES); k.forEach(q => assert.deepEqual(trial(q).V, trial(k[0]).V)); for (const q of k) { assert.equal(possible(q, []).length, 3); assert.deepEqual(possible(q, ['thick', 'stiff']), [q]); }
  for (const t of Object.keys(TESTS)) assert.ok(k.some(q => possible(q, [t]).length > 1)); assert.notDeepEqual(trial('liquid', 'stiff').V, trial('liquid').V); assert.deepEqual(trial('ions', 'stiff').V, trial('ions').V);
});
