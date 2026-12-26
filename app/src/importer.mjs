// Reading impedance text files (.mpt, CSV/TXT/TSV, pasted text) into spectra, without losing any row.
//
// The Library readers do the format work they are good at: decodeText, Instr.num, Instr.parse (EC-Lab technique) and
// Memb.roleOf (column roles). They also skip rows they cannot read, so this module splits the lines itself and gives
// every line after the header a status and a reason. Nothing is guessed when it is unclear: review() lists `problems`
// (must be answered) and `confirms` (the choice contradicts the file; must be ticked).
//
// Stored convention: f in Hz, re and im in ohm, im = Im(Z) with its own sign (negative for a capacitor).
import { decodeText, Instr, Mpr } from '../lib/kpa_instrument_io.mjs';
import { Memb } from '../lib/kpa_membrane.mjs';
import { mprText, NOT_COMPARED, MPR_WARNING } from './mpr.mjs';
import { sheetNumber, sheetChecks, bare, bareText, textNumbers, SHEET_REASONS } from './io/cells.mjs';
import { isWorkbook, sheetText } from './io/sources.mjs';

export const IMPORTER_VERSION = 1;
export const MAX_BYTES = 50e6;
export const F_UNITS = { 'Hz': 1, 'kHz': 1e3, 'MHz': 1e6, 'mHz': 1e-3, 'rad/s': 1 / (2 * Math.PI) };
export const Z_UNITS = { 'ohm': 1, 'mohm': 1e-3, 'kohm': 1e3, 'Mohm': 1e6 };
export const DELIMITERS = { '\t': 'Tab', ';': 'Semicolon', ',': 'Comma', 'ws': 'Spaces' };
export const REASONS = {
  blank_record: 'blank line', units_row: 'units line', missing_field: 'too few cells', extra_field: 'too many cells',
  missing_frequency: 'no frequency', missing_real: 'no Re(Z)', missing_imaginary: 'no Im(Z)',
  nonfinite_frequency: 'frequency is not finite', nonfinite_real: 'Re(Z) is not finite', nonfinite_imaginary: 'Im(Z) is not finite',
  nonpositive_frequency: 'frequency ≤ 0', invalid_numeric_token: 'not a number', invalid_cycle: 'no valid cycle number',
  missing_value: 'an empty cell', nonfinite_value: 'not a finite number',
  ambiguous_numeric_locale: 'decimal separator not chosen', area_normalized_not_ohm: 'area-normalised, not ohm', ...SHEET_REASONS,
};

/* ---------- bytes to text ---------- */
/* sheet: the name of the worksheet, for a workbook that openSource() (io/sources.mjs) has unpacked */
export function decodeBytes(name, bytes, sheet) {
  if (bytes.length > MAX_BYTES) throw new Error(`${name} is larger than ${MAX_BYTES / 1e6} MB`);
  if (/\.mpr$/i.test(name) || Mpr.isMpr(bytes)) return mprText(name, bytes);                      // as text; warns until a version is qualified
  if (isWorkbook(bytes)) return sheetText(name, bytes, sheet);
  const bom16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  const text = (bom16 ? new TextDecoder(bom16, { fatal: true }).decode(bytes) : decodeText(bytes)).replace(/^\uFEFF/, '');
  if (text.includes('\0')) throw new Error(`${name} is not a text file`);
  if (!text.trim()) throw new Error(`${name} is empty`);
  return text;
}

/* ---------- lines and cells ---------- */
export const linesOf = text => { const l = text.replace(/\r\n?/g, '\n').split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };

/* One record starting at lines[i]: quoted cells may contain separators and line breaks. */
export function readRecord(lines, i, delim) {
  if (delim === 'ws') return { cells: lines[i].trim() ? lines[i].trim().split(/\s+/) : [], next: i + 1 };
  if (!lines[i].includes('"')) return { cells: lines[i].split(delim).map(c => c.trim()), next: i + 1 };
  const cells = [];
  let cur = '', q = false, was = false, k = i;
  for (; k < lines.length; k++) {
    const l = lines[k];
    for (let j = 0; j < l.length; j++) {
      const c = l[j];
      if (q) { if (c !== '"') cur += c; else if (l[j + 1] === '"') { cur += '"'; j++; } else q = false; }
      else if (c === '"' && !cur.trim() && !was) { cur = ''; q = true; was = true; }
      else if (c === delim) { cells.push(was ? cur : cur.trim()); cur = ''; was = false; }
      else cur += c;
    }
    if (!q) { cells.push(was ? cur : cur.trim()); return { cells, next: k + 1 }; }
    cur += '\n';
  }
  // the quote never closes: read this line literally, so the rest of the file is not swallowed
  return { cells: lines[i].split(delim).map(c => c.trim()), next: i + 1, openQuote: true };
}

