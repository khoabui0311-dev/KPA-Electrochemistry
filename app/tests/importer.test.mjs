import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeBytes, suggest, suggestColumns, review } from '../src/importer.mjs';
import { Instr } from '../lib/kpa_instrument_io.mjs';
import { Memb } from '../lib/kpa_membrane.mjs';

const dir = new URL('../../fixtures/synthetic/import/', import.meta.url);
const read = (name, base = dir) => decodeBytes(name, new Uint8Array(readFileSync(new URL(name, base))));
const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
const near = (a, b, m) => (b === null ? assert.equal(a, null, m) : assert.ok(Math.abs(a - b) <= 1e-10 * Math.abs(b) + 1e-12, `${m}: ${a} vs ${b}`));

/* the manifest's settings, as a user would enter them */
function answer(s, m) {
  if (!m) return s;
  s.decimal = m.decimal;
  for (const r of ['f', 're', 'im']) if (m[`${r}_col`] !== undefined) Object.assign(s[r], { col: m[`${r}_col`], unit: m[`${r}_unit`] });
  s.im.sign = m.im_sign === 'negative_imaginary' ? 'neg' : 'im';
  if (m.f_col === undefined) s.nyquistOnly = true;
  return s;
}
for (const c of manifest.cases) test(`fixture ${c.id}: every row has the expected status, reason and values`, () => {
  const text = read(c.path.split('/').pop()), guess = suggest(text);
  if (c.expected_status === 'reject_header') {
    const r = review(text, guess);
    assert.equal(r.ready, undefined); assert.match(r.problems[0].text, /says its header has 8 lines/);
    return;
  }
  assert.equal(guess.delimiter, c.delimiter);
  const first = review(text, guess);
  assert.deepEqual(first.table.header, c.headers);
  // files that need no answer are read right on the first try; the others are held back until answered
  assert.equal(first.ready === true, c.expected_status === 'review_then_confirm' || c.expected_status === 'review_dispositions_then_confirm', first.problems.map(p => p.text).join());
  const r = review(text, answer(guess, c.settings));
  assert.equal(r.rows.length, c.rows.length);
  c.rows.forEach((want, i) => {
    const got = r.rows[i], cells = r.table.records[i].cells;
    assert.deepEqual([got.line, got.endLine], want.physical_lines);
    if (want.reason !== 'blank_record') assert.deepEqual(cells, want.raw_tokens);
    const status = { eligible: 'ok', nyquist_only: 'ok', quarantine: 'quarantined' }[want.status] || want.status;
    assert.equal(got.status, status, `line ${got.line}`);
    if (want.status !== 'nyquist_only') assert.equal(got.reason, want.reason);
    if (want.canonical) for (const [k, w] of [['f', 'f_Hz'], ['re', 'Z_re_ohm'], ['im', 'Z_im_ohm']]) near(got[k], want.canonical[w], `line ${got.line} ${k}`);
    if (want.canonical?.cycle) assert.equal(got.cycle, want.canonical.cycle);
  });
});

