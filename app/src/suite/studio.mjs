// The workspace of all techniques next to EIS: datasets on the left, plots, table and results in the middle, the stated
// values and the settings of the open calculation on the right. Every technique is drawn from its description (registry).
import { h, fill, ask, afterPointer, keepFocus } from '../dom.mjs';
import { decodeBytes } from '../importer.mjs';
import { Plot, showsMarkers } from '../plots.mjs';
import { interact } from '../interact.mjs';
import { show } from '../scale.mjs';
import { swatch } from '../sidebar.mjs';
import { FitRunner } from '../fit_runner.mjs';
import { TECHS, tech, workflow } from './registry.mjs';
import { asShown, limitName } from './simulation.mjs';
import { KINDS, readColumns } from './columns.mjs';
import { datasetDialog, metaFields, workingUnit } from './dataset_dialog.mjs';
import { addDatasets, removeDataset, remap, datasetsFor, dataOf, fileOf, textOf } from './datasets.mjs';
import { META, metaFor, formOf, formKey, shownFields, selection, prepareRun, sameInputs, isStale, storeResult, checkField } from './workflow.mjs';
import { panelsOf, resultCsv, resultRecord, resultRowsOf, figureSource } from './output.mjs';
import { settingsFor, notesOf, labelOf } from '../io/sources.mjs';
import { bookOf } from '../io/export_data.mjs';
import { mapCards } from './map_view.mjs';
import { compareView } from './compare_view.mjs';
import { PARTS, grouped, partOfTab, partsOfForm, partOfTable } from './groups.mjs';
import { chooseTargets, plotToggle } from '../ui/targets.mjs';
import { columns } from '../ui/layout.mjs';
import { emptyState } from '../ui/start.mjs';
import { more, isSimple } from '../ui/prefs.mjs';
import { splitForm, saysOf, tabName } from '../ui/simple.mjs';
import { headline } from '../ui/headline.mjs';
import { sceneView } from '../ui/scene_view.mjs';
import { gelPlay } from '../ui/gel_play.mjs';
import { NATURE, natureOf } from './nature.mjs';
import { replaced } from '../ui/examples.mjs';
import { ranges, parseRanges } from '../ranges.mjs';

const PAGE = 200, TABLE_MAX = 200;
/* what a raw plot shows, per kind: [title, x role, y role, x label, y label] */
const RAW = { cv: [['CV', 'E', 'I']], gcd: [['Voltage', 't', 'V'], ['Current', 't', 'I']], film: [['Voltage', 't', 'V'], ['Current', 't', 'I'], ['Voltage against current', 'I', 'V']], iv: [['Current and voltage', 'I', 'E']], timeE: [['Voltage', 't', 'y']], timeI: [['Current', 't', 'y']], ocv: [['Open-circuit voltage', 'soc', 'V']], piezo: [['Voltage', 't', 'V'], ['Load', 't', 'M'], ['Displacement', 't', 'u']], load: [['Load', 't', 'M']], disp: [['Displacement', 't', 'u'], ['Load', 't', 'M']] };
const BIG = { V: [[1e-3, 'mV'], [1e-6, 'µV']], A: [[1e-3, 'mA'], [1e-6, 'µA'], [1e-9, 'nA']], 'A/cm²': [[1e-3, 'mA/cm²'], [1e-6, 'µA/cm²']], 'A/g': [], m: [[1e-3, 'mm'], [1e-6, 'µm'], [1e-9, 'nm']], fraction: [] };
/* a unit prefix that keeps the axis numbers readable */
function prefix(u, max) { let best = [1, u]; for (const o of BIG[u] || []) if (max < 0.5 * best[0]) best = o; return best; }

