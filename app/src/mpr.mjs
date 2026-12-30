// Binary EC-Lab .mpr files, read by INSTRUMENT-IO-01 (Mpr). EXPERIMENTAL: every import carries a warning, unless the version
// of its data module and its kind are listed in QUALIFIED with all the columns it needs. An entry is written after real
// .mpr/.mpt pairs of the owner agreed (app/mpr_check.html, tools/mpr_qualify.mjs) and someone else repeated it; an entry
// without that evidence does not count (entryProblem). No pair has been checked yet: the list is empty.
import { Mpr } from '../lib/kpa_instrument_io.mjs';
import { suggest, review } from './importer.mjs';
import { kindOf, essential, entryProblem, compareColumns, columnProblems, makeRecord } from './io/mpr_pairs.mjs';

export const QUALIFIED = [];                                                 // the entry printed by tools/mpr_qualify.mjs
const NEEDED = ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm'], CYCLES = ['z cycle', 'cycle number'];

/* what the reader's table must satisfy; mods = the modules of the file. -> {version, date, kind, cycle: column or null} */
export function checkParsed(p, mods) {
  const data = mods.filter(m => /^VMP data/i.test(m.name));
  if (data.length !== 1) throw new Error(`the file holds ${data.length} data modules; only files with one are read`);
  const note = p.meta?.note || '';
  if (/column code/.test(note) || p.header.some(h => /^column \d+$/.test(h))) throw new Error(`unknown column: ${note || p.header.filter(h => /^column \d+$/.test(h)).join(', ')}`);
  if (/incomplete|more than the/.test(note)) throw new Error(note);
  const kind = kindOf(p.header) || 'eis';
  for (const c of kind === 'eis' ? NEEDED : essential(p.header, kind)) { const n = p.header.filter(h => h === c || h.startsWith(`${c} `)).length; if (n !== 1) throw new Error(n ? `the column ${c} occurs ${n} times` : `there is no column ${c}: this is not an impedance file`); }
  const cyc = CYCLES.filter(c => p.header.includes(c));
  return { version: data[0].ver, date: data[0].date, kind, cycle: cyc.length === 1 ? cyc[0] : null };
}
/* The reader calls every impedance file potentiostatic, because it looks at the columns only. The kind is taken from the settings
   in the file, where they name it; else the file is called impedance and nothing more */
export function impedanceName(bytes, mods) {
  const seen = new Set();
  for (const m of mods.filter(q => /^VMP Set/i.test(q.name) && q.b > q.a)) { let s = ''; for (const c of bytes.subarray(m.a, m.b)) s += String.fromCharCode(c); for (const q of s.matchAll(/(Staircase )?(Potentio|Galvano)[ -]?Electrochemical Impedance( Spectroscopy)?/gi)) seen.add(q[0]); }
  return seen.size === 1 ? [...seen][0] : 'Electrochemical Impedance Spectroscopy';
}
export function readMpr(bytes, reader = Mpr) { const p = reader.parse(bytes), mods = reader.modules(bytes), info = checkParsed(p, mods); if (info.kind === 'eis') p.meta.technique = impedanceName(bytes, mods); return { p, info }; }

/* the file as an EC-Lab text export would look, for the normal import: every column with every digit, record k on line
   k + HEAD. All columns are always there, so that a saved mapping still fits when a version is qualified later. A version that
   was not compared with real exports is read too (owner's decision, 25 December 2026), but the third line says it, and
   readTable turns that into a warning on every dataset. Unknown columns, cut files and doubled columns are refused. */
