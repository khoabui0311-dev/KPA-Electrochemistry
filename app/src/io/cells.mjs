// How a worksheet is written as text for the importers: one line per row (line number = Excel row number), a tab between
// cells. The text keeps what a plain table would lose, with a mark in front of the cell:
//   1.5       a number, every stored digit             =1.5   the value Excel saved with a formula (never calculated here)
//   =         a formula without a saved value          ~0.5   a number shown in another size (50 %, thousands)
//   '0,5      text that looks like a number            #N/A   an error of Excel      2026-01-31 10:00:00   a date or a clock time
// "=" stands in front of whatever a formula gave: =1.5  =~0.5  ='0,5 (any text)  =#N/A  =TRUE. Text of a cell that itself
// starts with one of = ' ~ gets a ' in front, so a mark is never mistaken. This file has no imports.
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i, ERROR = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!)$/;
const DATE = /^(\d{4}-\d\d-\d\d( \d\d:\d\d:\d\d(\.\d+)?)?|\d+:\d\d:\d\d(\.\d+)?|date [\d.+-].*)$/, BOOL = /^(TRUE|FALSE)$/, MARK = /^=?['~]?/;

export const SHEET_REASONS = { formula_without_number: 'a formula without a saved number', excel_error: 'an Excel error value', date_or_time: 'a date or a clock time, not a number', true_false: 'TRUE or FALSE, not a number', no_group: 'no usable value in the column that separates the curves' };
const isFormula = cell => cell[0] === '=';
/* a cell of the text -> {v} or {bad}; asText reads a number typed as text, with the decimal separator the user chose */
export function sheetNumber(cell, asText) {
  const c = String(cell).trim(), s = c.replace(/^=/, '');
  if (c === '=') return { bad: 'formula_without_number' };
  if (s[0] === "'") return asText(s.slice(1));
  if (ERROR.test(s)) return { bad: 'excel_error' };
  if (DATE.test(s)) return { bad: 'date_or_time' };
  if (BOOL.test(s)) return { bad: 'true_false' };
  const t = s.replace(/^~/, '');
  if (!NUMBER.test(t)) return { bad: /^[+-]?(nan|inf(inity)?)$/i.test(t) ? 'nonfinite' : 'token' };
  const v = Number(t);
  return Number.isFinite(v) ? { v } : { bad: 'nonfinite' };
}
/* a header or name cell without its mark */
export const bare = cell => String(cell ?? '').replace(MARK, '');
/* the text without marks, for finding where the table starts */
export const bareText = text => text.replace(/(^|\t)("?)=?['~]?/gm, '$1$2');
export const textNumbers = cells => cells.filter(c => /^=?'/.test(c)).map(bare);
/* the value of a cell that names a curve: 10, =10, '10 and =10.000000000000002 are the same one. '' for an empty cell,
   null where there is no value to use (an error, a formula without a saved value) */
export function sheetLabel(cell, asText) {
  const c = String(cell ?? '').trim(), s = bare(c).trim();
  if (c === '') return '';
  if (s === '' || (ERROR.test(s) && !/^=?'/.test(c))) return null;
  const x = sheetNumber(c, asText);
  if (x.bad === 'nonfinite') return null;
  return x.bad ? s : String(+x.v.toPrecision(12));
}

export const letters = k => { let s = ''; for (let n = k + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const spans = rows => { const out = []; for (const r of rows) { const l = out[out.length - 1]; if (l && l[1] === r - 1) l[1] = r; else out.push([r, r]); } return out.slice(0, 20).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ') + (out.length > 20 ? ', …' : ''); };
const print = list => { let h = 0x811c9dc5; for (const s of list) for (let i = 0; i <= s.length; i++) h = Math.imul(h ^ (i < s.length ? s.charCodeAt(i) : 0x1f), 0x01000193); return (h >>> 0).toString(16).padStart(8, '0'); };
/* what must be ticked, and what is only said, about the columns in use (label: the column that separates curves). The id of a
   tick holds a fingerprint of the sheet name and of the very cells, so it is worth nothing for another sheet or other values.
   said: the same as a statement, for the Provenance sheet */
export function sheetChecks(t, cols, { sheet = '', ack = [], label = null } = {}) {
  const confirms = [], warnings = [], rows = t.records.filter(r => !r.units);
  for (const c of new Set(label === null ? cols : [...cols, label])) {
    const pick = f => rows.filter(r => r.cells[c] && f(r.cells[c])), h = t.header[c], name = h ? `"${h}"` : `column ${letters(c)}`, where = l => `column ${letters(c)}, row${l.length > 1 ? 's' : ''} ${spans(l.map(r => r.line))}`, id = (kind, l) => `${kind}:${c}:${print([sheet, ...l.map(r => `${r.line} ${r.cells[c]}`)])}`;
    const usable = s => { const v = s.slice(1); return v !== '' && !ERROR.test(v) && (c === label || !(DATE.test(v) || BOOL.test(v))); };
    const formulas = pick(s => isFormula(s) && usable(s)), scaled = pick(s => /^=?~/.test(s)), typed = pick(s => /^=?'\s*[+-]?[.,\d]/.test(s)), n = formulas.length;
    if (n) {
      const q = id('formula', formulas);
      confirms.push({ id: q, text: `${n} cell${n > 1 ? 's' : ''} of ${name} (${where(formulas)}) ${n > 1 ? 'are formulas' : 'is a formula'}. This app does not calculate formulas. Tick to use the values Excel saved with them; they are old if the workbook was not recalculated before saving.`, said: `saved value${n > 1 ? 's' : ''} of ${n} formula${n > 1 ? 's' : ''} in ${name} (${where(formulas)}) used, not recalculated` });
      if (ack.includes(q)) warnings.push(`${n} value${n > 1 ? 's' : ''} of ${name} (${where(formulas)}) ${n > 1 ? 'were' : 'was'} saved by Excel with ${n > 1 ? 'formulas' : 'a formula'} and not recalculated, as you confirmed.`);
    }
    if (scaled.length) confirms.push({ id: id('scaled', scaled), text: `${name} is formatted as percent or thousands: Excel shows another number than it stores (50 % is stored as 0.5). The stored numbers are used. Tick when the unit chosen here fits the stored numbers.`, said: `stored numbers of ${name} (${where(scaled)}) used, which Excel shows as percent or thousands` });
    if (typed.length) warnings.push(`${typed.length} number${typed.length > 1 ? 's' : ''} of ${name} ${typed.length > 1 ? 'are' : 'is'} stored as text and read with the decimal separator chosen above.`);
  }
  return { confirms, warnings };
}
/* the ticks about the cells of one sheet; they are asked again for every other table */
export const isSheetTick = id => /^(formula|scaled):/.test(id);

/* ---------- text on its way into a CSV file ---------- */
// there is one way only to read a run of digits: with two, the time to refuse a text grows with the square of its length or worse
const N = '[+\\-]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)(?:[eE][+\\-]?\\d+)?', ONE = new RegExp(`^${N}$`), ALONE = new RegExp(`^${N}\\s*(?:$|[,;\\t\\r\\n])`);
/* An apostrophe in front of everything a spreadsheet would read as the start of a formula: at the start of the text, and after
   a comma, semicolon, tab or line break inside it, because a program set to another separator starts a new cell there. */
export const csvGuard = v => (typeof v !== 'string' ? v : v.replace(/^(?=[\t\r\n])/, "'").replace(/(^|[,;\t\r\n])((?:(?![,;\t\r\n])[\s"\u0000-\u001f\u00a0\ufeff])*)(?=[=+\-@＝＋－＠])/g, (all, sep, gap, at, whole) => (at + sep.length > 0 && ALONE.test(whole.slice(at + all.length)) ? all : `${sep}'${gap}`)));
/* the same, but text that is nothing except numbers (each part between spaces or semicolons) stays as it is */
export const csvText = v => (typeof v === 'string' && v.trim().split(/[;\s]+/).every(q => ONE.test(q)) ? v : csvGuard(v));