export const isMpt = lines => /^EC-Lab ASCII FILE/i.test(lines[0] || '');
export const declaredHeader = lines => { const m = lines.slice(0, 5).join('\n').match(/Nb header lines\s*:\s*(\d+)/i); return m ? +m[1] : null; };

/* ---------- what a header cell says ---------- */
const NEG = /^\s*[-−–]/;
export function roleOf(cell) {
  const s = String(cell).trim(), t = s.replace(NEG, '').trim();
  if (/^(re|im)\s*\((?!\s*(z|[a-zµμ]?\s*(ohms?|[ΩΩ]).*)\s*\))/i.test(t)) return null;                 // Re(Y), Re(Zce)…: other quantities
  const lib = Memb.roleOf(s);
  if (lib === 'f') return 'f';
  if (lib === 'zr') return 're';
  if (lib === 'zi') return 'im';
  if (/^(f|freq(uency)?|angular[\s_]*freq(uency)?|omega|ω)(?![a-z])/i.test(t)) return 'f';
  if (/^(re|z_?re(al)?|real)(?![a-z])/i.test(t)) return 're';
  if (/^(im|z_?im(ag)?|imag(inary)?)(?![a-z])/i.test(t)) return 'im';
  if (/^(z[\s_]cycle|cycle([\s_](number|index|id|no\.?))?|loop([\s_]number)?)$/i.test(t)) return 'cycle';
  return null;
}
/* the unit written in a header or units cell: a key of F_UNITS / Z_UNITS, 'area' (Ω·cm² and similar), or null */
export function unitOf(role, cell) {
  const s = String(cell || '').replace(/[ΩΩ]/g, 'ohm');
  if (role === 'f') {
    if (/rad\s*([/._·]|\s)*\s*s/i.test(s)) return 'rad/s';
    const m = s.match(/(?:^|[^A-Za-z])([A-Za-zµμ]?)hz(?![a-z])/i);
    return m && Object.hasOwn(F_UNITS, `${m[1]}Hz`) ? `${m[1]}Hz` : null;
  }
  if (/kilo|mega|milli|micro|[x×*]\s*10/i.test(s)) return null;                                       // a factor in words: the user chooses
  const m = s.replace(/(^|[^A-Za-zµμ])([A-Za-zµμ])\s+(?=ohm)/i, '$1$2').match(/(?:^|[^A-Za-zµμ])([A-Za-zµμ]?)ohms?(?![a-z])(.*)$/i);
  if (!m) return null;
  if (/^[\s.·*×⋅/_-]*c?m(?![a-z])/i.test(m[2])) return 'area';
  return Object.hasOwn(Z_UNITS, `${m[1]}ohm`) ? `${m[1]}ohm` : null;
}

/* words that make an ohm column doubtful although no exact area unit was recognised */
const mentionsArea = cell => /(^|[^a-z])[cdmµμ]?m\s*\^?\s*[2²]|sq(uare|\.)?\s*c?m|(^|[^a-z])cm(?![a-z])|\barea\b|specific|normali[sz]ed/i.test(String(cell || ''));

