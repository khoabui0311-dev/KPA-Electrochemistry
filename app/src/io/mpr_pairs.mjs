// What decides whether a version of the binary .mpr format may be imported: comparison of a .mpr file with the .mpt text made
// from it by EC-Lab, column by column; a record of each comparison (no measured values, no file names); and the rule that
// turns records of real pairs into an entry of QUALIFIED (../mpr.mjs). Nothing here switches the import on.
import { Mpr } from '../../lib/kpa_instrument_io.mjs';
import { linesOf, isMpt, declaredHeader, readTable, detectDecimal, toNumber } from '../importer.mjs';
import { APP_VERSION, LIBRARY_COMMIT } from '../version.mjs';

export const RECORD = 'kpa-mpr-comparison', PAIRS_NEEDED = 3, DIGITS_NEEDED = 6;
const COUNTERS = /^(cycle number|z cycle|half cycle|Ns|mode|ox\/red|error|control changes|Ns changes|counter inc\.|I Range|Acir\/Dcir Control)$/;
/* the columns the import cannot do without; -> [names] that must have been compared */
export function essential(header, kind) {
  if (kind === 'eis') return ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm'];
  return header.filter(h => /^(time\/s|<?Ewe>?\/V|<?I>?\/mA)$/.test(h));
}
export const kindOf = header => (header.some(h => /^(freq\/Hz|Re\(Z\)\/Ohm|-Im\(Z\)\/Ohm)$/.test(h)) ? 'eis' : header.includes('time/s') && header.some(h => /^<?Ewe>?\/V$/.test(h)) ? 'table' : null);

