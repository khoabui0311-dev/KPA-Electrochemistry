// Helpers of the spreadsheet and .mpr tests. All files made here are synthetic.
import { XLSXIO } from '../lib/kpa_instrument_io.mjs';
const enc = s => new TextEncoder().encode(s);
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const zip = async files => new Uint8Array(await XLSXIO.zip(Object.entries(files).map(([name, data]) => ({ name, data }))).arrayBuffer());
/* a workbook from raw sheet XML: {name: sheetData XML}; extra: more or other parts */
export const rawBook = (sheets, extra = {}) => { const n = Object.keys(sheets); return zip({
  '_rels/.rels': `<Relationships><Relationship Id="a" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<workbook ${NS}>${extra.pr || ''}<sheets>${n.map((s, i) => `<sheet name="${s}" sheetId="${i + 1}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships>${n.map((s, i) => `<Relationship Id="r${i}" Type="${REL}/worksheet" Target="worksheets/s${i}.xml"/>`).join('')}<Relationship Id="st" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml': extra.styles || '<styleSheet/>', ...Object.fromEntries(n.map((s, i) => [`xl/worksheets/s${i}.xml`, `<worksheet ${NS}>${sheets[s]}</worksheet>`])), ...(extra.parts || {}) }); };
export const rowsXml = rows => `<sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((c, k) => (c === null ? '' : typeof c === 'number' ? `<c r="${String.fromCharCode(65 + k)}${i + 1}"><v>${c}</v></c>` : c[0] === '<' ? c : `<c r="${String.fromCharCode(65 + k)}${i + 1}" t="inlineStr"><is><t>${c}</t></is></c>`)).join('')}</row>`).join('')}</sheetData>`;

/* a .mpr file in the layout the Library reader decodes (version 2, codes of one byte, records at 100), as in the Library's own test */
const SIZE = { 1: 1, 4: 8, 6: 4, 8: 4, 24: 8, 32: 4, 37: 4, 38: 4 }, F8 = new Set([4, 24]);
export function mprFile({ ids, rows, ver = 2, set = 'x' }) {
  const R = ids.reduce((s, id) => s + SIZE[id], 0), data = new Uint8Array(100 + rows.length * R), dv = new DataView(data.buffer);
  dv.setUint32(0, rows.length, true); dv.setUint8(4, ids.length); ids.forEach((id, k) => dv.setUint8(5 + k, id));
  rows.forEach((r, j) => { let o = 100 + j * R; ids.forEach((id, k) => { if (id === 1) dv.setUint8(o, r[k]); else if (F8.has(id)) dv.setFloat64(o, r[k], true); else dv.setFloat32(o, r[k], true); o += SIZE[id]; }); });
  const mod = (name, body) => { const h = new Uint8Array(57 + body.length), v = new DataView(h.buffer); h.set(enc(`MODULE${name.padEnd(10, ' ')}`)); v.setUint32(41, body.length, true); v.setUint32(45, ver, true); h.set(enc('12/17/26'), 49); h.set(body, 57); return h; };
  const parts = [enc('BIO-LOGIC MODULAR FILE\x1a                         \0\0\0\0'), mod('VMP Set', enc(`${set}\r\n`)), mod('VMP data', data)], out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export const mptFile = (header, rows, { digits = 7, comma = false } = {}) => { const t = ['EC-Lab ASCII FILE', 'Nb header lines : 5', 'EC-LAB for windows v11.43 (software)', '', `${header.join('\t')}\t`, ...rows.map(r => r.map(v => v.toExponential(digits)).join('\t'))].join('\r\n') + '\r\n'; return comma ? t.replace(/(\d)\.(\d+e)/g, '$1,$2') : t; };
export const EIS_IDS = [1, 32, 37, 38, 24], EIS_HEAD = ['freq/Hz', 'Re(Z)/Ohm', '-Im(Z)/Ohm', 'cycle number'];
export const eisRows = (seed, cycles) => Array.from({ length: cycles * 9 }, (_, i) => [2, Math.fround(10 ** (5 - (i % 9) / 2)), Math.fround(20 + seed + i / 7), Math.fround(3.3 * (i % 9) - 1), 1 + Math.floor(i / 9)]);
export { enc };
