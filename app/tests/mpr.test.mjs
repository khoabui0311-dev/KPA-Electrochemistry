// These tests cover the checks and the comparison around the .mpr reader, with tables written by hand. They say nothing
// about real binary files: that needs real .mpr/.mpt pairs from the owner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { QUALIFIED, checkParsed, mprText, comparePair, tableText, pairReport } from '../src/mpr.mjs';
import { suggest, review } from '../src/importer.mjs';
import { LIBRARY_COMMIT } from '../src/version.mjs';

const H = ['mode', 'freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm', 'cycle number'], f4 = Math.fround;
const table = () => ({ header: [...H], rows: [[1, f4(1e5), f4(10.123456), f4(2.5), 1], [1, f4(1e4), f4(20.2), f4(-1.25), 1], [1, f4(1e5), f4(11.1), f4(3.3), 2]], meta: { note: '' } });
// a complete entry; the checksums are made up
const ENTRY = { data: 3, kind: 'eis', library: LIBRARY_COMMIT, columns: H, pairs: ['a', 'b', 'c'].map(c => ({ mpr: c.repeat(64), mpt: c.repeat(64) })), owner: 'A', checkedBy: 'B', date: '2026-01-01' };
const mods = [{ name: 'VMP Set', ver: 10 }, { name: 'VMP data', ver: 3, date: '01/02/24' }];
const reader = (p, m = mods) => ({ parse: () => p, modules: () => m });
const mpt = (rows, head = 'freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number\t') => `EC-Lab ASCII FILE\nNb header lines : 4\n\n${head}\n${rows.map(r => r.map(v => v.toExponential(7)).join('\t')).join('\n')}\n`;
const same = () => table().rows.map(r => r.slice(1)), run = (rows, p = table(), head) => comparePair(p, checkParsed(p, mods), mpt(rows, head));

test('.mpr import is off: no version is qualified', () => {
  assert.equal(QUALIFIED.length, 0); assert.throws(() => mprText('a.mpr', null, { reader: reader(table()) }), /switched off.*data version 3.*Export as text/);
});
test('unknown columns, several data modules, incomplete and non-impedance files are refused by name', () => {
  const bad = (change, m) => { const p = table(); change(p); return () => mprText('a.mpr', null, { reader: reader(p, m), qualified: [{ data: 3 }] }); };
  assert.throws(bad(p => { p.header[0] = 'column 599'; }), /unknown column: column 599/); assert.throws(bad(p => { p.meta.note = 'the file is incomplete: it holds 2 of the 3 points'; }), /incomplete/);
  assert.throws(bad(p => { p.header[1] = 'time/s'; }), /no column freq/); assert.throws(bad(p => { p.header[0] = 'Re(Z)/Ohm 2'; }), /occurs 2 times/); assert.throws(bad(() => {}, [mods[1], mods[1]]), /2 data modules/);
  assert.throws(bad(() => {}, [{ ...mods[1], ver: 11 }]), /data version 11/); assert.throws(() => mprText('a.mpr', new TextEncoder().encode('BIO-LOGIC MODULAR FILE')), /no data module/);
});
test('a qualified version would go through the normal import with every digit, the sign and the cycles', () => {
  const t = mprText('a.mpr', null, { reader: reader(table()), qualified: [ENTRY] }), r = review(t, suggest(t)); assert.equal(t, tableText(table()));
  assert.ok(r.ready); assert.deepEqual(r.rows.map(x => [x.f, x.re, x.im, x.cycle]), table().rows.map(x => [x[1], x[2], -x[3], x[4]])); assert.equal(r.spectra.length, 2);
});
test('comparison: equal files agree; every kind of difference is found', () => {
  assert.deepEqual(run(same()).problems, []);
  const ch = fn => { const r = same(); fn(r); return run(r).problems.join(); };
  assert.match(ch(r => { r[1][0] *= 1.00001; }), /record 2 \(frequency\)/); assert.match(ch(r => { r[2][1] += 0.001; }), /record 3 \(Re/); assert.match(ch(r => { r[0][2] *= -1; }), /record 1 \(Im/);
  assert.match(ch(r => { r[2][3] = 1; }), /cycle numbers differ, first at record 3/); assert.match(ch(r => { r.pop(); }), /different number of records: 3 in \.mpr, 2 in \.mpt/); assert.match(ch(r => { r.reverse(); }), /differ/);
  assert.match(run(same(), table(), 'freq/kHz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number\t').problems.join(), /units in \.mpt: kHz/);
  const p = table(); p.header[4] = 'Ns'; assert.match(run(same(), p).problems.join(), /cycle number cannot be compared: none in \.mpr/);
  assert.match(pairReport(new Uint8Array(5), '', '1'), /NOT READ/);
});
