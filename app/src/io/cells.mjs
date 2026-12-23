// How a worksheet is written as text for the importers: one line per row (line number = Excel row number), a tab between
// cells. The text keeps what a plain table would lose, with a mark in front of the cell:
//   1.5       a number, every stored digit             =1.5   the number Excel saved with a formula (never calculated here)
//   =         a formula without a saved number         ~0.5   a number shown in another size (50 %, thousands)
//   '0,5      text that looks like a number            #N/A   an error of Excel      2026-01-31 10:00:00   a date or a clock time
// Marks may be combined (=~0.5). This file is pure and has no imports, so importers and tests can use it freely.
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i, MARKED = /^=?~?[+-]?[.\d]/, ERROR = /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!|GETTING_DATA|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!)$/;
const DATE = /^(\d{4}-\d\d-\d\d( \d\d:\d\d:\d\d(\.\d+)?)?|\d+:\d\d:\d\d(\.\d+)?|date [\d.+-].*)$/;

export const SHEET_REASONS = { formula_without_number: 'a formula without a saved number', excel_error: 'an Excel error value', date_or_time: 'a date or a clock time, not a number', true_false: 'TRUE or FALSE, not a number' };
/* a cell of the text -> {v} or {bad}; asText reads a number typed as text, with the decimal separator the user chose */
export function sheetNumber(cell, asText) {
  const s = String(cell).trim();
  if (s[0] === "'") return asText(s.slice(1));
  if (ERROR.test(s)) return { bad: 'excel_error' };
  if (DATE.test(s)) return { bad: 'date_or_time' };
  if (/^=?(TRUE|FALSE)$/.test(s)) return { bad: 'true_false' };
  if (s === '=') return { bad: 'formula_without_number' };
  const t = s.replace(/^=?~?/, '');
  if (!NUMBER.test(t)) return { bad: /^[+-]?(nan|inf(inity)?)$/i.test(t) ? 'nonfinite' : 'token' };
  const v = Number(t);
  return Number.isFinite(v) ? { v } : { bad: 'nonfinite' };
}
/* a header or name cell without its mark */
export const bare = cell => String(cell ?? '').replace(/^(?:'|=?~?(?=[+-]?[.\d]))/, '');
/* the text without marks, for finding where the table starts */
export const bareText = text => text.replace(/(^|\t)(?:'|=?~?(?=[+-]?[.\d]))/gm, '$1');
export const textNumbers = cells => cells.filter(c => c[0] === "'").map(c => c.slice(1));

/* what must be ticked, and what is only said, about the columns in use */
export function sheetChecks(t, cols) {
  const confirms = [], warnings = [], rows = t.records.filter(r => !r.units);
  for (const c of new Set(cols)) {
    const cells = rows.map(r => r.cells[c] ?? ''), n = f => cells.filter(f).length, name = `"${t.header[c] || `column ${c + 1}`}"`;
    const formulas = n(s => s[0] === '=' && s.length > 1 && MARKED.test(s)), scaled = n(s => /^=?~/.test(s)), typed = n(s => s[0] === "'");
    if (formulas) confirms.push({ id: `formula:${c}`, text: `${formulas} cell${formulas > 1 ? 's' : ''} of ${name} ${formulas > 1 ? 'are formulas' : 'is a formula'}. This app does not calculate formulas. Tick to use the numbers Excel saved with them; they are old if the workbook was not recalculated before saving.` });
    if (scaled) confirms.push({ id: `scaled:${c}`, text: `${name} is formatted as percent or thousands: Excel shows another number than it stores (50 % is stored as 0.5). The stored numbers are used. Tick when the unit chosen here fits the stored numbers.` });
    if (typed) warnings.push(`${typed} number${typed > 1 ? 's' : ''} of ${name} ${typed > 1 ? 'are' : 'is'} stored as text and read with the decimal separator chosen above.`);
  }
  return { confirms, warnings };
}