export const HEAD = 6, NOT_COMPARED = 'Read by this app from the binary .mpr file, not compared with an EC-Lab text export';
export const MPR_WARNING = `This .mpr file was read directly. This kind of file has not been compared with an EC-Lab text export yet, so check a few values against EC-Lab before you publish. Record 1 is shown as line ${HEAD + 1}.`;
export function mprText(name, bytes, { reader = Mpr, qualified = QUALIFIED } = {}) {
  let r;
  try { r = readMpr(bytes, reader); } catch (e) { throw new Error(`${name}: this .mpr file cannot be read (${e.message.replace(/\. In EC-Lab, use .*$/, '')}). In EC-Lab use "Export as text" and import the .mpt file.`); }
  const { p, info } = r, compared = qualified.some(q => q.data === info.version && q.kind === info.kind && !entryProblem(q) && essential(p.header, info.kind).every(c => q.columns.includes(c)));
  const start = Number.isFinite(p.meta.start) && p.meta.start !== null ? `Acquisition started on : ${new Date(p.meta.start).toISOString().slice(0, 19).replace('T', ' ')}` : '';
  return ['EC-Lab ASCII FILE', `Nb header lines : ${HEAD}`, `${compared ? 'Read by this app from the binary .mpr file' : NOT_COMPARED} (data version ${info.version})`, p.meta.technique || '', start, tableText(p)].join('\n');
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
/* the full comparison: the record to keep, and the text to read */
export async function checkPair(mprBytes, mptBytes, mptText, app, { real = false, reader = Mpr } = {}) {
  const text = pairReport(mprBytes, mptText, app, reader);
  let r = null, why = null; try { r = readMpr(mprBytes, reader); } catch (e) { why = e.message; }
  if (!r) return { text, record: await makeRecord(mprBytes, mptBytes, { problems: [why], real, mptText }) };
  const all = fullCheck(r.p, r.info, mptText);
  return { text, record: await makeRecord(mprBytes, mptBytes, { info: r.info, problems: all.problems, columns: all.columns, cycles: all.cycles, real, mptText }) };
}
function fullCheck(p, info, mptText) {
  const columns = compareColumns(p, mptText), more = columnProblems(p, info.kind, columns);
  if (info.kind !== 'eis') { const k = p.header.indexOf('cycle number'); return { diffs: null, problems: more, columns, cycles: k < 0 ? null : new Set(p.rows.map(x => x[k])).size }; }
  const c = comparePair(p, info, mptText);
  return { ...c, problems: [...new Set([...c.problems, ...more])], columns };
}
export function pairReport(bytes, mptText, app, reader = Mpr) {
  const head = [`KPA Electrochemistry ${app}: .mpr/.mpt comparison (holds no measured values and no file names)`];
  let r;
  try { r = readMpr(bytes, reader); } catch (e) {
    let mods = []; try { mods = reader.modules(bytes); } catch { /* not a .mpr file */ }
    return [...head, 'Result: NOT READ', `Reason: ${e.message}`, ...mods.map(m => `Module ${m.name}: version ${m.ver}`)].join('\n');
  }
  const c = fullCheck(r.p, r.info, mptText), pc = v => (typeof v === 'number' ? v.toExponential(1) : v), cols = Object.entries(c.columns.columns);
  return [...head, `Result: ${c.problems.length ? 'DO NOT AGREE' : 'AGREE'}`, ...c.problems.map(t => `- ${t}`), `Data module version: ${r.info.version}`, `Columns: ${r.p.header.join(', ')}`,
    ...(c.diffs ? [`Records: ${c.records.join(' and ')}; cycles: ${c.cycles ?? 'unknown'} (column ${r.info.cycle ?? 'none'})`, `Largest relative difference: f ${pc(c.diffs.f)}, Re ${pc(c.diffs.re)}, Im ${pc(c.diffs.im)} (limit ${c.tol})`] : []), ...cols.map(([n, q]) => `Column ${n}: ${q.agree ? 'agrees' : `DIFFERS${q.first ? ` from record ${q.first}` : ''}`}, largest relative difference ${pc(q.largest)}, ${q.digits ?? '–'} digits`),
    ...(c.columns.onlyMpr.length ? [`Only in .mpr: ${c.columns.onlyMpr.join(', ')}`] : []), ...(c.columns.onlyMpt.length ? [`Only in .mpt: ${c.columns.onlyMpt.join(', ')}`] : []), ...(r.p.meta.note ? [`Reader note: ${r.p.meta.note}`] : [])].join('\n');
}
