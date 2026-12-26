import test from 'node:test';
import assert from 'node:assert/strict';
import { limits, equalAxes, ticks, ohmUnit, siText } from '../src/scale.mjs';
import { points } from '../src/plots.mjs';
import { styleOf } from '../src/style.mjs';

const row = (rowId, f, re, im, status = 'ok') => ({ rowId, f, re, im, status });
test('Nyquist shows −Im against Re; Bode gives |Z| and the phase of Z', () => {
  const rows = [row('a', 100, 3, -4), row('x', null, null, null, 'quarantined'), row('b', 10, 0, 2)];
  assert.deepEqual(points(rows, 'nyquist').map(p => [p.rowId, p.x, p.y, p.breakBefore]), [['a', 3, 4, false], ['b', 0, -2, true]]);
  assert.deepEqual(points(rows, 'mod').map(p => [p.x, p.y]), [[100, 5], [10, 2]]);
  const ph = points(rows, 'phase').map(p => p.y);
  assert.ok(Math.abs(ph[0] + 53.13010235415598) < 1e-9); assert.equal(ph[1], 90);
  assert.equal(points([row('n', null, 1, -1)], 'mod').length, 0, 'no frequency, no Bode point');
});
test('equal axes: the same ohm per pixel, and nothing is cut off', () => {
  const box = [50, 10, 450, 210], [x, y] = equalAxes([20, 30], [0, 100], box);
  assert.ok(Math.abs((x[1] - x[0]) / 400 - (y[1] - y[0]) / 200) < 1e-12);
  assert.ok(x[0] <= 20 && x[1] >= 30 && y[0] <= 0 && y[1] >= 100);
});
test('limits, ticks and units', () => {
  assert.deepEqual(limits([5, 5]), [4.5, 5.5]);
  assert.deepEqual(ticks([0, 1]), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(ticks([0.9, 1100], 'log'), [1, 10, 100, 1000]);
  assert.ok(ticks([100, 150], 'log').length > 3);
  assert.equal(ohmUnit([0, 5000]).u, 'kΩ'); assert.equal(siText(1e5), '100k'); assert.equal(siText(0.01), '10m');
});
test('the first 64 samples all look different', () => {
  assert.equal(new Set(Array.from({ length: 64 }, (_, i) => { const s = styleOf(i); return s.color + s.marker; })).size, 64);
});
