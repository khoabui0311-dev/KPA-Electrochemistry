// Recovery copies, the technique a file belongs to, the scan rate measured from the time column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecovery, leftBehind } from '../src/recovery.mjs';
import { techniqueOf, takes, sortFiles } from '../src/ui/route.mjs';
import { suggestMapping, statedMeta } from '../src/suite/columns.mjs';

const mpt = (technique, head, rows) => ['EC-Lab ASCII FILE', 'Nb header lines : 6', '', technique, '', head.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
/* a triangle between -1 and 1 V; rates: mV/s of each half sweep */
const sweeps = (rates, noise = 0) => { const out = []; let t = 100, E = -1, d = 1; for (const v of rates) { for (let k = 0; k < 200; k++) { out.push([t.toFixed(5), E.toFixed(5), (E + noise * Math.sin(7 * k)).toFixed(6), (0.1 * d).toFixed(3)]); E += 0.01 * d; t += 10 / v; } d = -d; } return out; };
const CV = ['time/s', 'control/V', 'Ewe/V', '<I>/mA'], cv = (rates, noise, head = CV) => mpt('Cyclic Voltammetry', head, sweeps(rates, noise));
const EIS = mpt('Potentio Electrochemical Impedance Spectroscopy', ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm'], [[1000, 10, 1], [100, 11, 2], [10, 12, 3]]), GCD = mpt('Galvanostatic Cycling with Potential Limitation', ['time/s', 'Ewe/V', 'I/mA'], [[0, 0.1, 1], [1, 0.2, 1], [2, 0.3, 1]]);
const rate = (text, name = 'a.mpt') => statedMeta(name, text, suggestMapping(text, 'cv'));

function fake() {
  const disk = new Map(), locks = new Set(), said = [];
  const open = (id, text, extra = {}) => createRecovery({ id, wait: 5, make: () => ({ name: id, about: '', text: text() }), changed: o => said.push(o), locks: { hold: async n => { locks.add(n); }, held: async () => [...locks] },
    store: async () => ({ list: async () => [...disk.values()].map(({ text, ...c }) => c), get: async i => disk.get(i) ?? null, put: async c => { disk.set(c.id, c); }, remove: async i => { disk.delete(i); }, ...extra }) });
  return { disk, locks, said, open };
}
const later = ms => new Promise(r => { setTimeout(r, ms); });

test('a copy follows a change, holds the latest state, and goes when the work is saved', async () => {
  const f = fake(); let text = 'one'; const r = f.open('a', () => text);
  r.touch(); text = 'two'; r.touch(); assert.equal(r.pending(), true); await later(30); assert.equal(f.disk.get('a').text, 'two'); assert.ok(f.said.at(-1).at);
  await r.clear(); assert.equal(f.disk.size, 0); assert.deepEqual(f.said.at(-1), {});
  r.touch(); await r.clear(); await later(30); assert.equal(f.disk.size, 0, 'a copy that was still waiting is not written after saving');
  const w = r.flush(); await r.clear(); await w; assert.equal(f.disk.size, 0, 'nor one that was being written');
});
test('the copy counts as kept only when it holds the latest state; a failure stays until a copy is written', async () => {
  const f = fake(); let hold = null, bad = false; const r = f.open('a', () => 'x', { put: async c => { if (bad) throw new Error('quota'); if (hold) await hold; f.disk.set(c.id, c); } });
  r.touch('one'); assert.deepEqual(f.said.at(-1), { pending: true }); assert.equal(await r.flush(), true); assert.ok(f.said.at(-1).at); const n = f.said.length; r.touch('one'); assert.equal(f.said.length, n, 'nothing new'); await later(30);
  let go; hold = new Promise(q => { go = q; }); r.touch('two'); const w = r.flush(); await later(5); r.touch('three'); go(); await w; assert.deepEqual(f.said.at(-1), { pending: true }, 'the copy of "two" does not hold "three"'); hold = null; await later(30); assert.ok(f.said.at(-1).at);
  bad = true; r.touch('four'); assert.equal(await r.flush(), false); r.touch('five'); assert.match(f.said.at(-1).error.message, /quota/); bad = false; await r.flush(); assert.ok(f.said.at(-1).at); await r.clear();
});
test('only copies without a living window are offered, newest first; old ones go', async () => {
  const f = fake(), a = f.open('a', () => 'x'), b = f.open('b', () => 'y'); await a.flush(); await b.flush(); assert.deepEqual(await b.offers(), []);
  f.locks.delete('kpa-recovery-a'); assert.deepEqual((await b.offers()).map(c => c.id), ['a']); assert.equal((await b.get('a')).text, 'x');
  const day = 864e5, r = leftBehind([{ id: 'p', at: 0 }, { id: 'q', at: 39 * day }, { id: 'r', at: 40 * day }], [], 40 * day); assert.deepEqual([r.offer.map(c => c.id), r.expired], [['r', 'q'], ['p']]);
});
test('a full or missing storage is said and does not stop the app', async () => {
  const f = fake(), r = f.open('a', () => 'x', { put: async () => { throw new Error('quota'); } }); await r.flush(); assert.match(f.said.at(-1).error.message, /quota/); await r.clear();
  const none = createRecovery({ id: 'n', make: () => ({}), changed: o => f.said.push(o), store: async () => { throw new Error('storage is off'); }, locks: { hold: async () => {}, held: async () => [] } });
  await none.flush(); assert.match(f.said.at(-1).error.message, /storage is off/); await assert.rejects(none.offers()); await none.clear();
});
test('a file is sent where its columns and header say; a file that says nothing stays', () => {
  assert.deepEqual([EIS, cv([10, 10]), GCD, 'E (V),I (mA)\n0.1,1\n0.2,2\n', mpt('Open Circuit Voltage', ['time/s', 'Ewe/V'], [[0, 1], [1, 1]])].map(t => techniqueOf(t)), ['eis', 'cv', 'gcd', null, null]);
  assert.equal(techniqueOf('Frequency (Hz),Re(Z) (ohm),Im(Z) (ohm)\n1000,1,2\n100,2,3\n'), 'eis'); assert.equal(techniqueOf(mpt('Cyclic Voltammetry', ['time/s', 'x'], [[0, 1], [1, 1]])), null, 'no offer that leads nowhere');
  assert.deepEqual([['cat', 'cv'], ['rfb', 'gcd'], ['cat', 'gcd'], ['eis', null], ['eis', 'cv'], ['cv', 'eis'], ['cv', 'gcd'], ['piezo', 'eis']].map(a => takes(...a)), [true, true, true, true, false, false, false, false]);
  const g = sortFiles([EIS, cv([10, 10]), 'nothing', null, EIS], 'eis', t => { if (!t) throw new Error('unreadable'); return t; }); assert.deepEqual(g.map(x => [x.id, x.items.length]), [['eis', 4], ['cv', 1]]);
});
test('the scan rate is measured from full sweeps, and only when the file does not state it', () => {
  assert.deepEqual(rate(cv([50, 50, 50])), { meta: { rate: '50' }, from: { rate: 'measured from the time column' } });
  assert.equal(rate(cv([10.3, 10.3])).meta.rate, '10.3', 'not rounded to a usual value');
  assert.equal(rate(cv([5, 5], 0.004)).meta.rate, '5', 'the noise of the measured potential does not matter');
  assert.equal(rate(cv([5, 5], 0, ['time/s', 'x', 'Ewe/V', '<I>/mA'])).meta.rate, '5', 'without a control column, from the potential');
  assert.equal(rate(cv([10, 20])).meta.rate, undefined, 'two rates in one file'); assert.equal(rate(cv([10, 10], 0, ['time', 'control/V', 'Ewe/V', '<I>/mA'])).meta.rate, undefined, 'a time without a unit');
  assert.equal(rate(cv([10, 10]), 'a_20mVs-1.mpt').from.rate, 'from the file name'); assert.equal(rate(cv([10, 10]).replace('Nb header lines : 6\n\n', 'Nb header lines : 6\ndE/dt  20.000\n').replace('\n\ntime/s', '\ndE/dt unit  mV/s\ntime/s')).from.rate, 'from the file header');
});
