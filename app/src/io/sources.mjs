// Files with several tables (workbooks) for the importers. openSource() unpacks a workbook once; after that sheetText() gives
// the text of a sheet at once, from the same bytes. The bytes stay as they are: the project stores the workbook itself.
import { isSheetTick } from './cells.mjs';
import { openWorkbook, isZip, isOle, sheetNotes } from './xlsx.mjs';

const books = new WeakMap();                                                  // bytes -> workbook
export const isWorkbook = bytes => isZip(bytes) || isOle(bytes);
/* must be awaited before a workbook is read; other files pass through */
export async function openSource(name, bytes) {
  if (!isWorkbook(bytes)) return null;
  if (!books.has(bytes)) { try { books.set(bytes, await openWorkbook(bytes)); } catch (e) { throw new Error(`${name}: ${e.message}.`); } }
  return books.get(bytes);
}
export function sheetText(name, bytes, sheet) {
  const b = books.get(bytes);
  if (!b) throw new Error(`${name}: ${isOle(bytes) ? 'this is an old .xls file or a workbook with a password. Save it in Excel as .xlsx without a password.' : 'the Excel workbook could not be opened.'}`);
  const s = b.sheets.find(x => x.name === sheet);
  if (!s) throw new Error(sheet === undefined ? `${name} is an Excel workbook: choose a sheet.` : `${name} has no sheet "${sheet}".`);
  if (s.error) throw new Error(`${name}, sheet "${sheet}": ${s.error}.`);
  return s.text;
}
export const notesOf = (bytes, sheet) => { const s = books.get(bytes)?.sheets.find(x => x.name === sheet); return s && !s.error ? sheetNotes(s) : []; };
export const labelOf = it => (it.sheet === undefined ? it.name : `${it.name} › ${it.sheet}`);
/* settings of one file for the next one: only between tables of the same sort, and each keeps its own sheet. What was ticked
   about the cells of one sheet (formulas, percent) is not taken over: it is asked for every sheet of every file */
export function settingsFor(settings, it) {
  if ((settings.sheet === undefined) !== (it.sheet === undefined)) return null;
  if (it.sheet === undefined) return settings;
  const s = { ...structuredClone(settings), sheet: it.sheet };
  for (const k of ['ack', 'acknowledged']) if (s[k]) s[k] = s[k].filter(id => !isSheetTick(id));
  return s;
}
/* Files as chosen -> one item per table. choose(name, sheets) returns the names of the wanted sheets, or null.
   A file that cannot be opened does not stop the others. -> {items, report: [{label, state, text}]} */
export async function expandItems(files, choose) {
  const items = [], report = [];
  for (const it of files) {
    try {
      const b = it.sheet === undefined ? await openSource(it.name, it.bytes) : null;
      if (!b) { items.push(it); continue; }
      const usable = b.sheets.filter(s => !s.error);
      if (!usable.length) throw new Error(`${it.name}: no sheet holds cells.`);
      const names = b.sheets.length === 1 ? [b.sheets[0].name] : await choose(it.name, b.sheets);
      if (!names) { report.push({ label: it.name, state: 'cancelled', text: 'no sheet chosen' }); continue; }
      for (const s of b.sheets) if (names.includes(s.name)) items.push({ ...it, sheet: s.name }); else report.push({ label: labelOf({ ...it, sheet: s.name }), state: 'not chosen', text: s.error || '' });
    } catch (e) { report.push({ label: it.name, state: 'refused', text: e.message }); }
  }
  return { items, report };
}