test('demo .mpt: known impedances, two cycles, trailing tab in the header, technique', () => {
  const text = read('demo_A_blocking_2cycles.mpt', new URL('../demo/', import.meta.url)), r = review(text, suggest(text));
  assert.equal(r.ready, true);
  assert.equal(r.table.header.length, 6);
  assert.match(r.table.meta.technique, /Impedance/);
  assert.deepEqual(r.spectra.map(s => [s.cycle, s.rows.length]), [[1, 41], [2, 41]]);
  for (const [k, R] of [25, 20].entries()) for (const p of r.spectra[k].rows) { near(p.re, R, 'Re'); assert.ok(Math.abs(p.im * 2 * Math.PI * p.f * 1e-3 + 1) < 1e-8); }
});
test('the same numbers as the Library reader on a clean file', () => {
  const text = read('demo_A_blocking_2cycles.mpt', new URL('../demo/', import.meta.url)), p = Instr.parse(text), lib = Memb.fromTable(p.header, p.rows).spectra;
  const mine = review(text, suggest(text)).spectra;
  assert.equal(lib.length, 2);
  lib.forEach((s, k) => { assert.deepEqual(mine[k].rows.map(r => r.f), s.f); assert.deepEqual(mine[k].rows.map(r => r.re), s.x); assert.deepEqual(mine[k].rows.map(r => -r.im), s.y); });
});
test('contradicting the file needs a confirmation', () => {
  const text = 'f/Hz,Re/kOhm,-Im/kOhm\n100,5,2\n10,6,3\n', s = suggest(text);
  s.re.unit = 'ohm'; s.im.sign = 'im';
  let r = review(text, s);
  assert.equal(r.ready, false); assert.equal(r.confirms.length, 2);
  s.acknowledged = r.confirms.map(c => c.id);
  assert.equal(review(text, s).ready, true);
  s.re.unit = 'mohm';                                    // a new choice needs a new confirmation
  assert.equal(review(text, s).ready, false);
  r = review('f/Hz,Re/Ohm,Im/Ohm\nkHz,Ohm,Ohm\n1,5,-2\n', suggest('f/Hz,Re/Ohm,Im/Ohm\nkHz,Ohm,Ohm\n1,5,-2\n'));
  assert.match(r.problems[0].text, /column name says Hz but the units line says kHz/);
});
test('pasted text: no header, units line, and columns without units', () => {
  const bare = '1000\t5\t-2\n100\t55\t-50\n', s = suggest(bare);
  assert.equal(s.headerLine, 0);
  assert.deepEqual(review(bare, s).problems.map(p => p.field), ['f', 're', 'im']);
  Object.assign(s.f, { col: 0, unit: 'Hz' }); Object.assign(s.re, { col: 1, unit: 'ohm' }); Object.assign(s.im, { col: 2, unit: 'ohm', sign: 'im' });
  assert.deepEqual(review(bare, s).rows.map(r => [r.f, r.re, r.im]), [[1000, 5, -2], [100, 55, -50]]);
  const units = "Freq Z' -Z''\nkHz Ohm Ohm\n1 5 2\n0.1 55 50\n", r = review(units, suggest(units));
  assert.equal(r.ready, true); assert.equal(r.rows[0].reason, 'units_row'); assert.deepEqual([r.rows[1].f, r.rows[1].im], [1000, -2]);
  assert.equal(review("freq,Z',Z''\n1,5,-2\n", suggest("freq,Z',Z''\n1,5,-2\n")).problems.length, 3, 'units must be chosen');
});
test('frequency restarts are reported and split only on request', () => {
  const f = [1e5, 1e4, 1e3, 100, 10], text = 'f/Hz,Re/Ohm,Im/Ohm\n' + [...f, ...f].map(v => `${v},5,-1`).join('\n'), s = suggest(text);
  assert.equal(review(text, s).spectra.length, 1);
  assert.match(review(text, s).warnings.join(), /jumps back at line 7/);
  s.splitRestarts = true;
  assert.deepEqual(review(text, s).spectra.map(x => x.rows.length), [5, 5]);
});
test('odd files: open quote, header choice out of range, binary formats', () => {
  const q = 'f/Hz,Re/Ohm,Im/Ohm,Note\n100,5,-2,"open\n10,6,-3,ok\n', r = review(q, suggest(q));
  assert.equal(r.nOk, 2); assert.match(r.warnings[0], /never closed/);
  assert.match(review(q, { ...suggest(q), headerLine: 99 }).problems[0].text, /outside the file/);
  assert.equal(suggestColumns(q, { delimiter: ',', headerLine: 1 }).re.col, 1);
  assert.throws(() => decodeBytes('x.mpr', new Uint8Array([1])), /cannot be read .*Export as text/);
  assert.throws(() => decodeBytes('x.xlsx', new Uint8Array([0x50, 0x4b, 3, 4])), /Excel/);
  assert.throws(() => decodeBytes('x.txt', new Uint8Array([65, 0, 66])), /not a text file/);
});
test('M1 review 4, 6: every spelling of an area unit is refused or needs a tick; factors and "1.234" are asked', () => {
  const head = (h, d = ',') => `f/Hz${d}Re ${h}${d}Im ${h}\n100${d}10${d}-1\n10${d}20${d}-2\n`;
  for (const u of ['(ohm*cm2)', '(cm2 ohm)', '(cm²·Ω)', '(Ω∙cm²)', '(Ω•cm²)', '(Ohm sq cm)', '(Ohm) cm2', '/[Ohm] x cm2', '(Ohm m)', '(mm² Ω)', 'area-normalized (Ohm)']) {
    const t = head(u), s = suggestColumns(t, { ...suggest(t), only: { re: 1, im: 2 } }); s.im.sign = 'im';
    const r = review(t, s); assert.equal(r.ready, false, u); assert.ok(r.problems.length || r.confirms.length === 2, u);
  }
  const unit = u => { const t = head(u); return suggestColumns(t, { ...suggest(t), only: { re: 1 } }).re.unit; };
  assert.deepEqual(['(Ω)', '(kΩ)', '(k Ohm)', '(MΩ)', '(mOhm)', '(kilo-ohm)', '(x1000 Ohm)', '(KOhm)'].map(unit), ['ohm', 'kohm', 'kohm', 'Mohm', 'mohm', null, null, null]);
  const eu = 'f/Hz;Re/Ohm;Im/Ohm\n1.000;1.234;-1.100\n', dot = 'f/Hz;Re/Ohm;Im/Ohm\n1.000;0.234;-1.100\n';
  assert.match(review(eu, suggest(eu)).problems[0].text, /1\.234 or 1234/); assert.equal(review(dot, suggest(dot)).ready, true);
});

test('a tab-separated table keeps the tab although "cycle number" contains a space', () => {
  const t = 'freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number\n1e5\t10\t2\t1\n1e4\t11\t3\t1\n1e3\t12\t4\t1', s = suggest(t);
  assert.equal(s.delimiter, '\t'); assert.equal(review(t, s).nOk, 3); assert.equal(suggest(t.replace(/\tcycle number/, '\tcycle').replace(/\t/g, '  ')).delimiter, 'ws');
});
