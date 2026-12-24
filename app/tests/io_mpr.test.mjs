// The comparison, its record and the rule for switching a version on, with synthetic files built to the layout the Library
// reader decodes. They show that the check finds differences. They say nothing about real EC-Lab files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { QUALIFIED, checkPair, mprText } from '../src/mpr.mjs';
import { decodeBytes } from '../src/importer.mjs';
import { qualify, entryProblem, pairUp, compareColumns } from '../src/io/mpr_pairs.mjs';
import { Mpr } from '../lib/kpa_instrument_io.mjs';
import { mprFile, mptFile, eisRows, EIS_IDS, EIS_HEAD, enc } from './io_util.mjs';

const pair = async (seed, cycles = 1, { real = true, change = r => r, opt, ver, head = EIS_HEAD } = {}) => { const rows = eisRows(seed, cycles), a = mprFile({ ids: EIS_IDS, rows, ver }), t = mptFile(head, change(rows.map(r => r.slice(1))), opt); return checkPair(a, enc(t), t, 'test', { real }); };

test('import stays off, and every entry of the list must carry its evidence', () => {
  assert.equal(QUALIFIED.length, 0); for (const q of QUALIFIED) assert.equal(entryProblem(q), null);
  const f = mprFile({ ids: EIS_IDS, rows: eisRows(0, 1) }); assert.throws(() => decodeBytes('a.mpr', f), /switched off/); assert.throws(() => mprText('a.mpr', f, { qualified: [{ data: 2 }, { data: 2, kind: 'eis' }] }), /switched off/);
});
test('records: agreement in both decimal styles, no names or values, the EC-Lab version', async () => {
  for (const comma of [false, true]) { const { text, record: r } = await pair(1, 2, { opt: { comma } }); assert.equal(r.result, 'agree', text); assert.match(text, /Result: AGREE/); assert.deepEqual([r.kind, r.data, r.cycles, r.ecLab, r.records.join()], ['eis', 2, 2, '11.43', '18,18']); assert.deepEqual(r.onlyMpr, ['mode']); assert.ok(!JSON.stringify({ ...r, compared: '' }).includes('21.'));   /* the time of the comparison can hold "21." */ }
  const c = compareColumns(Mpr.parse(mprFile({ ids: EIS_IDS, rows: eisRows(1, 1) })), 'freq/Hz\n1\n'); assert.match(c.problem, /not an EC-Lab/);
});
test('every kind of disagreement is found and stops the version', async () => {
  const bad = async (o, re) => { const { text, record } = await pair(1, 2, o); assert.equal(record.result, 'differ', String(re)); assert.match(record.problems.join('; '), re); assert.match(text, /DO NOT AGREE/); };
  await bad({ change: r => { r[3][1] *= 1.00001; return r; } }, /Re\(Z\)\/Ohm differs, first at record 4/); await bad({ change: r => r.map(x => [x[0], x[1], -x[2], x[3]]) }, /-Im\(Z\)\/Ohm differs/); await bad({ change: r => r.slice(1) }, /different number of records: 18 in \.mpr, 17/);
  await bad({ change: r => { r[17][3] = 1; return r; } }, /cycle numbers differ/); await bad({ opt: { digits: 3 } }, /only 4 digits/); await bad({ head: ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm', 'x'] }, /cycle number cannot be compared/);
  const n = await checkPair(enc('BIO-LOGIC MODULAR FILE'), enc('x'), 'x', 'test'); assert.equal(n.record.result, 'not read'); assert.equal(n.record.data, null);
});
test('time, potential and current files are compared on their own columns', async () => {
  const rows = Array.from({ length: 30 }, (_, i) => [2, i * 0.1, Math.fround(i / 7), Math.fround(-i / 3)]), f = mprFile({ ids: [1, 4, 6, 8], rows }), go = head => { const t = mptFile(head, rows.map(r => r.slice(1))); return checkPair(f, enc(t), t, 'test', { real: true }); };
  const { record: r } = await go(['time/s', 'Ewe/V', 'I/mA']); assert.equal(r.result, 'agree', r.problems.join()); assert.equal(r.kind, 'table');
  assert.match((await go(['time/s', 'Ewe/V', '<I>/mA'])).record.problems.join('; '), /<I>\/mA is only in the \.mpt/, 'a similar name is not taken for the same column');
});
test('what is missing is listed; a complete set gives an entry that still needs two names; only checked columns pass', async () => {
  const good = [(await pair(1, 2)).record, (await pair(2)).record, (await pair(3)).record], miss = l => qualify(l).list[0].missing.join('; ');
  assert.match(miss(good.slice(0, 2)), /1 more agreeing pair/); assert.match(miss([good[0], good[0], good[0]]), /2 more/, 'the same pair counts once'); assert.match(miss(good.slice(1)), /more than one cycle/);
  assert.match(miss([...good, (await pair(4, 1, { real: false })).record]), /not stated to be real/); assert.match(miss([...good, (await pair(5, 1, { change: r => r.reverse() })).record]), /1 comparison does not agree/); assert.match(miss([...good.slice(0, 2), { ...good[2], library: 'old' }]), /another version of the reader/);
  assert.equal(qualify([...good, (await pair(6, 1, { ver: 3 })).record]).list.length, 2, 'each data version on its own'); assert.equal(qualify([{}, null]).bad, 2);
  const { entry, missing } = qualify(good).list[0]; assert.deepEqual(missing, []); assert.match(entryProblem(entry), /independent checker/); const q = { ...entry, owner: 'Owner', checkedBy: 'owner ', date: '2026-01-01' }; assert.match(entryProblem(q), /independent/); q.checkedBy = 'Someone else'; assert.equal(entryProblem(q), null); assert.match(entryProblem({ ...q, pairs: q.pairs.slice(1) }), /fewer than 3/);
  const f = mprFile({ ids: EIS_IDS, rows: eisRows(9, 1) }); assert.match(mprText('a.mpr', f, { qualified: [q] }), /^freq\/Hz\tRe\(Z\)\/Ohm\t-Im\(Z\)\/Ohm\tcycle number\n/, 'mode was never compared and is left out');
  assert.throws(() => mprText('a.mpr', mprFile({ ids: EIS_IDS, rows: eisRows(9, 1), ver: 7 }), { qualified: [q] }), /cannot be read|switched off/);
});
test('pairs are found by name, never by guess', () => {
  const f = (...n) => n.map(name => ({ name })), names = r => r.pairs.map(p => p.map(x => x.name)); assert.deepEqual(names(pairUp(f('a.mpr', 'b.mpt'))), [['a.mpr', 'b.mpt']]);
  const r = pairUp(f('a.mpr', 'B.mpr', 'b.mpt', 'c.mpt', 'a.MPT')); assert.deepEqual(names(r), [['a.mpr', 'a.MPT'], ['B.mpr', 'b.mpt']]); assert.deepEqual(r.alone.map(x => x.name), ['c.mpt']);
});