/* half a unit of the last printed digit, and the number of digits */
function printed(cell, decimal) {
  const m = String(cell).trim().replace(decimal, '.').match(/^[+-]?(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i);
  return m ? { half: 0.5 * 10 ** ((+m[3] || 0) - m[2].length), digits: (m[1] + m[2]).replace(/^0+/, '').length } : null;
}
/* every column both files have, record by record. tol: relative (single precision is 6e-8). */
export function compareColumns(p, mptText, tol = 1e-6) {
  const lines = linesOf(mptText), n = isMpt(lines) ? declaredHeader(lines) : null, out = { columns: {}, onlyMpr: [], onlyMpt: [], records: [p.rows.length, 0], problem: null };
  if (!n || n > lines.length) { out.problem = 'the second file is not an EC-Lab .mpt text file'; return out; }
  const t = readTable(mptText, { delimiter: '\t', headerLine: n }), rows = t.records.filter(r => r.cells.some(Boolean)), names = t.header, N = Math.min(rows.length, p.rows.length);
  out.records[1] = rows.length;
  const once = (list, h) => list.filter(x => x === h).length === 1, shared = p.header.filter(h => once(p.header, h) && once(names, h));
  out.onlyMpr = p.header.filter(h => !shared.includes(h)); out.onlyMpt = names.filter(h => h && !shared.includes(h));
  const decimal = detectDecimal(rows.flatMap(r => shared.map(h => r.cells[names.indexOf(h)] ?? '')), '\t').decimal;
  if (!decimal) { out.problem = 'the decimal separator of the .mpt file is not clear'; return out; }
  for (const h of shared) {
    const a = p.header.indexOf(h), b = names.indexOf(h), c = { agree: N > 0 && rows.length === p.rows.length, largest: 0, digits: Infinity, first: null };
    for (let i = 0; i < N; i++) {
      const cell = rows[i].cells[b] ?? '', x = toNumber(cell, decimal), q = printed(cell, decimal), v = p.rows[i][a];
      const d = x.bad || !q ? NaN : Math.abs(v - x.v), scale = Math.max(Math.abs(v), Math.abs(x.v ?? 0)), rel = d === 0 ? 0 : d / scale;
      if (!(d <= Math.max(tol * scale, COUNTERS.test(h) ? 0 : q?.half * 1.000001))) { c.agree = false; c.first ??= i + 1; }
      if (!(rel <= c.largest)) c.largest = Number.isFinite(rel) ? rel : 'not a number';
      if (q && x.v !== 0) c.digits = Math.min(c.digits, q.digits);
    }
    c.digits = Number.isFinite(c.digits) ? c.digits : null;
    out.columns[h] = c;
  }
  return out;
}
/* what the columns say against qualifying this kind of file */
export function columnProblems(p, kind, c) {
  if (c.problem) return [c.problem];
  const out = [];
  if (c.records[0] !== c.records[1]) out.push(`different number of records: ${c.records[0]} in .mpr, ${c.records[1]} in .mpt`);
  const need = essential([...p.header, ...c.onlyMpt], kind);
  if (kind === 'table' && !need.some(h => /I/.test(h))) out.push('neither file has a current column');
  for (const h of new Set(need)) {
    const q = c.columns[h];
    if (!q) out.push(`the column ${h} is only in the ${c.onlyMpr.includes(h) ? '.mpr' : '.mpt'} file: export it as well, with the same name`);
    else if (!q.agree) out.push(q.first ? `${h} differs, first at record ${q.first}` : `${h} cannot be compared`);
    else if (q.digits !== null && q.digits < DIGITS_NEEDED) out.push(`${h} is printed with only ${q.digits} digits in the .mpt file: export with at least ${DIGITS_NEEDED}`);
  }
  return out;
}

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const digest = async data => hex(await crypto.subtle.digest('SHA-256', data));
/* the record of one comparison. real: the user states that EC-Lab wrote both files from one measurement */
export async function makeRecord(mprBytes, mptBytes, { info = null, problems, columns = null, cycles = null, real = false, mptText = '', now = new Date() }) {
  let modules = []; try { modules = Mpr.modules(mprBytes).map(m => ({ name: m.name, version: m.ver })); } catch { /* not a .mpr file */ }
  return { format: RECORD, v: 1, app: APP_VERSION, library: LIBRARY_COMMIT, compared: now.toISOString(), result: !info ? 'not read' : problems.length ? 'differ' : 'agree', kind: info?.kind ?? null, data: info?.version ?? modules.find(m => /^VMP data/i.test(m.name))?.version ?? null, modules,
    ecLab: (mptText.slice(0, 20000).match(/EC-?LAB[^\r\n]{0,40}?\bv(\d+(?:\.\d+)*)/i) || [])[1] || null, realFiles: real === true, problems, cycles,
    records: columns?.records ?? null, columns: columns?.columns ?? {}, onlyMpr: columns?.onlyMpr ?? [], onlyMpt: columns?.onlyMpt ?? [], sha256: { mpr: await digest(mprBytes), mpt: await digest(mptBytes) } };
}
const isRecord = r => r?.format === RECORD && r.v === 1 && ['agree', 'differ', 'not read'].includes(r.result) && /^[\da-f]{64}$/.test(r.sha256?.mpr) && /^[\da-f]{64}$/.test(r.sha256?.mpt) && r.columns && typeof r.columns === 'object';
/* records -> one line per (data version, kind): what agrees and what is still missing before it can be qualified */
export function qualify(records) {
  const groups = new Map(), bad = records.filter(r => !isRecord(r)).length;
  for (const r of records.filter(isRecord)) { const k = `${r.data}|${r.kind}`; groups.set(k, [...(groups.get(k) || []), r]); }
  const list = [...groups.values()].map(all => {
    const { data, kind } = all[0], now = all.filter(r => r.library === LIBRARY_COMMIT), good = new Map(now.filter(r => r.result === 'agree' && r.realFiles).map(r => [r.sha256.mpr, r])), pairs = [...good.values()], missing = [];
    const columns = pairs.length ? Object.keys(pairs[0].columns).filter(h => pairs.every(r => r.columns[h]?.agree)) : [];
    const wrong = now.filter(r => r.result !== 'agree').length, old = all.length - now.length, unstated = now.filter(r => r.result === 'agree' && !r.realFiles).length;
    if (data === null || !kind) missing.push('the .mpr files cannot be read');
    if (wrong) missing.push(`${wrong} comparison${wrong > 1 ? 's do' : ' does'} not agree: find out why; the version stays off`);
    if (pairs.length < PAIRS_NEEDED) missing.push(`${PAIRS_NEEDED - pairs.length} more agreeing pair${PAIRS_NEEDED - pairs.length > 1 ? 's' : ''} of different measurements`);
    if (kind === 'eis' && !pairs.some(r => r.cycles > 1)) missing.push('a pair with more than one cycle');
    if (kind === 'eis' && pairs.length && !['cycle number', 'z cycle'].some(c => columns.includes(c))) missing.push('a cycle column that all pairs have');
    if (unstated) missing.push(`${unstated} pair${unstated > 1 ? 's are' : ' is'} not stated to be real EC-Lab files and ${unstated > 1 ? 'do' : 'does'} not count`);
    if (old) missing.push(`${old} record${old > 1 ? 's were' : ' was'} made with another version of the reader: compare again`);
    return { data, kind, pairs: pairs.length, columns, missing, entry: missing.length ? null : { data, kind, library: LIBRARY_COMMIT, columns, pairs: pairs.map(r => r.sha256) } };
  });
  return { list, bad };
}
/* why an entry of QUALIFIED does not count; null: it does. owner: whose files; checkedBy: someone else who repeated it */
export function entryProblem(q) {
  const name = v => typeof v === 'string' && v.trim();
  if (!q || !Number.isInteger(q.data) || !['eis', 'table'].includes(q.kind)) return 'no data version or kind';
  if (q.library !== LIBRARY_COMMIT) return 'made for another version of the reader';
  if (!Array.isArray(q.columns) || !(q.kind === 'eis' ? essential([], 'eis').every(c => q.columns.includes(c)) : kindOf(q.columns) === 'table')) return 'needed columns are missing';
  if (!Array.isArray(q.pairs) || new Set(q.pairs.map(x => x?.mpr).filter(h => /^[\da-f]{64}$/.test(h))).size < PAIRS_NEEDED) return `fewer than ${PAIRS_NEEDED} pairs`;
  if (!name(q.owner) || !name(q.checkedBy) || q.owner.trim().toLowerCase() === q.checkedBy.trim().toLowerCase()) return 'the owner of the files and an independent checker must be named';
  return /^\d{4}-\d\d-\d\d$/.test(q.date || '') ? null : 'no date';
}
/* pairs from a pile of files: the same name before the extension, or the only two files. files: [{name, …}] */
export function pairUp(files) {
  const base = f => f.name.replace(/\.(mpr|mpt)$/i, '').toLowerCase(), a = files.filter(f => /\.mpr$/i.test(f.name)), b = files.filter(f => /\.mpt$/i.test(f.name));
  if (a.length === 1 && b.length === 1) return { pairs: [[a[0], b[0]]], alone: [] };
  const pairs = a.map(f => [f, b.filter(g => base(g) === base(f))]).filter(([f, g]) => g.length === 1 && a.filter(x => base(x) === base(f)).length === 1).map(([f, g]) => [f, g[0]]), used = new Set(pairs.flat());
  return { pairs, alone: [...a, ...b].filter(f => !used.has(f)) };
}
