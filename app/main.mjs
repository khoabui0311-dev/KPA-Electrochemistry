// KPA Electrochemistry: application entry point.
import { h, fill, ask, setStatus, afterPointer, keepFocus } from './src/dom.mjs';
import { decodeBytes, review, suggest } from './src/importer.mjs';
import { importDialog, pasteDialog } from './src/import_dialog.mjs';
import { newProject, addImport, planRemap, applyRemap, removeSpectra, originalCells } from './src/project.mjs';
import { renderSidebar, swatch } from './src/sidebar.mjs';
import { Plot, points } from './src/plots.mjs';
import { interact } from './src/interact.mjs';
import { renderTable } from './src/datatable.mjs';
import { show } from './src/scale.mjs';
import { analysisPanel, resultsTable } from './src/panel.mjs';
import { calculate, isStale, typed } from './src/analysis.mjs';
import { resultsCsv } from './src/results.mjs';
import { saveProject, openProject, stateText, EXTENSION } from './src/project_file.mjs';

const $ = id => document.getElementById(id);
let project = newProject();
const view = { activeId: null, selected: null };          // selected: {id, rowId} of a measured row
let tab = 'data';                                         // below the plots: 'data' or 'results'
let busy = false;

const active = () => project.spectra.find(x => x.id === view.activeId) || null;
const importOf = x => project.imports.find(i => i.id === x.importId);
const fileOf = x => project.files.find(f => f.id === importOf(x).fileId);

/* ---------- import ---------- */
/* items: [{name, bytes, source}]; each file gets the dialog, unless it matches settings the user applied to all */
async function importFiles(items) {
  if (busy) return;
  busy = true;
  const added = [], errors = [];
  let shared = null, cancelled = 0;
  try {
    for (const [i, it] of items.entries()) {
      try {
        const text = decodeBytes(it.name, it.bytes);
        let settings = shared && shared.columns === columnsOf(text, shared.settings) && review(text, shared.settings).ready ? shared.settings : null;
        if (!settings) {
          const ans = await importDialog({ name: it.name, text, batch: items.length - i - 1 });
          if (!ans) { cancelled++; continue; }
          settings = ans.settings;
          shared = ans.same ? { settings, columns: columnsOf(text, settings) } : null;
        }
        added.push(...await addImport(project, { ...it, settings }));
      } catch (e) { errors.push(e.message); }
    }
  } finally { busy = false; }
  if (added.length) { view.activeId = added[0].id; tab = 'data'; showAllPoints(); render(); }
  const text = [added.length && `Imported ${added.length} spectr${added.length > 1 ? 'a' : 'um'}.`, cancelled && `${cancelled} file${cancelled > 1 ? 's' : ''} cancelled, nothing changed.`, ...errors].filter(Boolean).join(' ');
  setStatus(text, errors.length ? 'error' : added.some(s => s.warnings.length) ? 'warn' : 'info');
}
/* files count as "the same columns" when the header line, units line and separator agree */
function columnsOf(text, { delimiter, headerLine }) {
  const s = suggest(text);
  if (s.delimiter !== delimiter || s.headerLine !== headerLine) return null;
  const t = review(text, s).table;
  return JSON.stringify([t.header, t.units, s.decimal]);
}
async function pickFiles(files) {
  const saved = files.find(f => f.name.toLowerCase().endsWith('.json'));
  if (saved) return files.length === 1 ? openFile(saved) : setStatus('Open a project file on its own, without other files.', 'error');
  const items = [];
  for (const f of files) items.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), source: 'file' });
  await importFiles(items);
}
async function paste() {
  const p = await pasteDialog();
  if (p) await importFiles([{ name: p.name, bytes: new TextEncoder().encode(p.text), source: 'paste' }]);
}
const DEMO = ['demo_A_blocking_2cycles.mpt', 'demo_B_arc.csv'];
async function loadDemo() {
  try {
    for (const name of DEMO) {
      const bytes = new Uint8Array(await (await fetch(`demo/${name}`)).arrayBuffer());
      for (const x of await addImport(project, { name, bytes, source: 'demo', settings: suggest(decodeBytes(name, bytes)) })) Object.assign(x.analysis.geometry, { kind: 'through', thick: '50', area: '1' });
    }
    view.activeId = project.spectra.at(-3).id;
    showAllPoints();
    render();
    setStatus('Demo loaded: calculated (synthetic) spectra, not measurements.');
  } catch (e) { setStatus(`Demo: ${e.message}`, 'error'); }
}

