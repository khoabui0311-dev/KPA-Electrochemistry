// Reading Excel workbooks (.xlsx, .xlsm). Why not XLSXIO.read of the Library: it returns the saved number of a formula, the
// serial number of a date and an error value without saying so, and unpacks without a size limit. Values are the same as
// XLSXIO.read gives where both read a plain cell (compared in app/e2e/io.mjs). Nothing in the file is calculated or run:
// formulas, macros, links and external data are not followed.
import { Instr } from '../../lib/kpa_instrument_io.mjs';

export const LIMITS = { part: 200e6, total: 400e6, entries: 5000, rows: 1048576, cols: 16384, cells: 4e6, places: 3e7 };
export class WorkbookError extends Error {}
const no = text => { throw new WorkbookError(text); }, damaged = what => no(`the workbook is damaged (${what})`);

/* ---------- zip ---------- */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
export const isZip = u8 => u8[0] === 0x50 && u8[1] === 0x4b, isOle = u8 => u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0;

function directory(u8, lim) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), files = new Map(), td = new TextDecoder();
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) damaged('its end is missing');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  if (n === 0xffff || p === 0xffffffff) no('the workbook uses the zip64 format, which is not supported. Save it again in Excel');
  if (n > lim.entries) no(`the workbook has ${n} parts; at most ${lim.entries} are read`);
  for (let k = 0; k < n; k++) {
    if (p + 46 > e || dv.getUint32(p, true) !== 0x02014b50) damaged('its list of parts');
    const nl = dv.getUint16(p + 28, true), name = td.decode(u8.subarray(p + 46, p + 46 + nl)).toLowerCase();
    if (files.has(name)) damaged(`two parts named ${name}`);
    if (dv.getUint16(p + 8, true) & 1) no('the workbook is encrypted');
    files.set(name, { method: dv.getUint16(p + 10, true), crc: dv.getUint32(p + 16, true), packed: dv.getUint32(p + 20, true), size: dv.getUint32(p + 24, true), at: dv.getUint32(p + 42, true) });
    p += 46 + nl + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return { dv, files };
}
/* unpacks at most `max` bytes, whatever the file says about its size */
async function inflate(u8, max) {
  const parts = [], rd = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  let n = 0;
  for (;;) {
    let r; try { r = await rd.read(); } catch { damaged('a part cannot be unpacked'); }
    if (r.done) break;
    n += r.value.length; parts.push(r.value);
    if (n > max) { await rd.cancel().catch(() => {}); no(`a part of the workbook is larger than ${Math.round(max / 1e6)} MB when unpacked`); }
  }
  const out = new Uint8Array(n); n = 0;
  for (const q of parts) { out.set(q, n); n += q.length; }
  return out;
}
function parts(u8, lim) {
  const { dv, files } = directory(u8, lim);
  let left = lim.total;
  return { has: name => files.has(name.toLowerCase()), async text(name) {
    const f = files.get(name.toLowerCase()); if (!f) return null;
    if (f.at + 30 > u8.length || dv.getUint32(f.at, true) !== 0x04034b50) damaged(name);
    const a = f.at + 30 + dv.getUint16(f.at + 26, true) + dv.getUint16(f.at + 28, true), raw = u8.subarray(a, a + f.packed), max = Math.min(lim.part, left);
    if (raw.length !== f.packed) damaged(`${name} is cut off`);
    if (f.size > max) no(`a part of the workbook is larger than ${Math.round(max / 1e6)} MB when unpacked`);
    const data = f.method === 0 ? raw : f.method === 8 ? await inflate(raw, max) : no('the workbook uses an unknown compression');
    if (data.length !== f.size || crc32(data) !== f.crc) damaged(`${name} does not match its checksum`);
    left -= data.length;
    const t = new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : 'utf-8', { fatal: true });
    try { return t.decode(data); } catch { return damaged(`${name} is not text`); }
  } };
}

