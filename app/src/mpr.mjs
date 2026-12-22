// Binary EC-Lab .mpr files, read by INSTRUMENT-IO-01 (Mpr). EXPERIMENTAL: a file is imported only if the version of its
// data module is listed in QUALIFIED. A version is added there after real .mpr/.mpt pairs of it agreed in comparePair()
// (app/mpr_check.html). No pair has been checked yet, so the list is empty and no .mpr file can be imported.
import { Mpr } from '../lib/kpa_instrument_io.mjs';
import { suggest, review } from './importer.mjs';

export const QUALIFIED = [];                                                 // e.g. { data: 3, pairs: 'which pairs, checked by whom, when' }
const NEEDED = ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm'], CYCLES = ['z cycle', 'cycle number'];

/* what the reader's table must satisfy; mods = the modules of the file. -> {version, date, cycle: column or null} */
export function checkParsed(p, mods) {
  const data = mods.filter(m => /^VMP data/i.test(m.name));
  if (data.length !== 1) throw new Error(`the file holds ${data.length} data modules; only files with one are read`);
  const note = p.meta?.note || '';
  if (/column code/.test(note) || p.header.some(h => /^column \d+$/.test(h))) throw new Error(`unknown column: ${note || p.header.filter(h => /^column \d+$/.test(h)).join(', ')}`);
  if (/incomplete|more than the/.test(note)) throw new Error(note);
  for (const c of NEEDED) { const n = p.header.filter(h => h === c || h.startsWith(`${c} `)).length; if (n !== 1) throw new Error(n ? `the column ${c} occurs ${n} times` : `there is no column ${c}: this is not an impedance file`); }
  const cyc = CYCLES.filter(c => p.header.includes(c));
  return { version: data[0].ver, date: data[0].date, cycle: cyc.length === 1 ? cyc[0] : null };
}
export function readMpr(bytes, reader = Mpr) { const p = reader.parse(bytes); return { p, info: checkParsed(p, reader.modules(bytes)) }; }

/* the table as text for the normal import (numbers keep every digit); throws unless the version is qualified */
export function mprText(name, bytes, { reader = Mpr, qualified = QUALIFIED } = {}) {
  let r;
  const instead = 'In EC-Lab use "Export as text" and import the .mpt file.';
  try { r = readMpr(bytes, reader); } catch (e) { throw new Error(`${name}: this .mpr file cannot be read (${e.message}). ${instead}`); }
  if (!qualified.some(q => q.data === r.info.version)) throw new Error(`${name}: import of binary .mpr files is switched off, because the reader has not yet been checked against real files of this kind (data version ${r.info.version}). ${instead} You can help: compare one measurement in both formats at /mpr_check.html.`);
  return tableText(r.p);
}
export const tableText = p => [p.header, ...p.rows].map(l => l.join('\t')).join('\n');

/* one measurement in both formats. Record by record in file order. The report holds no measured value and no file name.
   tol: relative; .mpr stores single precision (6e-8) and .mpt prints 7 or more digits. */
export function comparePair(p, info, mptText, tol = 1e-6) {
  const problems = [], s = suggest(mptText), r = review(mptText, s);
  if (r.table?.meta.format !== 'BioLogic EC-Lab text (.mpt)') problems.push('the second file is not an EC-Lab .mpt text file');
  if (r.problems.length) return { agree: false, problems: [...problems, ...r.problems.map(q => q.text)], diffs: null };
  const a = p.rows, b = r.rows.filter(x => x.status !== 'nondata'), col = n => p.header.indexOf(n), [f, re, im] = NEEDED.map(col), n = Math.min(a.length, b.length);
  if (a.length !== b.length) problems.push(`different number of records: ${a.length} in .mpr, ${b.length} in .mpt`);
  if (!n) problems.push('no records to compare');
  if (r.nBad) problems.push(`${r.nBad} records of the .mpt file cannot be used`);
  const units = ['f', 're', 'im'].map(k => s[k].unit);
  if (units.join() !== 'Hz,ohm,ohm') problems.push(`units in .mpt: ${units.join(', ')}; expected Hz, ohm, ohm`);
  const diffs = { f: 0, re: 0, im: 0 }; let first = null;
  for (let i = 0; i < n; i++) {
    if (b[i].status !== 'ok') continue;
    const z = Math.hypot(b[i].re, b[i].im), d = { f: Math.abs(a[i][f] / b[i].f - 1), re: Math.abs(a[i][re] - b[i].re) / z, im: Math.abs(-a[i][im] - b[i].im) / z };
    for (const k of ['f', 're', 'im']) { if (!(d[k] <= diffs[k])) diffs[k] = d[k]; if (first === null && !(d[k] <= tol)) first = { record: i + 1, what: { f: 'frequency', re: 'Re(Z)', im: 'Im(Z)' }[k] }; }
  }
  if (first) problems.push(`the values differ, first at record ${first.record} (${first.what})`);
  const c = info.cycle === null ? -1 : col(info.cycle);
  if (c < 0 || s.cycle.col === null) problems.push(`the cycle number cannot be compared: ${c < 0 ? 'none in .mpr' : ''}${c < 0 && s.cycle.col === null ? ', ' : ''}${s.cycle.col === null ? 'none (or several) in .mpt' : ''}`);
  else { const k = b.findIndex((x, i) => i < n && x.cycle !== a[i][c]); if (k >= 0) problems.push(`the cycle numbers differ, first at record ${k + 1}`); }
  return { agree: !problems.length, problems, diffs, tol, records: [a.length, b.length], cycles: c < 0 ? null : new Set(a.map(x => x[c])).size };
}
export function pairReport(bytes, mptText, app) {
  const head = [`KPA Electrochemistry ${app}: .mpr/.mpt comparison (holds no measured values and no file names)`];
  let r;
  try { r = readMpr(bytes); } catch (e) {
    let mods = []; try { mods = Mpr.modules(bytes); } catch { /* not a .mpr file */ }
    return [...head, 'Result: NOT READ', `Reason: ${e.message}`, ...mods.map(m => `Module ${m.name}: version ${m.ver}`)].join('\n');
  }
  const c = comparePair(r.p, r.info, mptText), pc = v => v.toExponential(1);
  return [...head, `Result: ${c.agree ? 'AGREE' : 'DO NOT AGREE'}`, ...c.problems.map(t => `- ${t}`), `Data module version: ${r.info.version}`, `Columns: ${r.p.header.join(', ')}`,
    ...(c.diffs ? [`Records: ${c.records.join(' and ')}; cycles: ${c.cycles ?? 'unknown'} (column ${r.info.cycle ?? 'none'})`, `Largest relative difference: f ${pc(c.diffs.f)}, Re ${pc(c.diffs.re)}, Im ${pc(c.diffs.im)} (limit ${c.tol})`] : []), ...(r.p.meta.note ? [`Reader note: ${r.p.meta.note}`] : [])].join('\n');
}