/* ---------- numbers ---------- */
const NONFINITE = /^[+-]?(nan|inf(inity)?|1[.,]#\w+)$/i;
const norm = c => String(c).trim().replace(/[−‒–]/g, '-');
const AMBIGUOUS = /^[+-]?[1-9]\d{0,2}(,\d{3})+$/;                          // 1,234 is 1.234 or 1234
export function toNumber(cell, decimal) {
  const t = norm(cell);
  if (NONFINITE.test(t)) return { bad: 'nonfinite' };
  if (/\s/.test(t) || t.includes(decimal === ',' ? '.' : ',')) return { bad: 'token' };
  const v = Instr.num(t);
  if (Number.isFinite(v)) return { v };
  return { bad: /^[+-]?(\d+([.,]\d*)?|[.,]\d+)e[+-]?\d+$/i.test(t) ? 'nonfinite' : 'token' };
}
/* a cell with the settings of its table: the cells of a worksheet carry marks (io/cells.mjs), those of a text file do not */
export const numberOf = (cell, s) => (s.sheet === undefined ? toNumber(cell, s.decimal) : sheetNumber(cell, t => toNumber(t, s.decimal)));
export const badReason = (bad, nonfinite) => (bad === 'nonfinite' ? nonfinite : Object.hasOwn(SHEET_REASONS, bad) ? bad : 'invalid_numeric_token');
export const looksNumeric = c => Number.isFinite(Instr.num(c)) && !/\d\s+\d/.test(String(c).trim());
const THOUSANDS = /^[+-]?[1-9]\d{0,2}(\.\d{3})+$/;                          // 1.234 with ";" between cells may be 1234
export function detectDecimal(cells, delimiter) {
  let dot = 0, comma = 0, unclear = 0, thousands = 0;
  for (const c of cells) {
    const t = norm(c);
    if (delimiter === ';' && THOUSANDS.test(t)) thousands++;
    if (AMBIGUOUS.test(t)) unclear++;
    else if (!looksNumeric(t)) continue;
    else if (t.includes(',')) comma++;
    else if (t.includes('.')) dot++;
  }
  if (comma && dot) return { decimal: null, why: 'Some numbers use a decimal comma and others a decimal point.' };
  if (comma) return { decimal: ',' };
  if (unclear) return { decimal: null, why: 'Numbers such as "1,234" could mean 1.234 or 1234.' };
  if (thousands && thousands === dot) return { decimal: null, why: 'Numbers such as "1.234" could mean 1.234 or 1234.' };
  return { decimal: '.' };
}

/* ---------- first guess of the settings ---------- */
export function suggest(text, sheet) {
  const lines = linesOf(sheet === undefined ? text : bareText(text)), mpt = isMpt(lines), delimiters = sheet === undefined ? Object.keys(DELIMITERS) : ['\t'];
  let delimiter = '\t', headerLine = null;
  if (mpt) {
    const n = declaredHeader(lines);
    // the declared count is used only when it points at a line of column names
    if (n > 0 && n < lines.length && new Set(readRecord(lines, n - 1, '\t').cells.map(roleOf)).size > 1) headerLine = n;
  } else {
    let best = null;
    for (let i = 0; i < Math.min(lines.length, 300); i++) for (const d of delimiters) {
      const { cells } = readRecord(lines, i, d);
      if (cells.length < 2 || cells.filter(looksNumeric).length > cells.length / 3) continue;
      const roles = cells.map(roleOf), score = ['f', 're', 'im', 'cycle'].filter(r => roles.includes(r)).length;
      if (score >= 2 && (!best || score > best.score || (score === best.score && i === best.i && cells.length > best.n && d !== 'ws'))) best = { score, i, d, n: cells.length };
    }
    if (!best) {
      // no known column names: the separator that gives the most numeric rows; the header is the text line above them
      for (const d of delimiters) {
        const num = lines.slice(0, 300).map((_, i) => readRecord(lines, i, d).cells).map(c => (c.length >= 2 && c.filter(looksNumeric).length >= 2 ? c.length : 0));
        const score = num.filter(Boolean).length, first = num.findIndex(Boolean);
        if (score && (!best || score > best.score)) best = { score, i: first - 1, d };
      }
      if (best && best.i >= 0 && readRecord(lines, best.i, best.d).cells.length < 2) best.i = -1;
    }
    if (best) { delimiter = best.d; headerLine = best.i + 1; }
  }
  return suggestColumns(text, { delimiter, headerLine, sheet });
}
/* guess columns, units, sign and decimal separator for a given separator and header line (0 = no header line);
   `only` {role: column} names the column of a role instead of guessing it */
export function suggestColumns(text, { delimiter, headerLine, sheet, only = {} }) {
  const s = { version: IMPORTER_VERSION, delimiter, headerLine, decimal: null, f: { col: null, unit: null }, re: { col: null, unit: null },
    im: { col: null, unit: null, sign: null }, cycle: { col: null }, nyquistOnly: false, splitRestarts: false, acknowledged: [], ...(sheet === undefined ? {} : { sheet }) };
  if (headerLine === null) return s;
  const t = readTable(text, s);
  for (const role of ['f', 're', 'im', 'cycle']) {
    const at = t.roles.flatMap((r, i) => (r === role ? [i] : []));
    if (role in only) s[role].col = only[role];
    else if (at.length === 1) s[role].col = at[0];
  }
  for (const role of ['f', 're', 'im']) s[role].unit = fileUnit(t, role, s[role].col).unit;
  s.im.sign = fileSign(t, s.im.col);
  s.decimal = decimalOf(numericCells(t, s), s).decimal;
  return s;
}
/* in a worksheet only numbers typed as text have a decimal separator */
export const decimalOf = (cells, s) => detectDecimal(s.sheet === undefined ? cells : textNumbers(cells), s.delimiter);
const numericCells = (t, s) => {
  const cols = ['f', 're', 'im'].map(r => s[r].col).filter(c => c !== null);
  return t.records.flatMap(r => (cols.length ? cols.map(c => r.cells[c] ?? '') : r.cells));
};
function fileUnit(t, role, col) {
  if (col === null) return { unit: null };
  const a = unitOf(role, t.header[col]), b = t.units ? unitOf(role, t.units[col]) : null;
  if (a && b && a !== b) return { unit: null, conflict: `${t.header[col]}: the column name says ${a} but the units line says ${b}.` };
  return { unit: a || b };
}
function fileSign(t, col) {
  if (col === null || roleOf(t.header[col]) !== 'im') return null;
  return NEG.test(t.header[col]) ? 'neg' : 'im';
}

/* ---------- the table: header, preamble and every following record ---------- */
export function readTable(text, { delimiter, headerLine, sheet }) {
  const lines = linesOf(text), records = [], notes = [];
  if (!(headerLine >= 0 && headerLine <= lines.length)) throw new Error(`header line ${headerLine} is outside the file (${lines.length} lines)`);
  let i = headerLine, header = null, units = null;
  if (headerLine > 0) {
    const h = readRecord(lines, headerLine - 1, delimiter);
    header = sheet === undefined ? h.cells : h.cells.map(bare); i = h.next;
    while (header.length > 1 && header[header.length - 1] === '') header.pop();   // EC-Lab ends its header with a tab
  }
  while (i < lines.length) {
    const r = readRecord(lines, i, delimiter);
    if (r.openQuote) notes.push(`Line ${i + 1}: a quotation mark is never closed; the line was read as it is.`);
    records.push({ line: i + 1, endLine: r.next, cells: r.cells });
    i = r.next;
  }
  if (!header) {
    const count = {};
    for (const r of records) if (r.cells.some(Boolean)) count[r.cells.length] = (count[r.cells.length] || 0) + 1;
    const n = +(Object.entries(count).sort((a, b) => b[1] - a[1])[0] || [0])[0];
    header = Array.from({ length: n }, (_, k) => `Column ${k + 1}`);
  }
  // a worksheet has no short or long rows: cells are found by their column, also beside the table
  if (sheet !== undefined) { const n = records.reduce((m, r) => Math.max(m, r.cells.length), header.length); for (const l of [header, ...records.map(r => r.cells)]) while (l.length < n) l.push(''); }
  const r0 = records[0], look = sheet === undefined ? looksNumeric : c => looksNumeric(bare(c));
  if (r0 && r0.cells.some(Boolean) && !r0.cells.some(look) && r0.cells.some(c => unitOf('f', c) || unitOf('re', c))) { units = sheet === undefined ? r0.cells : r0.cells.map(bare); r0.units = true; }
  for (const r of records) while (r.cells.length > header.length && r.cells[r.cells.length - 1] === '') r.cells.pop();
  const preamble = lines.slice(0, Math.max(0, headerLine - 1)), mpt = isMpt(lines);
  const binary = mpt && /^Read by this app from the binary \.mpr file/.test(lines[2] || '');
  if (binary && lines[2].startsWith(NOT_COMPARED)) notes.push(MPR_WARNING);
  const started = (preamble.join('\n').match(/Acquisition started on\s*:\s*(.+)/i) || [])[1];
  const technique = mpt ? (Instr.parse(text) || { meta: {} }).meta.technique : '';
  return { header, units, records, preamble, notes, lines: lines.length, roles: headerLine > 0 ? header.map(roleOf) : header.map(() => null),
    meta: { format: sheet !== undefined ? `Excel sheet "${sheet}"` : binary ? 'BioLogic EC-Lab binary (.mpr)' : mpt ? 'BioLogic EC-Lab text (.mpt)' : 'delimited text', technique: technique || null, started: started ? started.trim() : null } };
}

/* ---------- apply the settings: a status for every record, and what still needs an answer ---------- */
export function review(text, s) {
  const out = { table: null, rows: [], problems: [], confirms: [], warnings: [], nOk: 0, nBad: 0, nBlank: 0, spectra: [] };
  const lines = linesOf(text), need = (field, t) => out.problems.push({ field, text: t });
  if (s.headerLine === null) {
    const n = isMpt(lines) ? declaredHeader(lines) : null;
    need('headerLine', n ? `The file says its header has ${n} lines, but ${n >= lines.length ? `it has only ${lines.length} lines` : `line ${n} does not hold the column names`}. Enter the line with the column names.` : 'No table was found. Enter the line with the column names (0 if there is none) and the separator.');
    return out;
  }
  let t;
  try { t = out.table = readTable(text, s); } catch (e) { need('headerLine', e.message); return out; }
  out.warnings.push(...t.notes);

  const label = { f: 'frequency', re: 'Re(Z)', im: 'Im(Z)' }, n = t.header.length;
  let area = false;
  for (const role of ['f', 're', 'im']) {
    const { col, unit } = s[role];
    if (col === null || !(col < n)) {
      if (role === 'f' && s.nyquistOnly) continue;
      const k = t.roles.filter(r => r === role).length;
      need(role, `Choose the ${label[role]} column${k > 1 ? ` (${k} columns have this name)` : ''}${role === 'f' ? ', or tick "no frequency column" (Nyquist plot only)' : ''}.`);
      continue;
    }
    const file = fileUnit(t, role, col);
    if (file.unit === 'area') { area = true; need(role, `${t.header[col]} is not in ohm (area-normalised or resistivity). Export the impedance in ohm.`); continue; }
    if (role !== 'f' && [t.header[col], t.units?.[col]].some(mentionsArea)) out.confirms.push({ id: `${role}:${col}:area`, text: `"${t.header[col]}"${t.units ? ` (${t.units[col]})` : ''} mentions an area or a length. Tick only if the numbers are plain impedance in ohm, not ohm·cm² or ohm·cm.` });
    if (!Object.hasOwn(role === 'f' ? F_UNITS : Z_UNITS, unit ?? '')) need(role, file.conflict || `Choose the unit of the ${label[role]} column "${t.header[col]}".`);
    else if (file.conflict) out.confirms.push({ id: `${role}:${col}:${unit}`, text: `${file.conflict} You chose ${unit}.` });
    else if (file.unit && file.unit !== unit) out.confirms.push({ id: `${role}:${col}:${unit}`, text: `The file says "${t.header[col]}"${t.units ? ` (${t.units[col]})` : ''}, but you chose ${unit}.` });
    if (t.roles[col] && t.roles[col] !== role) out.confirms.push({ id: `${role}:${col}:role`, text: `"${t.header[col]}" does not look like ${label[role]}.` });
  }
  if (s.im.col !== null) {
    if (s.im.sign !== 'im' && s.im.sign !== 'neg') need('im', `Choose whether "${t.header[s.im.col]}" holds Im(Z) or −Im(Z).`);
    else if (fileSign(t, s.im.col) && fileSign(t, s.im.col) !== s.im.sign) out.confirms.push({ id: `sign:${s.im.col}:${s.im.sign}`, text: `The file says "${t.header[s.im.col]}", but you chose ${s.im.sign === 'neg' ? '−Im(Z)' : 'Im(Z)'}.` });
  }
  const used = ['f', 're', 'im', 'cycle'].filter(r => !(r === 'f' && s.nyquistOnly)).map(r => s[r].col).filter(c => c !== null);
  if (new Set(used).size < used.length) need('columns', 'The same column is used twice.');
  if (s.decimal !== '.' && s.decimal !== ',') need('decimal', `${decimalOf(numericCells(t, s), s).why || ''} Choose the decimal separator.`.trim());
  const nCyc = t.roles.filter(r => r === 'cycle').length;
  if (nCyc > 1 && s.cycle.col === null) out.warnings.push(`${nCyc} columns look like a cycle number; none is used until you choose one.`);

  if (s.sheet !== undefined) { const c = sheetChecks(t, used.filter(k => k < n), { sheet: s.sheet, ack: s.acknowledged }); out.confirms.push(...c.confirms); out.warnings.push(...c.warnings); }

  // 1.1 and 1.10 are one number, but in a column of labels they are two spectra: never put together without being asked
  if (s.cycle.col !== null && s.cycle.col < n && !s.cycle.label) {
    const texts = new Map(); for (const r of t.records) { const c = r.units || r.cells.length !== n ? null : numberOf(r.cells[s.cycle.col], s); if (c && !c.bad && c.v !== null) (texts.get(c.v) || texts.set(c.v, new Set()).get(c.v)).add(bare(r.cells[s.cycle.col]).trim()); }
    const twice = [...texts.values()].filter(x => x.size > 1).map(x => [...x].join(' and '));
    out.cycleLabels = twice.length > 0;
    if (twice.length) out.confirms.push({ id: `cycle:${s.cycle.col}:number`, text: `"${t.header[s.cycle.col]}" writes the same number in different ways (${twice.slice(0, 3).join('; ')}${twice.length > 3 ? '; …' : ''}). To keep them as separate spectra, choose "text" for the cycle column. Tick to read them as one cycle.` });
  }

  // rows
  const ready = !out.problems.length, pending = area ? 'area_normalized_not_ohm' : s.decimal ? null : 'ambiguous_numeric_locale';
  for (const r of t.records) {
    const row = { rowId: `L${r.line}`, line: r.line, endLine: r.endLine, status: 'ok', reason: null, f: null, re: null, im: null, cycle: null };
    out.rows.push(row);
    const set = (status, reason) => { row.status = status; row.reason = reason; };
    if (!r.cells.some(Boolean) || (s.sheet !== undefined && used.length && used.every(k => !r.cells[k]))) { set('nondata', 'blank_record'); out.nBlank++; continue; }
    if (r.units) { set('nondata', 'units_row'); continue; }
    if (!ready) { set('pending', pending); continue; }
    const why = readRow(r.cells, n, s, row);
    if (why) { set('quarantined', why); row.f = row.re = row.im = null; out.nBad++; } else out.nOk++;
  }
  if (ready) {
    if (!out.nOk) need('rows', 'No row could be read with these settings.');
    if (out.nBad) out.warnings.push(`${out.nBad} row${out.nBad > 1 ? 's' : ''} cannot be used: ${summary(out.rows)}. They stay in the table and are left out of plots and calculations.`);
    out.spectra = split(out.rows, s);
    checkData(out, s);
  }
  out.confirms = out.confirms.map(c => ({ ...c, done: s.acknowledged.includes(c.id) }));
  out.ready = !out.problems.length && out.confirms.every(c => c.done);
  return out;
}
function summary(rows) {
  const by = {};
  for (const r of rows) if (r.status === 'quarantined') (by[r.reason] ||= []).push(r.line);
  return Object.entries(by).map(([k, l]) => `${REASONS[k]} (line ${l.slice(0, 5).join(', ')}${l.length > 5 ? ', …' : ''})`).join('; ');
}
function readRow(cells, n, s, row) {
  if (cells.length < n) return 'missing_field';
  if (cells.length > n) return 'extra_field';
  // the cycle first: a row that cannot be used still belongs to its cycle
  if (s.cycle.col !== null && s.cycle.label) { if (!(row.cycle = bare(cells[s.cycle.col]).trim() || null)) return 'invalid_cycle'; }
  else if (s.cycle.col !== null) { const c = numberOf(cells[s.cycle.col], s); if (c.bad) return 'invalid_cycle'; row.cycle = c.v; }
  for (const [role, name] of [['f', 'frequency'], ['re', 'real'], ['im', 'imaginary']]) {
    if (role === 'f' && s.nyquistOnly) continue;
    const cell = cells[s[role].col];
    if (cell === '') return `missing_${name}`;
    const x = numberOf(cell, s);
    if (x.bad) return badReason(x.bad, `nonfinite_${name}`);
    row[role] = x.v * (role === 'f' ? F_UNITS : Z_UNITS)[s[role].unit];
  }
  if (!s.nyquistOnly && !(row.f > 0)) return 'nonpositive_frequency';
  if (s.im.sign === 'neg') row.im = -row.im;
  row.im += 0; row.re += 0;                                                // no −0
  return null;
}

/* where the frequency jumps back against the sweep direction by more than two steps and 0.3 decades */
function restarts(rows) {
  const ok = rows.filter(r => r.status === 'ok' && r.f > 0), at = [], step = ok.slice(1).map((r, i) => Math.log10(r.f / ok[i].f));
  const dir = Memb.median(step.filter(v => v !== 0)) || -0.1;
  step.forEach((v, i) => { if (Math.sign(v) === -Math.sign(dir) && Math.abs(v) > 2 * Math.abs(dir) + 0.3) at.push(ok[i + 1]); });
  return at;
}
/* spectra in the order they first appear; rows keep their acquisition order. A row without a readable cycle goes with
   the row before it. */
function split(rows, s) {
  const groups = new Map();
  let last = null;
  for (const r of rows) {
    if (r.status === 'nondata') continue;
    const key = s.cycle.col === null ? null : r.cycle ?? last ?? rows.find(x => x.cycle !== null)?.cycle ?? null;
    last = key;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const out = [];
  for (const [cycle, list] of groups) {
    const cut = restarts(list);
    if (!s.splitRestarts || !cut.length) { out.push({ cycle, sweep: null, rows: list, restarts: cut.map(r => r.line) }); continue; }
    let cur = [], k = 1;
    const push = () => { out.push({ cycle, sweep: k++, rows: cur, restarts: [] }); cur = []; };
    for (const r of list) { if (cut.includes(r)) push(); cur.push(r); }
    push();
  }
  return out;
}
function checkData(out, s) {
  const many = out.spectra.length > 1;
  for (const sp of out.spectra) {
    const ok = sp.rows.filter(r => r.status === 'ok'), who = many ? `${spectrumLabel(sp)}: ` : '';
    sp.warnings = [];
    const bad = sp.rows.length - ok.length;
    if (bad) sp.warnings.push(`${bad} of ${sp.rows.length} rows cannot be used (see the data table).`);
    if (sp.restarts.length) sp.warnings.push(`The frequency jumps back at line ${sp.restarts.join(', ')}: this may be several spectra in one. Choose a cycle column or tick "split where the frequency restarts".`);
    if (ok.length && Memb.median(ok.map(r => -r.im)) < 0) sp.warnings.push('−Im(Z) is mostly negative: inductive data, or the sign of the Im(Z) column is wrong. Kept as read.');
    if (ok.some(r => r.re < 0)) sp.warnings.push('Some Re(Z) values are negative.');
    if (s.nyquistOnly) sp.warnings.push('No frequency column: no Bode plot and no frequency window.');
    out.warnings.push(...sp.warnings.filter(w => !/cannot be used|No frequency/.test(w)).map(w => who + w));
    if (out.table.notes.includes(MPR_WARNING)) sp.warnings.push(MPR_WARNING);                // stays with every spectrum
  }
  if (s.re.unit !== s.im.unit) out.warnings.push(`Re(Z) is read in ${s.re.unit} and Im(Z) in ${s.im.unit}.`);
}
export const spectrumLabel = sp => [sp.cycle !== null ? `cycle ${sp.cycle}` : null, sp.sweep ? `sweep ${sp.sweep}` : null].filter(Boolean).join(', ');