/* ---------- files out ---------- */
function download(name, data, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function exportCsv(sep) {
  const old = project.spectra.filter(x => isStale(project, x)).length;
  download(`conductivity_${new Date().toISOString().slice(0, 10)}.csv`, resultsCsv(project, sep), 'text/csv');
  setStatus(`Results exported to your download folder.${old ? ` ${old} of them ${old > 1 ? 'are' : 'is'} marked OUT OF DATE in the file.` : ''}`, old ? 'warn' : 'info');
}

/* ---------- project file ---------- */
let savedText = stateText(project);
const dirty = () => stateText(project) !== savedText;
/* text still being typed counts too: leaving the field stores it */
const commitTyping = () => { if (document.activeElement?.matches('input, textarea') && !document.querySelector('dialog[open]')) document.activeElement.blur(); };
const nameInput = h('input', { id: 'project-name', value: project.name, 'aria-label': 'Project name', onchange: e => { project.name = e.target.value.trim() || 'Untitled'; e.target.value = project.name; showDirty(); } });
const mark = h('span', { id: 'unsaved' });
function showDirty() { mark.textContent = dirty() ? '● not saved' : ''; document.title = `${dirty() ? '● ' : ''}${project.name} – KPA Electrochemistry`; }

function save() {
  if (document.querySelector('dialog[open]')) return;
  commitTyping();
  const file = `${project.name.replace(/[^\p{L}\p{N} ._-]+/gu, '_')}${EXTENSION}`;
  download(file, saveProject(project, { activeId: view.activeId, selected: view.selected, tab, equalAxes: plots.nyquist.equal }), 'application/json');
  savedText = stateText(project);
  showDirty();
  setStatus(`Project saved to your download folder as ${file}.`);
}
/* true when it is fine to leave the present project */
async function mayLeave(what) {
  commitTyping();
  return !dirty() || !!await ask('Unsaved changes', `"${project.name}" has changes that are not saved. ${what} anyway?`, [{ label: 'Cancel', value: false, primary: true }, { label: `${what} without saving`, value: true }]);
}
function useProject(p, v = {}) {
  project = p;
  errorsOf.clear();
  Object.assign(view, { activeId: v.activeId ?? null, selected: v.selected ?? null });
  tab = v.tab === 'results' ? 'results' : 'data';
  plots.nyquist.equal = equalBox.checked = v.equalAxes !== false;
  showAllPoints();
  nameInput.value = project.name;
  savedText = stateText(project);
  render();
}
async function openFile(file) {
  if (busy || !await mayLeave('Open another project')) return;
  try {
    const { project: p, view: v, notes } = await openProject(await file.text());
    useProject(p, v);
    setStatus([`Opened ${file.name}: ${p.spectra.length} samples. Results are shown as saved, not recalculated.`, ...notes].join(' '), notes.length ? 'warn' : 'info');
  } catch (e) { setStatus(`${file.name} was not opened. ${e.message}`, 'error'); }
}
async function startNew() { if (await mayLeave('Start a new project')) { useProject(newProject()); setStatus('New project.'); } }

/* ---------- samples ---------- */
async function editMapping(x) {
  const imp = importOf(x), file = fileOf(x);
  const ans = await importDialog({ name: file.name, text: decodeBytes(file.name, file.bytes), settings: imp.settings, editing: true });
  if (!ans) return setStatus('Mapping unchanged.');
  if (JSON.stringify(ans.settings) === JSON.stringify(imp.settings)) return setStatus('Mapping unchanged.');
  const plan = planRemap(project, imp.id, ans.settings);
  if (plan.removed.length && !await ask('Remove samples?', `With this mapping these samples no longer exist: ${plan.removed.map(o => o.name).join(', ')}.`, [{ label: 'Cancel', value: false }, { label: 'Apply and remove', value: true, primary: true }])) return setStatus('Mapping unchanged.');
  applyRemap(project, plan, ans.settings);
  render();
  setStatus('Mapping changed; the original file was read again.');
}
async function removeSample(x) {
  if (!await ask('Remove sample?', `Remove "${x.name}" from this project? The file on your disk is not touched.`, [{ label: 'Cancel', value: false }, { label: 'Remove', value: true, primary: true }])) return;
  removeSpectra(project, [x.id]);
  render();
}
const samples = {
  show(id, on) { project.spectra.find(x => x.id === id).visible = on; render(); },
  showAll(on) { project.spectra.forEach(x => { x.visible = on; }); render(); },
  activate(id) { if (id !== view.activeId) { view.activeId = id; render(); document.querySelector(`#datasets [data-id="${id}"] .pick`)?.focus(); } },
  rename(id, name) { const x = project.spectra.find(o => o.id === id); if (name !== x.name) Object.assign(x, { name, renamed: true }); afterPointer(render); },
};

/* ---------- screen ---------- */
const el = { side: h('nav', { id: 'side', 'aria-label': 'Samples' }), center: h('section', { id: 'center' }), panel: h('aside', { id: 'panel' }) };
const plots = { nyquist: new Plot('nyquist', { height: 442 }), mod: new Plot('mod', { height: 200 }), phase: new Plot('phase', { height: 200 }) };
const legend = h('div', { id: 'legend' });
const equalBox = h('input', { type: 'checkbox', id: 'equal', checked: true, onchange: e => { plots.nyquist.equal = e.target.checked; plots.nyquist.draw(); } });
plots.nyquist.el.querySelector('figcaption').append(h('label', { class: 'tick' }, equalBox, 'equal axes'));
const table = h('div', { id: 'table' }), tabs = h('div', { id: 'tabs', role: 'tablist' });
el.center.append(legend, h('div', { id: 'plots' }, plots.nyquist.el, h('div', {}, plots.mod.el, plots.phase.el)), tabs, table);

function pick(id, rowId) {
  tab = 'data';
  view.selected = { id, rowId };
  view.activeId = id;
  render();
}
function describe(id, rowId) {
  const x = project.spectra.find(o => o.id === id), r = x.rows.find(o => o.rowId === rowId);
  return [x.name, r.f ? `f = ${show(r.f)} Hz` : 'no frequency', `Z′ = ${show(r.re)} Ω`, `−Z″ = ${show(-r.im)} Ω`, `line ${r.line} in the file`];
}
for (const p of Object.values(plots)) interact(p, { pick, describe });
// the two Bode plots share their frequency range
for (const [a, b] of [[plots.mod, plots.phase], [plots.phase, plots.mod]]) a.changed = v => { b.view = v && { x: v.x, y: b.view?.y || [b.Y.min, b.Y.max] }; b.draw(); };

let cellCache = {};
function renderData(x) {
  const n = project.spectra.filter(o => o.result).length;
  const button = (id, label) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-selected': String(tab === id), onclick: () => { tab = id; keepFocus(render); } }, label);
  fill(tabs, button('data', `Data: ${x.name}`), button('results', `Results (${n})`), h('span', { class: 'gap' }),
    tab === 'results' && n > 0 && [h('button', { type: 'button', id: 'export-csv', title: 'Commas between cells, decimal points', onclick: () => exportCsv(',') }, 'Export CSV'), h('button', { type: 'button', id: 'export-csv-semi', title: 'Semicolons between cells, decimal commas: for Excel in French, German, Vietnamese…', onclick: () => exportCsv(';') }, 'Export CSV (1,5 ;)')]);
  if (tab === 'results') return fill(table, resultsTable(project, { activeId: x.id, isStale: o => isStale(project, o) }, samples));
  if (cellCache.settings !== importOf(x).settings) cellCache = { settings: importOf(x).settings, ...originalCells(project, x.importId) };
  renderTable(table, { spectrum: x, header: cellCache.header, cells: cellCache.cells, selected: view.selected?.id === x.id ? view.selected.rowId : null, dim: outside(x) }, rowId => pick(x.id, rowId));
}

function renderPlots() {
  const shown = project.spectra.filter(x => x.visible);
  fill(legend, shown.map(x => h('span', { class: x.id === view.activeId ? 'active' : '' }, swatch(x.slot), x.name)));
  for (const [kind, p] of Object.entries(plots)) p.update(shown.map(x => ({ id: x.id, slot: x.slot, active: x.id === view.activeId, points: points(x.rows, kind), dim: outside(x) })),
    { selected: view.selected, marks: kind === 'nyquist' ? shown.filter(x => x.result?.marker > 0).map(x => ({ slot: x.slot, x: x.result.marker, stale: isStale(project, x), name: `${x.name}: R = ${show(x.result.R)} Ω${isStale(project, x) ? ' (out of date)' : ''}` })) : [] });
}
const showAllPoints = () => Object.values(plots).forEach(p => { p.view = null; });
function render() {
  showDirty();
  const sel = view.selected && project.spectra.find(x => x.id === view.selected.id);
  if (view.selected && !sel?.rows.some(r => r.rowId === view.selected.rowId)) view.selected = null;
  if (!project.spectra.length) {
    view.activeId = null;
    return fill($('workspace'), h('p', { class: 'empty' }, 'Import EC-Lab .mpt or CSV/TXT files (or drop them here), paste cells, or load the demo.'));
  }
  if (!active()) view.activeId = project.spectra[0].id;
  if (!el.side.isConnected) fill($('workspace'), el.side, el.center, el.panel);
  renderSidebar(el.side, { project, activeId: view.activeId, badge: x => x.result && h('small', { class: isStale(project, x) ? 'old' : '' }, `R = ${show(x.result.R)} Ω${isStale(project, x) ? ' (out of date)' : ''}`) }, samples);
  renderPlots();
  renderData(active());
  keepFocus(() => renderPanel(active()));
}
/* rows outside the frequency window are drawn faint */
function outside(x) {
  const a = x.analysis;
  if (!['auto', 'hf', 'arc'].includes(a.method)) return null;
  const lo = typed(a.fmin, '').v, hi = typed(a.fmax, '').v;
  return lo || hi ? new Set(x.rows.filter(r => r.f && ((lo && r.f < lo) || (hi && r.f > hi))).map(r => r.rowId)) : null;
}
const errorsOf = new Map();                              // spectrum id -> messages of its last failed calculation
function run(list) {
  let done = 0;
  for (const x of list) {
    const r = calculate(project, x);
    if (r.errors) errorsOf.set(x.id, r.errors); else { x.result = r.result; errorsOf.delete(x.id); done++; }
  }
  render();
  const failed = list.length - done;
  setStatus([done && `${done} result${done > 1 ? 's' : ''} calculated.`, failed && `${failed} not calculated: ${list.filter(x => errorsOf.has(x.id)).map(x => `${x.name}: ${errorsOf.get(x.id).join(' ')}`).join(' | ')}`].filter(Boolean).join(' '), failed ? 'error' : list.some(x => x.result?.flagged || x.result?.sigmaError) ? 'warn' : 'info');
}
const ticked = () => project.spectra.filter(x => x.visible);
const analysis = {
  set(fn) { fn(); errorsOf.delete(view.activeId); afterPointer(render); },
  useSelected() { analysis.set(() => { active().analysis.pointRow = view.selected.rowId; }); },
  copyGeometry() {
    const from = active(), to = ticked().filter(x => x !== from);
    for (const x of to) x.analysis.geometry = structuredClone(from.analysis.geometry);
    render();
    setStatus(`Geometry copied to ${to.length} sample${to.length === 1 ? '' : 's'}.`);
  },
  calculate() { run([active()]); },
  calculateAll() { run(ticked()); },
};
function renderPanel(x) {
  const imp = importOf(x), file = fileOf(x);
  fill(el.panel, h('h2', {}, x.name),
    h('p', { class: 'meta' }, [file.name, imp.meta.technique, imp.meta.started && `started ${imp.meta.started}`].filter(Boolean).join(' · ')),
    h('p', { class: 'actions' }, h('button', { type: 'button', id: 'edit-mapping', onclick: () => editMapping(x) }, 'Edit mapping…'), h('button', { type: 'button', id: 'remove', onclick: () => removeSample(x) }, 'Remove…')),
    x.warnings.map(w => h('p', { class: 'msg warn' }, w)),
    analysisPanel(x, { stale: isStale(project, x), selectedRow: view.selected?.id === x.id, errors: errorsOf.get(x.id) }, analysis));
}

async function quit() {
  if (!await mayLeave('Quit')) return;
  try {
    const r = await fetch('/quit', { method: 'POST', headers: { 'X-KPA-Quit': '1' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    savedText = stateText(project);
    document.body.replaceChildren(h('main', { class: 'stopped' }, h('h1', {}, 'KPA Electrochemistry has stopped'), h('p', {}, 'You can close this tab.')));
  } catch (e) { setStatus(`Could not stop the app: ${e.message}. Close its console window instead.`, 'error'); }
}

const fileInput = h('input', { type: 'file', id: 'file-input', multiple: true, hidden: true, accept: '.mpt,.csv,.txt,.tsv,.dat', onchange: async e => { const f = [...e.target.files]; e.target.value = ''; await pickFiles(f); } });
const button = (id, label, onclick, cls) => h('button', { type: 'button', id, onclick, class: cls }, label);
const projectInput = h('input', { type: 'file', id: 'project-input', hidden: true, accept: '.json', onchange: e => { const f = e.target.files[0]; if (f) openFile(f).finally(() => { e.target.value = ''; }); } });
$('toolbar').append(fileInput, projectInput, nameInput, button('new', 'New', startNew), button('open', 'Open…', () => projectInput.click()), button('save', 'Save', save), mark, h('span', { class: 'gap' }),
  button('import', 'Import files…', () => fileInput.click(), 'primary'), button('paste', 'Paste data…', paste), button('demo', 'Load demo', loadDemo), h('span', { class: 'gap' }), button('quit', 'Quit', quit));
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
window.addEventListener('beforeunload', e => { commitTyping(); if (dirty()) e.preventDefault(); });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files.length && !document.querySelector('dialog[open]')) pickFiles([...e.dataTransfer.files]); });
render();
setStatus('Ready. Everything stays on this computer.');