/* ---------- XML: elements, attributes and text; no DTD, no external entities ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = s => (s.includes('&') ? s.replace(/&([^;&]*);?/g, (m, e) => {
  if (Object.hasOwn(ENT, e)) return ENT[e];
  const c = /^#x[\da-f]+$/i.test(e) ? parseInt(e.slice(2), 16) : /^#\d+$/.test(e) ? +e.slice(1) : -1;
  return c >= 0 && c <= 0x10ffff ? String.fromCodePoint(c) : damaged(`unknown entity ${m.slice(0, 20)}`);
}) : s);
const local = s => { const i = s.indexOf(':'); return i < 0 ? s : s.slice(i + 1); };
const RE = {};
/* an attribute without its prefix, except where the prefix matters (r:id beside sheetId) */
const attr = (s, name) => { const m = s && s.match(RE[name] ||= new RegExp(`(?:^|\\s)${name === 'id' ? '[\\w.-]+:id' : name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)); return m ? unesc(m[1] ?? m[2]) : null; };
function scan(xml, { open, close = () => {}, text = () => {} }) {
  let i = 0, depth = 0; const n = xml.length;
  while (i < n) {
    const a = xml.indexOf('<', i);
    if (a < 0) break;
    if (a > i) text(xml.slice(i, a), false);
    const c = xml.charCodeAt(a + 1);
    if (c === 33) {                                                        // <!
      if (xml.startsWith('<!--', a)) { const b = xml.indexOf('-->', a); if (b < 0) damaged('open comment'); i = b + 3; continue; }
      if (xml.startsWith('<![CDATA[', a)) { const b = xml.indexOf(']]>', a); if (b < 0) damaged('open text'); text(xml.slice(a + 9, b), true); i = b + 3; continue; }
      no('the workbook contains a document type definition; it is not opened');
    }
    if (c === 63) { const b = xml.indexOf('?>', a); if (b < 0) damaged('open instruction'); i = b + 2; continue; }
    let j = a + 1, q = 0;
    for (; ; j++) { if (j >= n) damaged('a tag is cut off'); const k = xml.charCodeAt(j); if (q) { if (k === q) q = 0; } else if (k === 34 || k === 39) q = k; else if (k === 62) break; }
    if (c === 47) { depth--; close(local(xml.slice(a + 2, j).trim())); } else {
      const self = xml.charCodeAt(j - 1) === 47, body = xml.slice(a + 1, self ? j - 1 : j), sp = body.search(/\s/), name = local(sp < 0 ? body : body.slice(0, sp));
      open(name, sp < 0 ? '' : body.slice(sp)); if (self) close(name); else depth++;
    }
    i = j + 1;
  }
  if (depth) damaged('a part ends too early');
}

/* ---------- number formats: which numbers are dates, and which are shown in another size ---------- */
function formatKind(id, code) {
  if (code === undefined) { if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 50 && id <= 58)) return 'date'; if (id >= 45 && id <= 47) return id === 46 ? 'span' : 'date'; return id === 9 || id === 10 ? 'scaled' : ''; }
  const s = code.replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!(h+|m+|s+)\])[^\]]*\]/gi, '').split(';')[0];
  if (/\[(h+|m+|s+)\]/i.test(s)) return 'span';
  if (/general|standard/i.test(s)) return '';
  if (/[ymdhs]/i.test(s)) return 'date';
  return /%/.test(s) || /[0#?],+(?![0#?,])/.test(s) ? 'scaled' : '';
}
const p2 = v => String(v).padStart(2, '0');
function clock(raw, kind, d1904) {
  const v = Number(raw);
  if (!(v >= 0 && v < 2958466)) return `date ${raw}`;
  const ms = Math.round(v * 864e5), hms = t => `${p2(Math.floor(t / 36e5))}:${p2(Math.floor(t / 6e4) % 60)}:${p2(Math.floor(t / 1e3) % 60)}${t % 1000 ? `.${String(t % 1000).padStart(3, '0')}` : ''}`;
  if (kind === 'span' || v < 1) return hms(ms);
  const d = new Date(Date.UTC(1899, 11, 30) + ms + (d1904 ? 1462 : v < 60 ? 1 : 0) * 864e5);
  return `${d.toISOString().slice(0, 10)} ${hms(ms % 864e5)}`;
}
function readStyles(xml) {
  const codes = new Map(), kinds = []; let inXfs = false;
  if (xml) scan(xml, { open(t, a) { if (t === 'numFmt') codes.set(+attr(a, 'numFmtId'), attr(a, 'formatCode') || ''); else if (t === 'cellXfs') inXfs = true; else if (t === 'xf' && inXfs) kinds.push(+attr(a, 'numFmtId') || 0); }, close(t) { if (t === 'cellXfs') inXfs = false; } });
  return kinds.map(id => formatKind(id, codes.get(id)));
}
function readShared(xml) {
  const out = []; let cur = '', on = false, skip = 0;
  if (xml) scan(xml, { open(t) { if (t === 'si') cur = ''; else if (t === 't') on = !skip; else if (t === 'rPh') skip++; }, close(t) { if (t === 'si') out.push(cur); else if (t === 't') on = false; else if (t === 'rPh') skip--; }, text(s, raw) { if (on) cur += raw ? s : unesc(s); } });
  return out;
}

/* ---------- one worksheet ---------- */
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const column = ref => { let n = 0, i = 0; for (; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c >= 65 && c <= 90) n = n * 26 + c - 64; else break; } return n && i <= 3 && /^[1-9]\d*$/.test(ref.slice(i)) ? [n - 1, +ref.slice(i) - 1] : damaged(`cell address ${ref.slice(0, 12)}`); };
const quoted = s => (s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s);
const looksNumeric = s => Number.isFinite(Instr.num(s)) && !/\d\s+\d/.test(s);
const plain = s => s.replace(/_x([\da-f]{4})_/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/[\s\u0000-\u001f\u0085]+/g, ' ').trim();
const asText = s => { const t = plain(s); return looksNumeric(t) || /^['=~]/.test(t) ? `'${t}` : t; };
/* the mark of a value that a formula gave (io/cells.mjs); text: the workbook says that it is text */
const ofFormula = (s, text = !/^(~?[+-]?[.\d]|#|date |(TRUE|FALSE)$)/.test(s)) => (text && s[0] !== "'" ? `='${s}` : `=${s}`);

function readSheet(xml, shared, kinds, d1904, lim, room) {
  const rows = [], arrays = [], n = { cells: 0, formulas: 0, empty: 0, dates: 0, errors: 0, hiddenRows: 0, hiddenCols: 0, merged: 0, cols: 0 };
  let ri = -1, ci = -1, row = null, c = null, on = '', skip = 0, places = 0;
  function put() {
    let s = '', { t } = c; const v = c.v.trim();
    if (t === 's') { if (c.hasV) { if (!/^\d+$/.test(v) || shared[+v] === undefined) damaged('a text is missing'); s = asText(shared[+v]); } }
    else if (t === 'inlineStr') s = asText(c.is);
    else if (t === 'str') s = asText(c.v);
    else if (t === 'e') { s = v || '#N/A'; n.errors++; } else if (t === 'b') s = v ? (v === '1' || v === 'true' ? 'TRUE' : 'FALSE') : '';
    else if (t === 'd') { s = plain(v).replace('T', ' ').replace(/Z$/, ''); if (s) n.dates++; }
    else if (v) {
      if (!NUMBER.test(v)) damaged(`the number ${v.slice(0, 20)}`);
      const k = kinds[c.s] || '';
      if (k === 'date' || k === 'span') { s = clock(v, k, d1904); n.dates++; } else s = k === 'scaled' ? `~${v}` : v;
    }
    // whatever a formula gave keeps its origin; a formula that gave an empty text is an empty cell
    if (c.f) { n.formulas++; if (!s && !(t === 'str' && c.hasV)) { s = '='; n.empty++; } else if (s) s = ofFormula(s, t === 'str' || t === 's' || t === 'inlineStr'); }
    if (s) { if (row[ci] !== undefined) damaged(`the cell in row ${ri + 1}, column ${ci + 1} occurs twice`); row[ci] = s; if (++n.cells > room.cells) no(`the workbook has more than ${lim.cells / 1e6} million filled cells`); if (ci + 1 > n.cols) n.cols = ci + 1; }
  }
  scan(xml, {
    open(t, a) {
      if (t === 'c') { if (!row) damaged('a cell outside a row'); const ref = attr(a, 'r'); if (ref) { const [x, y] = column(ref); if (y !== ri) damaged(`cell ${ref} in row ${ri + 1}`); ci = x; } else ci++; if (ci >= lim.cols) no(`the sheet has more than ${lim.cols} columns`); c = { t: attr(a, 't') || 'n', s: +(attr(a, 's') || 0), v: '', is: '', f: false, hasV: false }; }
      else if (t === 'row') { const r = attr(a, 'r'); ri = r === null ? ri + 1 : +r - 1; if (!(Number.isInteger(ri) && ri >= 0)) damaged('a row number'); if (ri >= lim.rows) no(`the sheet has more than ${lim.rows} rows`); row = rows[ri] ||= []; ci = -1; if (/^(1|true)$/.test(attr(a, 'hidden') || '')) n.hiddenRows++; }
      else if (c && t === 'v') { on = 'v'; c.hasV = true; } else if (c && t === 't') on = skip ? '' : 'is'; else if (t === 'rPh') skip++;
      else if (c && t === 'f') { c.f = true; const ref = attr(a, 'ref'); if (ref && /^(array|dataTable)$/.test(attr(a, 't') || '')) arrays.push(ref); }
      else if (t === 'col' && /^(1|true)$/.test(attr(a, 'hidden') || '')) n.hiddenCols += Math.max(1, Math.min(lim.cols, +attr(a, 'max') - +attr(a, 'min') + 1)); else if (t === 'mergeCell') n.merged++;
    },
    close(t) { if (t === 'c') { put(); c = null; on = ''; } else if (t === 'v' || t === 't') on = ''; else if (t === 'rPh') skip--; else if (t === 'row') { places += row.length; if (places > lim.places) no('the filled cells of the sheet lie too far apart to be a table'); row = null; } },
    text(s, raw) { if (on) c[on] += raw ? s : unesc(s); },
  });
  // cells filled by one array formula carry no formula of their own
  for (const ref of arrays) { const [a, b = a] = ref.split(':').map(column); for (let y = a[1]; y <= Math.min(b[1], rows.length - 1); y++) for (let x = a[0]; rows[y] && x <= Math.min(b[0], rows[y].length - 1); x++) if (rows[y][x] && rows[y][x][0] !== '=') { rows[y][x] = ofFormula(rows[y][x]); n.formulas++; } }
  room.cells -= n.cells;
  const line = r => (r ? Array.from(r, v => (v === undefined ? '' : quoted(v))).join('\t') : '');
  let last = rows.length; while (last && !rows[last - 1]?.length) last--;
  return { text: Array.from({ length: last }, (_, i) => line(rows[i])).join('\n') + (last ? '\n' : ''), rows: last, ...n };
}

/* ---------- the workbook ---------- */
const join = (dir, target) => { if (target[0] === '/') return target.slice(1); const p = dir.split('/').filter(Boolean); for (const s of target.split('/')) if (s === '..') p.pop(); else if (s && s !== '.') p.push(s); return p.join('/'); };
async function relations(z, part) {
  const cut = part.lastIndexOf('/') + 1, xml = await z.text(`${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`), out = new Map();
  if (xml) scan(xml, { open(t, a) { if (t === 'Relationship' && attr(a, 'TargetMode') !== 'External') out.set((a.match(/(?:^|\s)Id\s*=\s*["']([^"']*)/) || [])[1], { type: (attr(a, 'Type') || '').split('/').pop(), path: join(part.slice(0, cut), attr(a, 'Target') || '') }); } });
  return out;
}
/* what the user should know about a sheet before its numbers are used */
export function sheetNotes(s) {
  const many = (n, one, more) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
  return [s.state !== 'visible' && 'This sheet is hidden in Excel.', s.hiddenRows && `${many(s.hiddenRows, 'row is', 'rows are')} hidden in Excel (perhaps by a filter) and read like the others.`, s.hiddenCols && `${many(s.hiddenCols, 'column is', 'columns are')} hidden in Excel.`,
    s.merged && `${many(s.merged, 'group of cells is', 'groups of cells are')} merged: only the first cell of a group has a value.`, s.dates && `${many(s.dates, 'cell holds a date or a clock time', 'cells hold dates or clock times')}: they are not used as numbers.`].filter(Boolean);
}
/* -> {sheets: [{name, state, text, rows, cols, cells, formulas, …} | {name, state, error}]}; throws WorkbookError */
export async function openWorkbook(bytes, limits = {}) {
  const lim = { ...LIMITS, ...limits };
  if (isOle(bytes)) no('this is an old .xls file or a workbook with a password. Save it in Excel as .xlsx without a password');
  if (!isZip(bytes)) no('this is not an Excel workbook');
  try {
    const z = parts(bytes, lim), root = [...(await relations(z, '')).values()].find(r => r.type === 'officeDocument'), main = root?.path || 'xl/workbook.xml';
    if (/\.bin$/i.test(main)) no('binary workbooks (.xlsb) are not supported. Save it as .xlsx');
    const wb = await z.text(main); if (wb === null) no(z.has('content.xml') ? 'OpenDocument files (.ods) are not supported. Save it as .xlsx' : 'this is not an Excel workbook');
    const rels = await relations(z, main), part = type => [...rels.values()].find(r => r.type === type)?.path, list = [];
    let d1904 = false;
    scan(wb, { open(t, a) { if (t === 'workbookPr') d1904 = /^(1|true)$/.test(attr(a, 'date1904') || ''); else if (t === 'sheet') list.push({ name: attr(a, 'name') || '', state: attr(a, 'state') || 'visible', rel: rels.get(attr(a, 'id')) }); } });
    if (!list.length) damaged('it has no sheets');
    if (new Set(list.map(s => s.name.toLowerCase())).size < list.length) damaged('two sheets have the same name');
    const shared = part('sharedStrings') ? readShared(await z.text(part('sharedStrings'))) : [], kinds = part('styles') ? readStyles(await z.text(part('styles'))) : [], room = { cells: lim.cells }, sheets = [];
    for (const { name, state, rel } of list) {
      if (rel?.type !== 'worksheet') { sheets.push({ name, state, error: rel?.type === 'chartsheet' ? 'a chart, no cells' : 'not a worksheet' }); continue; }
      const xml = await z.text(rel.path); if (xml === null) damaged(`the sheet "${name}" is missing`);
      const s = readSheet(xml, shared, kinds, d1904, lim, room);
      sheets.push({ name, state, ...s, ...(s.cells ? {} : { error: 'empty' }) });
    }
    return { sheets };
  } catch (e) { if (e instanceof WorkbookError) throw e; if (e instanceof RangeError) damaged('its structure'); throw e; }
}
