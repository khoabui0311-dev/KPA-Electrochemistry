import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest } from '../src/importer.mjs';
import { newProject, addImport } from '../src/project.mjs';
import { setCircuit, fitNow } from '../src/fit.mjs';
import { figure } from '../src/figure.mjs';
import { newOptions, buildFigure, pixels, pngWithInfo } from '../src/export_figure.mjs';
import { freqs, arc, csv } from './synthetic.mjs';

const near = (a, b, tol, m = '') => assert.ok(Math.abs(a - b) <= tol, `${m} ${a} vs ${b}`);
const F = freqs(1e6, 1, 5);
async function two() {
  const p = newProject();
  for (const [name, R] of [['A <&"> 膜', 100], ['B', 3000]]) { const t = csv(F, arc(5, R, 1e-7)); await addImport(p, { name: `${name}.csv`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }); }
  return p;
}
const attrs = s => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
/* the marker positions of a series in the SVG, turned back into data with the axes stored in the metadata */
function readBack(svg, id, panel = 0) {
  const meta = JSON.parse(svg.match(/<metadata>(.*?)<\/metadata>/s)[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')), P = meta.panels[panel], g = svg.split('class="panel"')[panel + 1].split(`data-series="${id}"`)[1].split('</g>')[0];
  const inv = (v, a, lo, hi) => { const t = (v - lo) / (hi - lo); return a.scale === 'log' ? 10 ** (Math.log10(a.min) + t * (Math.log10(a.max) - Math.log10(a.min))) : a.min + t * (a.max - a.min); };
  return { meta, P, pts: [...g.matchAll(/<path [^>]*data-row[^>]*>/g)].map(m => { const a = attrs(m[0]); return { row: a['data-row'], x: inv(+a['data-cx'], P.x, P.box_pt[0], P.box_pt[2]), y: inv(+a['data-cy'], P.y, P.box_pt[3], P.box_pt[1]) }; }) };
}
test('Nyquist SVG: exact size, points at the data, sample names and equal scales', async () => {
  const p = await two(), before = JSON.stringify(p.spectra), r = buildFigure(p, { ...newOptions(), widthMm: 120, heightMm: 90 });
  const root = attrs(r.svg.match(/<svg [^>]*>/)[0]); assert.equal(root.width, '120mm'); assert.equal(root.height, '90mm'); near(+root.viewBox.split(' ')[2], 120 * 72 / 25.4, 1e-3);
  for (const x of p.spectra) { const { P, pts } = readBack(r.svg, x.id), px = (P.x.max - P.x.min) / (P.box_pt[2] - P.box_pt[0]); assert.equal(pts.length, F.length);
    pts.forEach((q, i) => { assert.equal(q.row, x.rows[i].rowId); near(q.x * 1000, x.rows[i].re, 1000 * px * 2e-3); near(q.y * 1000, -x.rows[i].im, 1000 * px * 2e-3); });
    near(px, (P.y.max - P.y.min) / (P.box_pt[3] - P.box_pt[1]), 1e-9, 'equal scale'); }
  assert.match(r.svg, /Z′ \(kΩ\)/); assert.match(r.svg, /A &lt;&amp;&quot;&gt; 膜/); assert.equal(JSON.stringify(p.spectra), before, 'the data are not changed');
  assert.deepEqual(readBack(r.svg, p.spectra[0].id).meta.sources.map(s => s.sample), ['A <&"> 膜', 'B']);
});
test('Bode SVG: both panels, logarithmic axes', async () => {
  const p = await two(), x = p.spectra[0], r = buildFigure(p, { ...newOptions(), kind: 'bode', heightMm: 120, ohm: 'Ω' });
  readBack(r.svg, x.id, 0).pts.forEach((q, i) => { near(Math.log10(q.x / F[i]), 0, 1e-3); near(q.y / Math.hypot(x.rows[i].re, x.rows[i].im), 1, 1e-3); });
  readBack(r.svg, x.id, 1).pts.forEach((q, i) => near(q.y, Math.atan2(x.rows[i].im, x.rows[i].re) * 180 / Math.PI, 0.01));
});
test('what the reader must know is said and stored: clipping, unit, old and doubtful fits, unusable rows', async () => {
  const p = await two(), x = p.spectra[0]; p.spectra[1].visible = false;
  let r = buildFigure(p, { ...newOptions(), xMax: '0.05', ohm: 'kΩ', yLabel: 'Imaginary part' }); const out = x.rows.filter(q => q.re > 50).length;
  assert.ok(r.notes.some(n => n.startsWith(`${out} points lie outside`)), r.notes.join()); assert.match(r.notes.join(), /names no unit/); assert.match(r.notes.join(), /no longer have equal/); assert.match(r.svg, /names no unit/);
  setCircuit(x.fit, 'R1-CPE1'); x.fitResult = fitNow(p, x).result; x.fit.fmin = '10'; x.rows[3].status = 'quarantined';
  r = buildFigure(p, newOptions()); assert.match(r.notes.join(), /fit is OUT OF DATE/); assert.match(r.notes.join(), /check the fit/); assert.match(r.notes.join(), /1 unusable row/); assert.match(r.svg, new RegExp(`data-series="${x.id}-fit"`));
  assert.equal(buildFigure(p, { ...newOptions(), kind: 'fitres' }).panels.length, 2);
  for (const [o, re] of [[{ widthMm: 5 }, /Width must/], [{ dpi: NaN }, /Resolution/], [{ xMin: '3', xMax: '1' }, /lower limit/], [{ yMin: 'a' }, /not a number/], [{ kind: 'arrhenius' }, /No temperature series/], [{ widthMm: 20, heightMm: 20, fontPt: 12 }, /too small/], [{ kind: 'mod', xMin: '-1' }, /above zero/]]) assert.match(buildFigure(p, { ...newOptions(), ...o }).errors.join(), re);
});
test('figure options reach the SVG', () => {
  const s = figure({ panels: [{ x: { label: 'x (s)' }, y: { label: 'y (V)' }, series: [{ id: 'a', name: 'a', slot: 0, points: [{ x: 0, y: 0 }, { x: 1, y: 2, breakBefore: true }, { x: 2, y: 3 }] }] }] }, { fontPt: 9, linePt: 1.7, legend: false, font: 'Times' }).svg;
  assert.match(s, /font-size="9"/); assert.match(s, /font-family="Times"/); assert.match(s, /stroke-width="1.7"/); assert.doesNotMatch(s, /class="legend"/); assert.equal(s.match(/class="line" d="([^"]*)"/)[1].match(/M/g).length, 2, 'a gap in the data stays a gap');
});
test('PNG: pixels follow size and resolution; pHYs and text are valid chunks', () => {
  assert.deepEqual(pixels({ widthMm: 85, heightMm: 70, dpi: 600 }), { w: 2008, h: 1654 });
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')), out = Buffer.from(pngWithInfo(png, 600, { a: 'Ω' })), types = [];
  for (let i = 8; i < out.length; i += 12 + out.readUInt32BE(i)) { const n = out.readUInt32BE(i), t = out.toString('latin1', i + 4, i + 8); types.push(t); if (t === 'pHYs') { assert.equal(out.readUInt32BE(i + 8), 23622); assert.equal(out[i + 16], 1); } if (t === 'iTXt') assert.match(out.toString('utf8', i + 8, i + 8 + n), /\{"a":"Ω"\}/); }
  assert.deepEqual(types, ['IHDR', 'pHYs', 'iTXt', 'IDAT', 'IEND']);
});