export function createStudio({ project, render, setStatus, download, details, choose, example: tryExample }) {
  const el = { side: h('nav', { id: 'side', 'aria-label': 'Datasets' }), center: h('section', { id: 'center' }), panel: h('aside', { id: 'panel', 'aria-label': 'Settings' }) }, cols = columns(el.side, el.center, el.panel);
  // plot: {technique: {dataset: shown}}, only where it differs from "used in calculations"; heads: opened groups of settings
  const v = { tab: {}, active: {}, selected: null, page: 0, shown: {}, plot: {} }, heads = new Set(), errors = new Map(), plots = new Map();
  let now = 'cv', progress = '';
  const P = () => project(), list = () => datasetsFor(P(), now), wfNow = () => workflow(v.tab[now]), active = () => list().find(d => d.id === v.active[now]) || list()[0] || null;
  const runner = new FitRunner(() => { if (el.side.isConnected) render(); }, new URL('./worker.mjs', import.meta.url));
  const edit = fn => { fn(); afterPointer(render); };
  const plotted = (d, t = now) => v.plot[t]?.[d.id] ?? !!d.techs[t], setPlot = (d, on) => edit(() => { const m = v.plot[now] ||= {}; if (on === !!d.techs[now]) delete m[d.id]; else m[d.id] = on; });

  /* ---------- plots ---------- */
  const describe = (id, rowId) => { const d = P().datasets.find(x => x.id === id); if (!d) return []; const r = dataOf(P(), d), i = r.line.indexOf(+rowId), K = KINDS[d.kind].roles; return [d.name, ...Object.keys(r.cols).map(q => `${K[q].label} = ${show(r.cols[q][i])} ${workingUnit(K[q], r, q)}`), `line ${rowId} in the file`]; };
  const pick = (id, rowId) => { v.selected = { id, rowId: +rowId }; v.page = null; if (list().some(d => d.id === id)) v.active[now] = id; render(); };
  function plotOf(key, spec, dsOf = x => x) {
    let p = plots.get(key);
    const want = JSON.stringify([spec.title, spec.xl, spec.yl, spec.x, spec.y, !!spec.zero]);
    if (!p || p.want !== want) {
      p = new Plot({ id: key, title: spec.title, x: { scale: spec.x || 'linear' }, y: { scale: spec.y || 'linear' }, xLabel: () => spec.xl, yLabel: () => spec.yl, zero: spec.zero, empty: 'Nothing plotted' }, { height: spec.height || 300 });
      p.want = want; plots.set(key, p);
      interact(p, { pick: (s, row) => pick(p.dsOf(s), row), describe: (s, row) => describe(p.dsOf(s), row) });
    }
    p.dsOf = dsOf;
    return p;
  }
  function rawPlots(sel) {
    const kinds = [...new Set(sel.map(d => d.kind))], out = [];
    for (const kind of kinds) for (const [title, a, b] of RAW[kind]) {
      const ds = sel.filter(d => d.kind === kind && dataOf(P(), d).cols[a] && dataOf(P(), d).cols[b]); if (!ds.length) continue;
      const K = KINDS[kind].roles, bases = new Map();
      for (const d of ds) { const r = dataOf(P(), d), u = `${workingUnit(K[a], r, a)}|${workingUnit(K[b], r, b)}`; bases.set(u, [...(bases.get(u) || []), d]); }     // one plot per pair of units
      for (const [u, group] of bases) {
        const [ux, uy] = u.split('|'), max = q => group.reduce((m, d) => dataOf(P(), d).cols[q].reduce((n, z) => (Math.abs(z) > n ? Math.abs(z) : n), m), 0), fx = prefix(ux, max(a)), fy = prefix(uy, max(b)), lab = (q, f) => `${K[q].label}${f[1] ? ` (${f[1]})` : ''}`;
        const series = group.map(d => { const r = dataOf(P(), d), out = new Set(d.exclude), pts = []; let gap = false; for (let i = 0; i < r.line.length; i++) { const x = r.cols[a][i], y = r.cols[b][i]; if (Number.isFinite(x) && Number.isFinite(y)) { pts.push({ x: x / fx[0], y: y / fy[0], rowId: r.line[i], breakBefore: gap }); gap = false; } else gap = true; } return { id: d.id, name: d.name, slot: d.slot, active: d === active(), points: pts, dim: out, markers: pts.length <= 150 }; });
        out.push({ key: `raw-${kind}-${a}-${b}-${u.replace(/[^a-z]/gi, '')}`, title: `${title}${bases.size > 1 ? ` (${uy || ux})` : ''}`, xl: lab(a, fx), yl: lab(b, fy), series, height: kinds.length > 1 || RAW[kind].length > 1 ? 260 : 380 });
      }
    }
    return out;
  }
  const drawRaw = sel => { const list = rawPlots(sel); return h('div', { class: 'figs raw' }, list.map(s => { const p = plotOf(s.key, s); queueMicrotask(() => p.update(s.series, { selected: v.selected })); return p.el; })); };

  /* ---------- results ---------- */
  const resultsOf = wf => P().results.filter(r => r.workflow === wf.id);
  function shownResult(wf) { const all = resultsOf(wf); return all.find(r => r.id === v.shown[wf.id]) || all.find(r => !r.kept) || all.at(-1) || null; }
  function resultView(wf) {
    const all = resultsOf(wf), stored = shownResult(wf), r = asShown(stored); if (!r) return null;
    const stale = isStale(P(), wf, r), name = `${P().name}_${r.title}`.replace(/[^\p{L}\p{N} ._-]+/gu, '_'), save = (ext, text, type) => { download(`${name}.${ext}`, text, type); setStatus(`Saved to your download folder.${stale ? ' The result is marked OUT OF DATE in the file.' : ''}`, stale ? 'warn' : 'info'); };
    const b = (id, label, fn, title) => h('button', { type: 'button', id, onclick: fn, title }, label);
    return h('div', { class: `result${stale ? ' stale' : ''}`, id: 'suite-result' },
      h('div', { class: 'line' }, h('h2', {}, r.title), h('span', { class: `chip${stale ? ' old' : ''}`, id: 'result-state' }, stale ? 'out of date' : r.kept ? 'kept' : 'current'), natureOf(wf) && h('span', { class: 'chip', id: 'result-nature', title: NATURE[natureOf(wf)][1] }, NATURE[natureOf(wf)][0]), r.simulated && h('span', { class: 'chip sim' }, workflow(r.workflow)?.compares ? 'measured and simulated' : 'simulated, not measured'), h('span', { class: 'chip' }, 'exploratory'), r.limit && h('span', { class: 'chip old', id: 'result-limit' }, limitName(r)),
        all.length > 1 && h('label', {}, 'Show ', h('select', { id: 'result-pick', value: r.id, onchange: e => { v.shown[wf.id] = e.target.value; render(); } }, all.map(q => h('option', { value: q.id }, `${q.kept ? q.label || 'kept' : 'latest'} · ${q.computedAt.slice(0, 19).replace('T', ' ')}`)))),
        h('span', { class: 'gap' }), h('span', { class: 'meta' }, 'This result:'), !r.kept ? b('result-keep', 'Keep', () => { stored.kept = true; stored.label = `kept ${all.filter(q => q.kept).length + 0}`; render(); setStatus('Kept. The next calculation is stored next to it.'); }, 'Keep this result next to the next calculation') : b('result-drop', 'Delete', () => { P().results = P().results.filter(q => q !== stored); delete v.shown[wf.id]; render(); }),
        b('result-csv', 'CSV', () => save('csv', resultCsv(r, stale), 'text/csv'), 'Commas between cells, decimal points'), b('result-csv-semi', 'CSV (1,5 ;)', () => save('csv', resultCsv(r, stale, ';'), 'text/csv'), 'Semicolons and decimal commas'), b('result-xlsx', 'Excel', async () => { const f = await bookOf([{ name: r.title, rows: resultRowsOf(r, stale, x => x) }], name); save('xlsx', f.data, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }, 'One Excel sheet; numbers are not rounded'), b('result-json', 'Record', () => save('result.json', resultRecord(r, stale), 'application/json'), 'The complete record: inputs, settings, values, tables, figures')),
      h('p', { class: 'meta' }, `${r.tool} · ${r.computedAt.slice(0, 19).replace('T', ' ')} UTC${r.inputs.datasets.length ? ` · ${r.inputs.datasets.map(d => r.names[d.id] || d.id).join(', ')}` : ''}`),
      stale && h('p', { class: 'msg warn' }, 'Data or settings have changed since this was calculated. The values below are the old ones; press Calculate for new ones.'),
      headline(wf.id, r, stale),
      r.scenes && sceneView(r),
      r.scenes && isSimple() ? [r.limit && h('p', { class: 'msg warn' }, r.limit), h('p', { class: 'msg warn' }, 'A simulation, not a measurement. Read it as a direction, not as a number for your gel.'), more('scene-warnings', `${r.warnings.length} remarks on the accuracy of these numbers`, r.warnings.map(w => h('p', { class: 'msg warn' }, w)))] : r.warnings.map(w => h('p', { class: 'msg warn' }, w)),
      r.values.length > 0 && h('div', { class: 'scroll-x values' }, h('table', { id: 'result-values' }, h('thead', {}, h('tr', {}, r.values.some(q => q.of) && h('th', {}, 'Of'), ['Quantity', 'Value', '± (standard error)', 'Unit', 'Remark'].map(t => h('th', {}, t)))), h('tbody', {}, r.values.map(q => h('tr', {}, r.values.some(z => z.of) && h('td', { class: 'left' }, q.of), h('td', { class: 'left' }, q.name), h('td', { class: 'wrap' }, cell(q.value) || '–'), h('td', {}, cell(q.se)), h('td', { class: 'left' }, q.unit), h('td', { class: 'left wrap' }, q.note)))))),
      h('div', { class: 'figs' }, r.figures.flatMap((f, i) => panelsOf(f).map((p, k) => { const o = plotOf(`res-${wf.id}-${i}-${k}`, { title: `${f.title}${f.panels.length > 1 ? ` (${k + 1})` : ''}`, x: p.x.scale, y: p.y.scale, xl: p.x.label, yl: p.y.label, zero: p.zero }, id => f.panels[k].series[+id.slice(1)].ds), key = r.id;
        if (o.owner !== key) { o.view = null; o.owner = key; }
        queueMicrotask(() => o.update(p.series.map((s, j) => (f.panels[k].series[j].ds ? s : { ...s, points: s.points.map(({ rowId, ...q }) => q) })), { selected: v.selected && { id: `s${f.panels[k].series.findIndex(s => s.ds === v.selected.id)}`, rowId: v.selected.rowId } }));
        const keys = h('div', { class: 'keys' }, p.series.filter((s, i, all) => s.points.length && all.findIndex(q => q.name === s.name) === i).map(s => h('span', {}, keyOf(s), s.name))); if (o.keys) o.keys.replaceWith(keys); else o.el.append(keys); o.keys = keys; return o.el; }))),
      r.thinned && h('p', { class: 'help', id: 'result-thinned' }, 'Long curves are drawn with the lowest and highest point of each stretch. Values, tables and files hold the numbers from all points.'),
      r.maps && mapCards(r.maps),
      ...parted(r.tables.map(t => [partOfTable(t.title), h('details', { open: t.rows.length <= 40 }, h('summary', {}, `${t.title} (${t.rows.length} row${t.rows.length === 1 ? '' : 's'})`), t.note && h('p', { class: 'help' }, t.note), h('div', { class: 'table-wrap' }, h('table', { 'data-title': t.title }, h('thead', {}, h('tr', {}, t.columns.map(c => h('th', {}, c)))), h('tbody', {}, t.rows.slice(0, TABLE_MAX).map(x => h('tr', {}, x.map(c => h('td', { class: typeof c === 'string' ? 'left' : '' }, cell(c)))))))), t.rows.length > TABLE_MAX && h('p', { class: 'help' }, `The first ${TABLE_MAX} rows; all are in the CSV file.`))]),
      r.methods.length > 0 && h('details', { open: true }, h('summary', {}, 'Method and assumptions'), h('ul', {}, r.methods.map(m => h('li', {}, m))))));
  }
  /* the tables of a simulation under the headings of its form, results first; other techniques as they come */
  function parted(tables, last) {
    if (!grouped(now)) return [tables.map(x => x[1]), last];
    return [1, 2, 0].map(k => { const l = tables.filter(x => x[0] === k).map(x => x[1]); return (l.length || (k === 2 && last)) && [h('h3', { class: 'part' }, ['Input of this result', PARTS[1], 'Validation and limits'][k]), l, k === 2 && last]; });
  }
  const cell = c => (typeof c === 'number' ? show(c) : c === null || c === undefined ? '' : String(c));
  const keyOf = s => swatch(s.slot, { ...(s.color ? { color: s.color } : {}), ...(s.open ? { open: true } : {}), ...(s.dash === undefined ? {} : { dash: s.dash }), ...(s.line === false ? { line: false } : {}), ...(!showsMarkers(s, s.points.length) ? { marker: false } : {}) });

  /* ---------- table of the active dataset ---------- */
  function dataTable(d) {
    const r = dataOf(P(), d), K = KINDS[d.kind].roles, roles = Object.keys(r.cols), n = r.line.length, out = new Set(d.exclude);
    if (v.page === null) v.page = v.selected?.id === d.id ? Math.floor(Math.max(0, r.line.indexOf(v.selected.rowId)) / PAGE) : 0;
    const pages = Math.max(1, Math.ceil(n / PAGE)), pg = Math.min(v.page, pages - 1), rec = r.byLine ||= new Map(r.table.records.map(x => [x.line, x.cells])), used = Object.fromEntries(roles.map(q => [d.mapping.cols[q].col, K[q].label]));
    const go = q => () => { v.page = Math.max(0, Math.min(pages - 1, q)); render(); };
    return h('div', { class: 'sheet' }, h('div', { class: 'line' }, h('strong', {}, d.name), h('span', { class: 'meta' }, `${r.n.ok} rows used by calculations${d.exclude.length ? ` minus ${d.exclude.length} left out` : ''}${r.n.bad ? `, ${r.n.bad} not usable` : ''}`), h('span', { class: 'gap' }),
      v.selected?.id === d.id && h('button', { type: 'button', id: 'row-toggle', onclick: () => edit(() => { const l = v.selected.rowId; d.exclude = out.has(l) ? d.exclude.filter(q => q !== l) : [...d.exclude, l].sort((a, b) => a - b); }) }, out.has(v.selected.rowId) ? `Use line ${v.selected.rowId} again` : `Leave out line ${v.selected.rowId}`),
      pages > 1 && [h('button', { type: 'button', class: 'mini', onclick: go(pg - 1), disabled: pg === 0 }, '◀'), `page ${pg + 1} of ${pages}`, h('button', { type: 'button', class: 'mini', onclick: go(pg + 1), disabled: pg === pages - 1 }, '▶')]),
    h('div', { class: 'table-wrap' }, h('table', { id: 'data-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Line'), roles.map(q => h('th', { class: 'out' }, `${K[q].label}${workingUnit(K[q], r, q) ? ` (${workingUnit(K[q], r, q)})` : ''}`)), h('th', {}, 'Row'), r.table.header.map((c, i) => h('th', { class: used[i] ? 'used' : '' }, c, used[i] && h('small', {}, used[i]))))),
      h('tbody', {}, Array.from({ length: Math.min(PAGE, n - pg * PAGE) }, (_, k) => pg * PAGE + k).map(i => { const l = r.line[i]; return h('tr', { 'data-line': l, class: [v.selected?.id === d.id && v.selected.rowId === l && 'selected', r.reason[i] && 'quarantined', out.has(l) && 'dim'].filter(Boolean).join(' '), onclick: () => { v.selected = { id: d.id, rowId: l }; render(); } }, h('td', {}, l), roles.map(q => h('td', { class: 'out' }, show(r.cols[q][i]))), h('td', {}, r.reason[i] ? 'not usable' : out.has(l) ? 'left out' : 'ok'), r.table.header.map((_, c) => h('td', { class: 'raw' }, rec.get(l)?.[c] ?? ''))); })))));
  }

  /* ---------- left and right ---------- */
  /* taken out of the calculations, a dataset stays in the plots as it was; ticked again, it is where a new one is */
  function use(d, on) { const shown = plotted(d), m = v.plot[now] ||= {}; d.techs[now] = on; if (shown === on) delete m[d.id]; else m[d.id] = shown; }
  function sidebar() {
    const T = tech(now), ds = list(), others = P().datasets.filter(d => T.kinds.includes(d.kind) && !Object.hasOwn(d.techs, now)), kinds = wfNow()?.kinds;
    fill(el.side, h('div', { class: 'side-head' }, h('h2', {}, `Datasets (${ds.length})`), ds.length > 1 && h('span', { title: 'Which datasets the calculations use' }, 'Use ', h('button', { type: 'button', class: 'mini', id: 'tick-all', onclick: () => edit(() => ds.forEach(d => use(d, true))) }, 'All'), h('button', { type: 'button', class: 'mini', id: 'tick-none', onclick: () => edit(() => ds.forEach(d => use(d, false))) }, 'None'))),
      !T.kinds.length && h('p', { class: 'help' }, 'This technique needs no data.'), ds.length > 0 && h('p', { class: 'help' }, 'Tick: used in calculations. ◉: shown in the plots.'), T.kinds.length > 0 && !ds.length && h('p', { class: 'help' }, `Import: ${T.kinds.map(k => KINDS[k].name.toLowerCase()).join('; ')}.`),
      h('ul', { id: 'datasets' }, ds.map(d => h('li', { 'data-id': d.id, class: d === active() ? 'active' : '' }, h('input', { type: 'checkbox', id: `use-${d.id}`, checked: d.techs[now], 'aria-label': `Use ${d.name}`, title: 'Used in calculations', onchange: e => edit(() => use(d, e.target.checked)) }), plotToggle(d.id, d.name, plotted(d), on => setPlot(d, on)),
        h('button', { type: 'button', class: 'pick', id: `open-${d.id}`, onclick: () => { v.active[now] = d.id; v.page = null; render(); } }, swatch(d.slot), h('span', { class: 'name' }, d.name), h('small', { class: kinds && !kinds.includes(d.kind) ? 'off' : '' }, `${KINDS[d.kind].name.replace(/ \(.*/, '')}${d.meta.rate ? ` · ${d.meta.rate} mV/s` : ''}${d.meta.soc ? ` · SOC ${d.meta.soc} %` : ''}${kinds && !kinds.includes(d.kind) ? ' (not used here)' : ''}`), d === active() && h('small', { class: 'open-now' }, 'open'))))),
      others.length > 0 && h('label', { class: 'field wide' }, h('span', {}, 'Also use'), h('select', { id: 'adopt', value: '', onchange: e => edit(() => { const d = P().datasets.find(x => x.id === e.target.value); if (d) { d.techs[now] = true; v.active[now] = d.id; } }) }, h('option', { value: '' }, 'from another technique…'), others.map(d => h('option', { value: d.id }, d.name)))));
  }
  function dataPanel(d) {
    if (!d) return [h('p', { class: 'help' }, 'Import a file to begin.')];
    const file = fileOf(P(), d), r = dataOf(P(), d), keys = metaFor(now, d.kind);
    return [h('label', { class: 'field wide' }, h('span', {}, 'Name'), h('input', { id: 'ds-name', value: d.name, onchange: e => edit(() => { d.name = e.target.value.trim() || d.name; }) })),
      h('p', { class: 'meta' }, `${KINDS[d.kind].name} · ${file.name}${file.source === 'demo' ? ' (synthetic demo data)' : ''}`), h('p', { class: 'actions' }, h('button', { type: 'button', id: 'edit-mapping', onclick: () => editMapping(d) }, 'Edit mapping…'), h('button', { type: 'button', id: 'source-details', onclick: () => details(d) }, 'Import details…'), h('button', { type: 'button', id: 'remove', onclick: () => remove(d) }, 'Remove…')),
      r.warnings.map(w => h('p', { class: 'msg warn' }, w)), keys.length > 0 && [h('h3', {}, 'About this measurement'), metaFields(keys, d.meta, (k, x) => edit(() => { d.meta[k] = x; }), 'meta'), list().filter(q => q.kind === d.kind).length > 1 && h('button', { type: 'button', id: 'meta-copy', onclick: () => copyMeta(d, keys) }, 'Copy to…')],
      h('h3', {}, 'Rows left out'), h('label', { class: 'field wide' }, h('span', {}, 'Lines'), h('input', { id: 'exclude', value: ranges(d.exclude), placeholder: 'none, e.g. 12 40-55', onchange: e => edit(() => { const x = parseRanges(e.target.value, r.line); if (x.bad) setStatus(x.bad, 'error'); else d.exclude = x.v; }) })), h('p', { class: 'help' }, 'Line numbers of the file. The rows stay in the project; calculations and their results say how many were left out.')];
  }
  /* what was stated about one dataset, for others that the user picks by name */
  let lastTargets = [];
  async function copyMeta(d, all) {
    const p = P(), T = now, keys = all.filter(k => !['rate', 'soc', 'current'].includes(k)), stated = q => keys.filter(k => String(q.meta[k] ?? '') !== ''), told = q => stated(q).map(k => { const f = META[k], o = f.options?.find(([a]) => a === q.meta[k]); return `${f.label} ${o ? o[1] : q.meta[k]}${f.unit ? ` ${f.unit}` : ''}`; }).join(', ');
    const ids = await chooseTargets({ title: `Copy what is stated about ${d.name}`, about: `${told(d) || 'Nothing is stated: the fields of the others are emptied'}. Not copied: scan rate, current, state of charge.`, chosen: lastTargets, items: () => list().filter(q => q !== d && q.kind === d.kind).map(q => ({ id: q.id, name: q.name, plotted: plotted(q), note: keys.every(k => String(q.meta[k] ?? '') === String(d.meta[k] ?? '')) ? 'has the same' : stated(q).length ? `replaces ${told(q)}` : '' })), verb: n => `Copy to ${n} dataset${n === 1 ? '' : 's'}` });
    if (!ids || p !== P() || T !== now) return; lastTargets = ids;
    edit(() => { for (const q of p.datasets.filter(x => ids.includes(x.id))) for (const k of keys) q.meta[k] = d.meta[k] ?? ''; }); setStatus(`Copied to ${ids.length} dataset${ids.length === 1 ? '' : 's'} (not scan rate, current or SOC).`);
  }
  /* example values take the place of typed ones only after a question */
  async function example(wf, f, name, values) {
    const p = P(), key = formKey(wf), now0 = formOf(p, wf), lost = p.forms[key] ? replaced(now0, values, [...f.options.map(o => o[2]), Object.fromEntries(Object.keys(values).map(k => [k, wf.fields.find(q => q.k === k)?.def ?? '']))]) : [];
    if (lost.length) {
      const label = k => wf.fields.find(q => q.k === k)?.label || k, say = x => (x === true ? 'yes' : x === false || x === undefined ? 'no' : String(x) || 'empty');
      if (!await ask(`Replace your settings by the example "${name}"?`, [`${lost.length} setting${lost.length === 1 ? '' : 's'} would change:`, `${lost.slice(0, 12).map(([k, a, b]) => `${label(k)}: ${say(a)} → ${say(b)}`).join('; ')}${lost.length > 12 ? `; and ${lost.length - 12} more` : ''}.`], [{ label: 'Keep my settings', value: false, primary: true }, { label: 'Use the example', value: true }]) || p !== P()) return setStatus('Settings unchanged.');
    }
    edit(() => { p.forms[key] = { ...p.forms[key], ...values }; errors.delete(wf.id); });
  }
  function field(wf, f, form) {
    const id = `f-${f.k}`, set = x => edit(() => { (P().forms[formKey(wf)] ||= {})[f.k] = x; errors.delete(wf.id); });
    if (f.type === 'head') return h('h3', {}, f.label);
    if (f.type === 'presets') return h('p', { class: 'actions' }, f.title && h('span', { class: 'meta' }, f.title), f.options.map(([k, t, values, note]) => h('button', { type: 'button', class: 'mini', title: note, id: `preset-${k}`, onclick: () => example(wf, f, t, values) }, t)));
    if (f.type === 'note') return h('p', { class: 'help' }, f.label);
    if (f.type === 'bool') return [h('label', { class: 'tick' }, h('input', { type: 'checkbox', id, checked: !!form[f.k], onchange: e => set(e.target.checked) }), f.label), f.help && h('p', { class: 'help' }, f.help)];
    if (f.type === 'grid') { const rows = form[f.k] || []; return [h('h3', {}, f.label), f.help && h('p', { class: 'help' }, f.help), rows.length > 0 && h('table', { class: 'grid-field' }, h('thead', {}, h('tr', {}, f.cols.map(c => h('th', {}, c.label + (c.unit ? ` (${c.unit})` : ''))), h('th', {}))), h('tbody', {}, rows.map((r, i) => { const put = (k, x) => set(rows.map((q, j) => (j === i ? { ...q, [k]: x } : q))); return h('tr', {}, f.cols.map(c => h('td', {}, c.type === 'select' ? h('select', { id: `${id}-${i}-${c.k}`, value: r[c.k] ?? c.def ?? '', onchange: e => put(c.k, e.target.value) }, h('option', { value: '' }, '…'), c.options.map(([a, t]) => h('option', { value: a }, t))) : c.type === 'bool' ? h('input', { type: 'checkbox', id: `${id}-${i}-${c.k}`, checked: !!r[c.k], onchange: e => put(c.k, e.target.checked) }) : h('input', { id: `${id}-${i}-${c.k}`, class: 'num', value: r[c.k] ?? '', onchange: e => put(c.k, e.target.value.trim()) }))), h('td', {}, h('button', { type: 'button', class: 'mini', title: 'Remove this row', 'aria-label': `Remove row ${i + 1}`, onclick: () => set(rows.filter((_, j) => j !== i)) }, '×'))); }))),
      h('p', { class: 'actions' }, h('button', { type: 'button', class: 'mini', id: `${id}-add`, onclick: () => set([...rows, Object.fromEntries(f.cols.filter(c => c.def !== undefined).map(c => [c.k, c.def]))]) }, 'Add row'), f.fill && h('button', { type: 'button', class: 'mini', id: `${id}-fill`, onclick: () => { const r = shownResult(workflow(f.fill.from)), got = r && f.fill.rows(r); if (got?.length) set(got); else setStatus(f.fill.none, 'error'); } }, f.fill.label))]; }
    const bad = String(form[f.k] ?? '') !== '' && checkField(f, form[f.k]).bad;
    const options = f.type === 'dataset' ? P().datasets.filter(d => f.kinds.includes(d.kind)).map(d => [d.id, d.name]) : f.options;
    const value = options ? (options.some(([a]) => a === form[f.k]) ? form[f.k] : '') : form[f.k];
    return h('div', {}, h('label', { class: `field${options || f.type === 'nums' || f.type === 'text' ? ' long' : ''}${f.wide ? ' whole' : ''}${bad ? ' bad' : ''}` }, h('span', {}, f.label, f.req && value === '' && h('b', { class: 'need', title: 'needed' }, ' *')), options ? h('select', { id, value, onchange: e => set(e.target.value) }, h('option', { value: '' }, f.req ? 'choose…' : 'none'), options.map(([a, t]) => h('option', { value: a }, t))) : h('input', { id, value, placeholder: f.ph || '', inputmode: f.type === 'num' ? 'decimal' : null, onchange: e => set(e.target.value.trim()) }), h('span', { class: 'unit' }, f.unit || '')), bad && h('small', { class: 'hint' }, bad), f.help && h('p', { class: 'help' }, f.help));
  }
  function formPanel(wf) {
    const form = formOf(P(), wf), sel = selection(P(), wf), keys = wf.meta || [], r = resultsOf(wf).find(q => !q.kept);
    return [h('h2', {}, wf.title), h('p', { class: 'help' }, wf.about), natureOf(wf) && h('p', { class: 'help', id: 'nature' }, h('strong', {}, `${NATURE[natureOf(wf)][0][0].toUpperCase()}${NATURE[natureOf(wf)][0].slice(1)}. `), NATURE[natureOf(wf)][1]),
      wf.kinds && h('p', { class: 'meta', id: 'uses' }, sel.length ? `Uses: ${sel.map(d => d.name).join(', ')}` : `Tick a dataset on the left: ${wf.kinds.map(k => KINDS[k].name.toLowerCase()).join(' or ')}.`),
      keys.length > 0 && sel.length > 0 && h('details', { open: sel.some(d => (wf.metaReq || []).some(k => !d.meta[k])) || (sel.length <= 6 && !(isSimple() && !wf.metaHint && sel.every(d => keys.some(k => d.meta[k])))) }, h('summary', {}, 'Stated for each dataset'), h('div', { class: 'scroll-x' }, h('table', { class: 'grid-field' }, h('thead', {}, h('tr', {}, h('th', {}, ''), keys.map(k => h('th', {}, META[k].label, META[k].unit && h('small', {}, META[k].unit))))), h('tbody', {}, sel.map(d => h('tr', {}, h('td', { class: 'left' }, d.name), keys.map(k => { const id = `m-${d.id}-${k}`, set = x => edit(() => { d.meta[k] = x; errors.delete(wf.id); }), need = (wf.metaReq || []).includes(k) && !d.meta[k]; return h('td', {}, META[k].type === 'select' ? h('select', { id, class: need ? 'bad' : '', value: d.meta[k] ?? '', onchange: e => set(e.target.value) }, h('option', { value: '' }, '…'), META[k].options.map(([a, t]) => h('option', { value: a }, t))) : h('input', { id, class: `num${need || checkField(META[k], d.meta[k]).bad ? ' bad' : ''}`, value: d.meta[k] ?? '', onchange: e => set(e.target.value.trim()) })); }))))))),
      wf.max === 1 && sel.length > 1 && h('div', { class: 'one-only', id: 'one-only' }, 'This calculation takes one dataset. Use only:', h('div', { class: 'actions' }, sel.slice(0, 8).map(d => h('button', { type: 'button', class: 'mini', id: `only-${d.id}`, onclick: () => edit(() => { sel.forEach(q => { if (q !== d) use(q, false); }); errors.delete(wf.id); }) }, d.name)))),
      grouped(now) && wf.id !== 'sim-virtual' ? partsPanel(wf, form) : splitPanel(wf, form),
      (errors.get(wf.id) || []).map(t => h('p', { class: 'msg error' }, t)),
      h('div', { class: 'run' }, wf.kinds && h('p', { class: 'meta', id: 'scope' }, sel.length ? `Uses ${sel.length} dataset${sel.length === 1 ? '' : 's'}: ${sel.map(d => d.name).join(', ')}` : 'No dataset is ticked for this calculation.'), h('p', { class: 'actions' }, h('button', { type: 'button', class: 'primary', id: 'run', disabled: runner.busy > 0, onclick: () => start(wf) }, wf.verb || 'Calculate'), runner.busy > 0 && h('button', { type: 'button', id: 'stop', onclick: () => { runner.cancel(); progress = ''; render(); setStatus('Stopped; nothing changed.'); } }, 'Stop'), runner.busy > 0 && h('span', { id: 'progress' }, progress || 'calculating…'))),
      r && isStale(P(), wf, r) && h('p', { class: 'help' }, 'The result shown is out of date.')];
  }

  /* what the user has to give, then the settings that have usual values */
  function splitPanel(wf, form) {
    const q = splitForm(wf, shownFields(wf, form, P())), says = saysOf(q.more, form), draw = l => l.map(f => field(wf, f, form));
    return [q.main.length ? draw(q.main) : q.more.length > 0 && h('p', { class: 'help' }, wf.metaHint || 'Nothing has to be set: you can calculate at once.'), more(`more-${wf.id}`, says.text, draw(q.more), { open: says.bad })];
  }
  /* the form of a simulation: Input in groups that say what they hold, Run / compare, Validation */
  function partsPanel(wf, form) {
    const q = partsOfForm(wf, shownFields(wf, form, P())), one = f => field(wf, f, form), text = f => { const x = form[f.k], o = (f.options || []).find(z => z[0] === x); return f.type === 'dataset' ? P().datasets.find(d => d.id === x)?.name || 'nothing chosen' : o ? o[1] : f.type === 'bool' ? (x ? f.label : '') : String(x ?? '') === '' ? '' : `${x}${f.unit ? ` ${f.unit}` : ''}`; };
    const box = g => {
      const fs = g.fields.filter(f => f.k), open = fs.some(f => checkField(f, f.type === 'dataset' && !P().datasets.some(d => d.id === form[f.k]) ? '' : form[f.k]).bad), first = fs.filter(f => f.type === 'num' && f.def !== undefined && f.def !== ''), ex = first.filter(f => String(form[f.k]) === String(f.def)).length;
      return h('details', { class: 'group', open: open || heads.has(g.label), 'data-group': g.label, ontoggle: e => { if (e.target.open) heads.add(g.label); else heads.delete(g.label); } }, h('summary', {}, g.label, h('small', {}, fs.map(text).filter(Boolean).join(', ')), ex > 0 && h('small', { class: 'example' }, `${ex} of ${first.length} numbers are those of the example gel`)), g.fields.map(one));
    };
    const all = q.input.every(g => heads.has(g.label));
    return [h('h3', { class: 'part' }, PARTS[0], q.input.length > 1 && h('button', { type: 'button', class: 'mini', id: 'groups-all', onclick: () => { q.input.forEach(g => (all ? heads.delete(g.label) : heads.add(g.label))); render(); } }, all ? 'Close all' : 'Open all')), q.intro.map(one), q.input.map(box),
      h('h3', { class: 'part' }, PARTS[1]), q.run.length ? q.run.map(one) : h('p', { class: 'help' }, 'No further settings.'),
      h('h3', { class: 'part' }, PARTS[2]), q.validation.map(one), wf.id !== 'sim-conv' && h('p', { class: 'help' }, 'Whether the numbers depend on the mesh and the time steps: “Mesh and time steps”. No calculation here shows that the model describes your gel.')];
  }

  /* ---------- actions ---------- */
  async function start(wf) {
    const p = P(), q = prepareRun(p, wf);
    if (q.errors) { errors.set(wf.id, q.errors); render(); return setStatus('Not calculated: see the messages on the right.', 'error'); }
    errors.delete(wf.id); progress = ''; setStatus(`${wf.title}: calculating…`);
    runner.add([{ job: q.job, progress: t => { progress = typeof t === 'number' ? `${Math.round(100 * t)} %` : String(t); const s = document.getElementById('progress'); if (s) s.textContent = progress; }, done: async a => {
      if (P() !== p) return;
      if (a.error) { errors.set(wf.id, [a.error]); render(); return setStatus(`${wf.title}: not calculated. ${a.error}`, 'error'); }
      if (!sameInputs(p, wf, q.inputs)) return setStatus(`${wf.title}: thrown away because data or settings changed meanwhile.`, 'warn');
      await storeResult(p, wf, q, a.result); delete v.shown[wf.id]; render();
      setStatus(`${wf.title}: calculated.${a.result.warnings.length ? ' Read the warnings.' : ''}`, a.result.warnings.length ? 'warn' : 'info');
    } }]);
  }
  async function editMapping(d) {
    const ans = await datasetDialog({ name: fileOf(P(), d).name, techName: tech(now).name, text: textOf(fileOf(P(), d), d.mapping.sheet), notes: notesOf(fileOf(P(), d).bytes, d.mapping.sheet), kinds: tech(now).kinds.includes(d.kind) ? tech(now).kinds : [d.kind], tech: now, mapping: d.mapping });
    if (!ans || JSON.stringify(ans.mapping) === JSON.stringify(d.mapping)) return setStatus('Mapping unchanged.');
    remap(P(), d, ans.mapping); render(); setStatus('Mapping changed; the original file was read again.');
  }
  async function remove(d) {
    if (!await ask('Remove dataset?', `Remove "${d.name}" from this project? The file on your disk is not touched. Results made from it stay and are marked out of date.`, [{ label: 'Cancel', value: false }, { label: 'Remove', value: true, primary: true }])) return;
    removeDataset(P(), d.id); render();
  }
  async function importFiles(items, bad = [], technique = now) {
    now = technique; const T = tech(now), added = [], report = []; let shared = null, cancelled = 0;
    if (!T.kinds.length) return void setStatus(`${T.name} needs no files. Choose the technique of your data above.`, 'error');
    for (const [i, it] of items.entries()) {
      try {
        const text = decodeBytes(it.name, it.bytes, it.sheet), notes = notesOf(it.bytes, it.sheet); let ans = null, start = null;
        const like = shared && settingsFor(shared.mapping, it);
        if (like) { const r = readColumns(text, like); if (r.table && JSON.stringify([r.table.header, r.table.units]) === shared.columns) { if (r.ready) ans = { ...shared, mapping: like }; else if (!r.problems.length) start = { mapping: like, meta: shared.meta, reuse: true }; } }
        ans ||= await datasetDialog({ name: labelOf(it), file: it.name, techName: T.name, text, sheet: it.sheet, notes, kinds: T.kinds, tech: now, batch: items.length - i - 1, ...start });
        if (ans?.stop) { for (const q of items.slice(i)) report.push({ label: labelOf(q), state: 'cancelled', text: '' }); cancelled += items.length - i; break; }
        if (!ans) { cancelled++; report.push({ label: labelOf(it), state: 'cancelled', text: '' }); continue; }
        if (ans.same) { const r = readColumns(text, ans.mapping); shared = { mapping: ans.mapping, meta: Object.fromEntries(Object.entries(ans.meta).filter(([k]) => !['rate', 'soc', 'current'].includes(k))), columns: JSON.stringify([r.table.header, r.table.units]) }; }
        const got = await addDatasets(P(), { ...it, mapping: ans.mapping, tech: now, meta: ans.meta }), n = got.map(d => dataOf(P(), d).n); added.push(...got);
        report.push({ label: labelOf(it), state: `imported: ${got.length} dataset${got.length > 1 ? 's' : ''}`, text: [`${n.reduce((k, x) => k + x.ok, 0)} rows used, ${n.reduce((k, x) => k + x.bad, 0)} not usable.`, ...new Set([...notes, ...got.flatMap(d => dataOf(P(), d).warnings)])].join(' ') });
      } catch (e) { bad.push(e.message); report.push({ label: labelOf(it), state: 'refused', text: e.message }); }
    }
    if (added.length) { v.active[now] = added[0].id; v.selected = null; v.page = 0; if (!wfNow() || !resultsOf(wfNow()).length) v.tab[now] = 'data'; plots.forEach(p => { p.view = null; }); }
    render();
    setStatus([added.length && `Imported ${added.length} dataset${added.length > 1 ? 's' : ''}.`, cancelled && `${cancelled} cancelled, nothing changed.`, ...bad].filter(Boolean).join(' '), bad.length ? 'error' : 'info');
    return report;
  }
  async function demo(technique = now) {
    now = technique; const T = tech(now), { suggestMapping } = await import('./columns.mjs'), mixed = list().some(d => fileOf(P(), d).source !== 'demo');
    // beside own data of this technique the demo is only plotted: no calculation uses it, no example setting is filled in
    for (const f of T.demo()) for (const d of await addDatasets(P(), { name: f.name, bytes: new TextEncoder().encode(f.text), source: 'demo', mapping: suggestMapping(f.text, f.kind), tech: now, meta: f.meta || {} })) if (mixed) { d.techs[now] = false; (v.plot[now] ||= {})[d.id] = true; }
    if (!mixed) for (const [id, form] of Object.entries(T.demoForms || {})) P().forms[workflow(id) ? formKey(workflow(id)) : id] ||= structuredClone(form);
    if (!mixed) v.active[now] = list()[0]?.id; v.tab[now] ||= 'data'; render(); setStatus(`Demo loaded: calculated (synthetic) data, not measurements.${mixed ? ' It is plotted beside your data but not ticked for calculations.' : ''}`);
  }

  function renderAll(ws, t) {
    now = t; const T = tech(t), p = P(); v.tab[t] ||= t === 'sim' && !datasetsFor(p, t).length ? 'play' : T.kinds.length ? 'data' : T.workflows[0].id;       // a simulation needs no data
    if (v.selected && !p.datasets.some(d => d.id === v.selected.id)) v.selected = null;
    if (!el.side.isConnected) fill(ws, ...cols);
    const top = [el.center.scrollTop, el.panel.scrollTop], wf = wfNow(), tab = (id, label, n) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, title: T.workflows.find(w => w.id === id)?.title, 'aria-selected': String(v.tab[t] === id), onclick: () => { v.tab[t] = id; el.center.scrollTop = 0; keepFocus(render); } }, label, n > 0 && h('small', {}, ' ✓'));
    keepFocus(() => {
      sidebar();
      const toy = T.play && v.tab[t] === 'play' && gelPlay(() => { v.tab[t] = T.workflows[0].id; render(); }), sel = datasetsFor(p, t).filter(d => plotted(d, t)), all = [...(T.play ? [['play', 'Play', 0]] : []), ...(T.kinds.length ? [['data', 'Data', 0]] : []), ...T.workflows.map(w => [w.id, tabName(w), resultsOf(w).length]), ['compare', `Results (${T.workflows.reduce((n, w) => n + resultsOf(w).length, 0)})`, 0]];
      const bar = grouped(t) ? PARTS.map((name, k) => h('span', { class: 'tab-group' }, h('small', {}, name), all.filter(([id]) => id !== 'compare' && partOfTab(t, id) === k).map(q => tab(...q)), k === 1 && tab(...all.at(-1)))) : all.map(q => tab(...q));
      const option = ([id, label, n]) => h('option', { value: id }, `${label}${n ? ' ✓' : ''}`);
      fill(el.center, h('div', { id: 'tabs', role: 'tablist', 'aria-label': `Calculations of ${T.name}` }, bar),
        h('label', { id: 'tab-pick-box' }, 'Show ', h('select', { id: 'tab-pick', value: v.tab[t], onchange: e => { v.tab[t] = e.target.value; el.center.scrollTop = 0; keepFocus(render); } }, grouped(t) ? PARTS.map((name, k) => h('optgroup', { label: name }, all.filter(([id]) => partOfTab(t, id) === k).map(option))) : all.map(option))),
        toy ? toy.main : v.tab[t] === 'compare' ? compareView(resultGroups(t), (id, r) => { if (!id) return; v.tab[t] = id; if (r) v.shown[id] = r; render(); }) : wf && (resultView(wf) || !wf.kinds || list().length > 0) ? resultView(wf) || before(selection(p, wf)) : T.kinds.length && !list().length ? emptyState(t, T.kinds.map(k => KINDS[k].name.toLowerCase()), { choose, demo: tryExample }) : [drawRaw(sel), active() && dataTable(active())]);
      fill(el.panel, toy ? toy.side : wf ? formPanel(wf) : dataPanel(active()));
    });
    [el.center.scrollTop, el.panel.scrollTop] = top;
  }
  /* a calculation without a result: its data, as far as they are shown in the plots; the others are named */
  function before(chosen) { const off = chosen.filter(d => !plotted(d)); return [drawRaw(chosen.filter(d => plotted(d))), off.length > 0 && h('p', { class: 'help', id: 'not-drawn' }, `Used by the calculation but not drawn (◉ is off): ${off.map(d => d.name).join(', ')}.`), h('p', { class: 'help', id: 'no-result' }, 'No result yet. Check the settings on the right and press the button.')]; }
  const resultGroups = t => tech(t).workflows.map(wf => ({ wf, title: wf.title, errors: errors.get(wf.id), results: resultsOf(wf).map(q => { const r = asShown(q); return { r, stale: isStale(P(), wf, r) }; }) }));
  /* the numbers under the page: results by state, and what is plotted and used */
  function summary(t) {
    const c = { current: 0, kept: 0, 'out of date': 0, refused: 0 }, ds = datasetsFor(P(), t);
    for (const g of resultGroups(t)) { if (g.errors) c.refused++; for (const { r, stale } of g.results) c[stale ? 'out of date' : r.kept ? 'kept' : 'current']++; }
    return { counts: c, note: c.current + c.kept + c['out of date'] ? 'all exploratory' : '', scope: ds.length ? `${ds.filter(d => plotted(d, t)).length} of ${ds.length} plotted, ${ds.filter(d => d.techs[t]).length} ticked for calculations` : 'no data', open: ds.length ? (ds.find(d => d.id === v.active[t]) || ds[0]).name : '' };
  }
  /* analyze: the calculation that is open, or the list of them; none is chosen for the user */
  function open(what) {
    if (what === 'compare') { v.tab[now] = 'compare'; return render(); }
    if (wfNow()) return el.panel.querySelector('input, select')?.focus();
    const pick = document.getElementById('tab-pick'), first = el.center.querySelector(`#tab-${tech(now).workflows[0].id}`);
    (first?.offsetParent ? first : pick)?.focus(); setStatus('Choose a calculation in the list above the plots.');
  }
  const viewState = () => { const plot = Object.fromEntries(Object.entries(v.plot).map(([t, m]) => [t, Object.fromEntries(Object.entries(m).filter(([id]) => P().datasets.some(d => d.id === id)))]).filter(([, m]) => Object.keys(m).length)); return { tab: v.tab, active: v.active, ...(Object.keys(plot).length ? { plot } : {}) }; };
  return { render: renderAll, importFiles, demo, open, summary, techs: TECHS, demoForms: Object.assign({}, ...TECHS.map(T => Object.fromEntries(Object.entries(T.demoForms || {}).map(([id, f]) => [workflow(id) ? formKey(workflow(id)) : id, f])))), view: viewState, busy: () => runner.busy > 0,
    reset(x = {}) { runner.cancel(); errors.clear(); plots.clear(); lastTargets = []; const ok = o => (o && typeof o === 'object' ? o : {}); Object.assign(v, { tab: Object.fromEntries(Object.entries(ok(x.tab)).filter(([t, id]) => tech(t) && (id === 'data' || id === 'compare' || (id === 'play' && tech(t).play) || workflow(id)?.tech === t))), active: { ...ok(x.active) }, selected: null, page: 0, shown: {}, plot: Object.fromEntries(Object.entries(ok(x.plot)).filter(([t]) => tech(t)).map(([t, m]) => [t, Object.fromEntries(Object.entries(ok(m)).filter(([, on]) => typeof on === 'boolean'))])) }); },
    figures(t) {
      const p = P(), wf = workflow(v.tab[t]), out = [];
      for (const w of wf ? [wf, ...tech(t).workflows.filter(q => q !== wf)] : tech(t).workflows) { const r = shownResult(w); if (r) { r.figures.forEach(f => out.push({ name: r.figures.length > 1 || f.title !== r.title ? `${w.title}: ${f.title}` : f.title, figure: f, result: r, stale: isStale(p, w, r) })); (r.maps || []).forEach(m => out.push({ name: `${w.title}: ${m.title}`, map: m, result: r, stale: isStale(p, w, r) })); } }
      const raw = rawPlots(datasetsFor(p, t).filter(d => plotted(d, t))).map(q => ({ name: `Data: ${q.title}`, figure: { panels: [{ x: { label: q.xl, scale: 'linear' }, y: { label: q.yl, scale: 'linear' }, series: q.series.map(s => { const pts = s.points.filter(z => !s.dim.has(z.rowId)); return { name: s.name, slot: s.slot, kind: 'measured', x: pts.map(z => z.x), y: pts.map(z => z.y), row: pts.map(z => z.rowId) }; }) }] }, sources: q.series.map(s => { const d = p.datasets.find(z => z.id === s.id); return { dataset: d.name, file: fileOf(p, d).name, sha256: fileOf(p, d).sha256, stated: d.meta, leftOutLines: d.exclude }; }) }));
      const all = wf ? [...out, ...raw] : [...raw, ...out];
      return all.length ? figureSource(all) : null;
    } };
}
export { ranges, parseRanges };
