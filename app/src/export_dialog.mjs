// The figure export dialog: settings on the left, the figure as it will be saved on the right.
import { h, fill } from './dom.mjs';
import { FIGURES as EIS_FIGURES, OHMS, FONT_NAMES, newOptions, buildFigure, isTemp, pixels, pngWithInfo } from './export_figure.mjs';
import { svgNode } from './fit_view.mjs';

let last = null;                                                              // settings are kept until the page closes
const SIZES = { '85 × 70 (one column)': [85, 70], '120 × 90': [120, 90], '170 × 110 (two columns)': [170, 110] };

export async function toPng(svg, o, metadata) {
  const { w, h: hh } = pixels(o);
  if (w * hh > 100e6) throw new Error(`${w} × ${hh} pixels are too many. Use a smaller size or resolution.`);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/width="[\d.]+mm" height="[\d.]+mm"/, `width="${w}" height="${hh}"`).replace('<svg ', '<svg preserveAspectRatio="none" '))}`;
  await img.decode();
  const c = h('canvas', { width: w, height: hh }), g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, hh);
  const blob = await new Promise(r => { c.toBlob(r, 'image/png'); });
  if (!blob) throw new Error('This browser could not make a picture of this size.');
  return pngWithInfo(new Uint8Array(await blob.arrayBuffer()), o.dpi, metadata);
}

/* custom: {figures: {key: title}, build(options), help} for the figures of another technique */
export function exportDialog({ project, equal, tab, custom = null }, { download, setStatus }) {
  const o = last || newOptions(), FIGURES = custom ? custom.figures : EIS_FIGURES;
  if (!Object.hasOwn(FIGURES, o.kind)) o.kind = Object.keys(FIGURES)[0];
  o.equal = equal;
  if (!custom && tab === 'temp' && !isTemp(o.kind) && project.series.some(q => q.result)) o.kind = 'arrhenius';
  let fig = null;
  const form = h('div', { class: 'exp-form' }), view = h('div', { class: 'exp-view' }), notes = h('div', { id: 'exp-notes', class: 'messages' });
  const svgBtn = h('button', { type: 'button', class: 'primary', id: 'exp-svg', onclick: () => save('svg') }, 'Save SVG'), pngBtn = h('button', { type: 'button', class: 'primary', id: 'exp-png', onclick: () => save('png') }, 'Save PNG');
  const dlg = h('dialog', { class: 'import', id: 'export', 'aria-label': 'Export figure' }, h('h2', {}, 'Export figure for publication'), h('div', { class: 'exp' }, form, h('div', {}, view, notes)),
    h('div', { class: 'buttons' }, h('span', { class: 'grow', id: 'exp-size' }), h('button', { type: 'button', id: 'exp-close', onclick: () => close() }, 'Close'), svgBtn, pngBtn));
  const close = () => { last = { ...o, xLabel: '', yLabel: '', y2Label: '', xMin: '', xMax: '', yMin: '', yMax: '' }; dlg.remove(); };
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  const set = (k, v) => { o[k] = v; if (k === 'kind') { Object.assign(o, { xLabel: '', yLabel: '', y2Label: '', xMin: '', xMax: '', yMin: '', yMax: '' }); drawForm(); fill(view); } draw(); };
  const wrap = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const num = (k, label, unit) => h('label', { class: 'field' }, h('span', {}, label), h('input', { id: `exp-${k}`, value: o[k], inputmode: 'decimal', oninput: e => set(k, /^\s*(\d+\.?\d*|\.\d+)\s*$/.test(e.target.value) ? +e.target.value : NaN) }), h('span', { class: 'unit' }, unit));
  const txt = (k, label, ph) => h('label', { class: 'field' }, h('span', {}, label), h('input', { id: `exp-${k}`, value: o[k], placeholder: ph, oninput: e => set(k, e.target.value) }));
  const pick = (k, label, list) => wrap(label, h('select', { id: `exp-${k}`, value: o[k], onchange: e => set(k, e.target.value) }, list.map(([v, t]) => h('option', { value: v }, t))));
  const box = (k, label) => h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: `exp-${k}`, checked: o[k], onchange: e => set(k, e.target.checked) }), label);
  function drawForm() {
    const T = !custom && isTemp(o.kind), two = custom ? custom.panels(o.kind) > 1 : o.kind === 'bode' || o.kind === 'fitres';
    fill(form, h('p', { class: 'help' }, custom ? custom.help : T ? 'All series with a result and at least one plotted sample.' : `Plotted samples: ${project.spectra.filter(x => x.visible).map(x => x.name).join(', ') || 'none'}.`), pick('kind', 'Figure', Object.entries(FIGURES)),
      wrap('Size (mm)', h('select', { id: 'exp-preset', onchange: e => { const s = SIZES[e.target.value]; if (s) { [o.widthMm, o.heightMm] = s; drawForm(); draw(); } } }, h('option', { value: '' }, 'choose…'), Object.keys(SIZES).map(k => h('option', { value: k }, k)))),
      num('widthMm', 'Width', 'mm'), num('heightMm', 'Height', 'mm'), num('dpi', 'PNG resolution', 'dpi'), pick('font', 'Font', FONT_NAMES.map(f => [f, f])), num('fontPt', 'Font size', 'pt'), num('linePt', 'Line width', 'pt'), num('markerPt', 'Marker radius', 'pt'),
      h('div', { class: 'line' }, !T && !custom && [box('lines', 'join points'), box('markers', 'markers')], !custom && box('fits', 'fitted curves'), box('legend', 'legend'), box('grid', 'grid'), o.kind === 'nyquist' && box('equal', 'equal axes'), T && [box('perM', 'S/m'), ['sigma', 'tempres'].includes(o.kind) && box('kelvin', 'kelvin')]),
      ['nyquist', 'bode', 'mod'].includes(o.kind) && pick('ohm', 'Unit', Object.keys(OHMS).map(k => [k, k])),
      txt('xLabel', 'x label', 'automatic'), txt('yLabel', two ? 'y label, upper' : 'y label', 'automatic'), two && txt('y2Label', 'y label, lower', 'automatic'),
      txt('xMin', 'x from', 'automatic'), txt('xMax', 'x to', 'automatic'), txt('yMin', two ? 'y from, upper' : 'y from', 'automatic'), txt('yMax', two ? 'y to, upper' : 'y to', 'automatic'));
  }
  function draw() {
    fig = custom ? custom.build(o) : buildFigure(project, o);
    const bad = !!fig.errors, { w, h: hh } = pixels(o);
    svgBtn.disabled = pngBtn.disabled = bad;
    if (!bad) fill(view, svgNode(fig.svg));
    fill(notes, bad ? fig.errors.map(t => h('p', { class: 'msg error' }, t)) : fig.notes.map(t => h('p', { class: 'msg warn' }, t)));
    fill(dlg.querySelector('#exp-size'), bad ? '' : `${o.widthMm} × ${o.heightMm} mm, PNG ${w} × ${hh} pixels. Notes are also stored inside the file.`);
  }
  async function save(type) {
    const name = `${project.name.replace(/[^\p{L}\p{N} ._-]+/gu, '_')}_${custom ? FIGURES[o.kind].replace(/[^\p{L}\p{N}]+/gu, '_') : o.kind}.${type}`;
    try {
      if (type === 'svg') download(name, `<?xml version="1.0" encoding="UTF-8"?>\n${fig.svg}\n`, 'image/svg+xml'); else download(name, await toPng(fig.svg, o, fig.metadata), 'image/png');
      setStatus(`${name} saved to your download folder.${fig.notes.length ? ` Note: ${fig.notes.join(' ')}` : ''}`, fig.notes.length ? 'warn' : 'info');
    } catch (e) { fill(notes, h('p', { class: 'msg error' }, e.message)); }
  }
  drawForm(); document.body.append(dlg); draw(); dlg.showModal();
}
