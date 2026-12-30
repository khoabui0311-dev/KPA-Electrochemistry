// KPA Electrochemistry: application entry point.
import { h, fill, ask, setStatus, afterPointer, keepFocus } from './src/dom.mjs';
import { decodeBytes, review, suggest } from './src/importer.mjs';
import { importDialog, pasteDialog } from './src/import_dialog.mjs';
import { newProject, addImport, planRemap, applyRemap, removeSpectra, originalCells } from './src/project.mjs';
import { renderSidebar, swatch } from './src/sidebar.mjs';
import { Plot, points, curvePoints } from './src/plots.mjs';
import { interact } from './src/interact.mjs';
import { renderTable } from './src/datatable.mjs';
import { show } from './src/scale.mjs';
import { analysisPanel, resultsTable } from './src/panel.mjs';
import { calculate, isStale, typed, newAnalysis } from './src/analysis.mjs';
import { exportDialog } from './src/export_dialog.mjs';
import { resultsCsv, resultsOf, seriesCsv, sourceText } from './src/results.mjs';
import { mark as markResult, unmark, markOf } from './src/reporting.mjs';
import { FROM, foresee, tally, geometryText, resistorsOf } from './src/batch.mjs';
import { setCircuit, prepare, finish, curve, residuals, fitRows, fitConductivity, fitInputs, isFitStale, isSigmaStale } from './src/fit.mjs';
import { fitSheet } from './src/fit_view.mjs';
import { isEdited, stateOf, stateText as stateLine } from './src/integrity.mjs';
import { groupsOf, seriesOf, ensureSeries, pruneSeries, isSeriesStale, calculateSeries } from './src/series.mjs';
import { seriesSheet } from './src/series_view.mjs';
import { Memb } from './lib/kpa_membrane.mjs';
import { FitRunner } from './src/fit_runner.mjs';
import { createStudio } from './src/suite/studio.mjs';
import { expandItems, settingsFor, notesOf, labelOf } from './src/io/sources.mjs';
import { chooseSheets, offerReport, dataExportDialog } from './src/io/dialogs.mjs';
import { chooseTargets, renewTargets } from './src/ui/targets.mjs';
import { programDialog } from './src/ui/program_dialog.mjs';
import { columns, startLayout, showSettings, largeFit } from './src/ui/layout.mjs';
import { importDetails } from './src/ui/import_details.mjs';
import { hasOwn } from './src/ui/examples.mjs';
import { sortFiles } from './src/ui/route.mjs';
import { homeScreen, emptyState, when, ABOUT } from './src/ui/start.mjs';
import { icon } from './src/ui/icons.mjs';
import { detailSwitch, themeButton } from './src/ui/prefs.mjs';
import { createRecovery } from './src/recovery.mjs';
import { saveProject, openProject, stateText, EXTENSION } from './src/project_file.mjs';

const $ = id => document.getElementById(id);
let project = newProject();
const view = { activeId: null, selected: null };          // selected: {id, rowId} of a measured row
const TABS = ['data', 'fit', 'temp', 'results'];
let tab = 'data';                                         // below the plots
let busy = false;
let home = true;                                          // the home screen instead of a technique
let technique = 'eis';                                    // or the id of another technique (src/suite/registry.mjs)

const active = () => project.spectra.find(x => x.id === view.activeId) || null;
const importOf = x => project.imports.find(i => i.id === x.importId);
const fileOf = x => project.files.find(f => f.id === importOf(x).fileId);

/* ---------- import ---------- */
/* items: [{name, bytes, source}]; each file gets the dialog, unless it matches settings the user applied to all */
async function importFiles(files) {
  if (busy) return;
  busy = true;
  try {
    const { items, report } = await expandItems(files, (name, sheets) => chooseSheets(name, sheets, techName(technique))), refused = report.filter(r => r.state === 'refused').map(r => r.text);
    const groups = items.length ? await whereTo(items) : [], said = []; let landed = null;
    const was = home; home = false;
    if (!groups) report.push(...items.map(it => ({ label: labelOf(it), state: 'cancelled', text: '' })));
    if (!groups) setStatus('Cancelled, nothing changed.');
    else if (groups.length) for (const [i, g] of groups.entries()) {
      if (g.id !== technique) { technique = g.id; render(); }
      const rows = await (technique === 'eis' ? importSpectra(g.items, i ? [] : refused) : studio.importFiles(g.items, i ? [] : refused, technique)) || [];
      report.push(...rows); if (rows.some(r => r.state.startsWith('imported'))) landed = g.id;
      // where something arrived is where the user continues
      if (i === groups.length - 1 && landed && landed !== technique) { technique = landed; render(); }
      if (groups.length > 1) { const s = $('status'); said.push({ text: `${techName(g.id)}: ${s.textContent}`, kind: s.className }); if (i === groups.length - 1) setStatus(said.map(x => x.text).join(' '), ['error', 'warn', 'info'].find(k => said.some(x => x.kind === k))); }
    } else setStatus(refused.join(' ') || 'Cancelled, nothing changed.', refused.length ? 'error' : 'info');
    if (was && !landed) { home = true; render(); }
    if (report.length) sessionFiles.push({ at: new Date().toLocaleTimeString(), tech: techName(technique), rows: report });
    offerReport(report);
  } finally { busy = false; }
}
/* files of another technique: where they go is asked once for all of them. -> [{id, items}] or null */
async function whereTo(items) {
  if (home) return fromHome(items);
  const groups = sortFiles(items, technique, it => decodeBytes(it.name, it.bytes, it.sheet)), other = groups.filter(g => g.id !== technique);
  if (!other.length) return groups;
  const names = l => `${l.slice(0, 4).map(labelOf).join(', ')}${l.length > 4 ? ` and ${l.length - 4} more` : ''}`, one = groups.length === 1, here = techName(technique);
  const ans = await ask(one ? `Open in ${techName(other[0].id)}?` : 'Open each file in its own technique?', [...other.map(g => `${names(g.items)}: ${g.items.length > 1 ? 'these are' : 'this is'} ${techName(g.id)} data. ${here} is open now.`), ...(one ? [] : groups.filter(g => g.id === technique).map(g => `${names(g.items)}: into ${here}.`))],
    [{ label: 'Cancel', value: null }, { label: one ? `Stay in ${here}` : `All into ${here}`, value: 'here' }, { label: one ? `Open in ${techName(other[0].id)}` : 'Each in its own', value: 'own', primary: true }]);
  return ans === 'own' ? groups : ans === 'here' ? [{ id: technique, items }] : null;
}
/* from the home screen no technique is open: a file goes where it says it belongs, and the user says it for the others */
async function fromHome(items) {
  const groups = sortFiles(items, null, it => decodeBytes(it.name, it.bytes, it.sheet)), open = groups.find(g => g.id === null);
  if (!open) return groups;
  const names = `${open.items.slice(0, 4).map(labelOf).join(', ')}${open.items.length > 4 ? ` and ${open.items.length - 4} more` : ''}`;
  const id = await ask('Which technique is this?', [`${names}: the file does not say what was measured. You check its columns next.`], [...['eis', ...studio.techs.map(t => t.id)].map(k => ({ label: ABOUT[k].name, value: k })), { label: 'Cancel', value: null }]);
  if (!id) return groups.length > 1 ? groups.filter(g => g !== open) : null;
  const same = groups.find(g => g.id === id);
  if (!same) { open.id = id; return groups; }
  same.items.push(...open.items); return groups.filter(g => g !== open);
}
async function importSpectra(items, errors) {
  const added = [], report = [];
  let shared = null, cancelled = 0;
  for (const [i, it] of items.entries()) {
    try {
      const text = decodeBytes(it.name, it.bytes, it.sheet), notes = notesOf(it.bytes, it.sheet), like = shared && settingsFor(shared.settings, it);
      const again = like && shared.columns === columnsOf(text, like) ? review(text, like) : null, start = again && !again.ready && !again.problems.length ? like : null;
      let settings = again?.ready ? like : null;
      if (!settings) {
        const ans = await importDialog({ name: labelOf(it), file: it.name, text, batch: items.length - i - 1, settings: start, sheet: it.sheet, notes });
        if (ans?.stop) { for (const q of items.slice(i)) report.push({ label: labelOf(q), state: 'cancelled', text: '' }); cancelled += items.length - i; break; }
        if (!ans) { cancelled++; report.push({ label: labelOf(it), state: 'cancelled', text: '' }); continue; }
        settings = ans.settings;
        shared = ans.same ? { settings, columns: columnsOf(text, settings) } : null;
      }
      const got = await addImport(project, { ...it, settings }), ok = got.flatMap(x => x.rows).filter(r => r.status === 'ok').length;
      added.push(...got);
      report.push({ label: labelOf(it), state: `imported: ${got.length} spectr${got.length === 1 ? 'um' : 'a'}`, text: [`${ok} rows used, ${got.flatMap(x => x.rows).length - ok} not usable.`, ...new Set([...notes, ...(it.sheet === undefined ? [] : review(text, settings).warnings.filter(w => /recalculated|stored as text/.test(w))), ...got.flatMap(x => x.warnings)])].join(' ') });
    } catch (e) { errors.push(e.message); report.push({ label: labelOf(it), state: 'refused', text: e.message }); }
  }
  if (added.length) { view.activeId = added[0].id; tab = 'data'; showAllPoints(); render(); }
  const text = [added.length && `Imported ${added.length} spectr${added.length > 1 ? 'a' : 'um'}.`, cancelled && `${cancelled} file${cancelled > 1 ? 's' : ''} cancelled, nothing changed.`, ...errors].filter(Boolean).join(' ');
  setStatus(text, errors.length ? 'error' : added.some(s => s.warnings.length) ? 'warn' : 'info');
  return report;
}
/* files count as "the same columns" when the header line, units line and separator agree */
function columnsOf(text, { delimiter, headerLine, sheet }) {
  const s = suggest(text, sheet);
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
  const p = await pasteDialog(home ? null : techName(technique));
  if (p) await importFiles([{ name: p.name, bytes: new TextEncoder().encode(p.text), source: 'paste' }]);
}
const DEMO = ['demo_A_blocking_2cycles.mpt', 'demo_B_arc.csv'];
/* a demo is put into a project with own work only after a question; the unsaved work is asked for as with New */
async function loadDemo() {
  commitTyping(); const was = home;
  if (hasOwn(project, studio.demoForms)) {
    const name = techName(technique), ans = await ask('Synthetic demo data', [`"${project.name}" holds your own data or settings. The ${name} demo is calculated data, not a measurement.`, technique === 'eis' ? 'Beside your data: the demo samples are added to the list and plotted; nothing of yours is replaced or calculated.' : `Beside your data: nothing of yours is replaced. If ${name} already has your data, the demo is not ticked for calculations and its example settings are left out.`],
      [{ label: 'Cancel', value: null, primary: true }, { label: 'Open the demo in a new project', value: 'new' }, { label: 'Add it beside my data', value: 'beside' }]);
    if (!ans) { home = was; render(); return setStatus('No demo loaded, nothing changed.'); }
    if (ans === 'new') { if (!await mayLeave('Open the demo in a new project')) return; const t = technique; useProject(newProject(), { technique: t }); }
  }
  home = false;
  if (technique !== 'eis') return studio.demo(technique).catch(e => setStatus(`Demo: ${e.message}`, 'error'));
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
  const old = project.spectra.flatMap(x => resultsOf(project, x)).filter(o => o.stale).length;
  download(`conductivity_${new Date().toISOString().slice(0, 10)}.csv`, resultsCsv(project, sep), 'text/csv');
  setStatus(`Results exported to your download folder.${old ? ` ${old} of them ${old > 1 ? 'are' : 'is'} marked OUT OF DATE or NOT VERIFIED in the file.` : ''}`, old ? 'warn' : 'info');
}

/* ---------- project file ---------- */
/* what a saved project keeps and the user can change; the ◉ of other techniques is part of the view of the file */
const stateNow = () => stateText(project) + JSON.stringify(studio?.view().plot ?? {});
/* asked: a download of the project that was requested: {file, id, state}. The browser does not say whether it was written, so the work
   counts as unsaved, and its copy stays, until the user confirms the file or opens it */
let studio = null, savedText = stateNow(), wasSaved = false, asked = null;
const dirty = () => stateNow() !== savedText;
/* text still being typed counts too: leaving the field stores it */
const commitTyping = () => { if (document.activeElement?.matches('input, textarea') && !document.querySelector('dialog[open]')) document.activeElement.blur(); };
const nameInput = h('input', { id: 'project-name', value: project.name, 'aria-label': 'Project name', onchange: e => { project.name = e.target.value.trim() || 'Untitled'; e.target.value = project.name; showDirty(); } });
const mark = h('span', { id: 'unsaved' });
function showDirty() { const open = dirty(); const now = open ? stateNow() : null, waits = open && asked?.state === now; if (open && hasOwn(project, studio.demoForms)) recovery.touch(now); mark.textContent = waits ? '● save requested' : open ? '● not saved' : wasSaved ? '✓ saved' : ''; mark.title = waits ? `The browser does not say whether ${asked.file} was written. Look in your download folder.` : open ? 'Changes since the last Save project are not in a project file yet' : ''; confirmSave.hidden = !waits; if (!open) kept.textContent = ''; document.title = `${open ? '● ' : ''}${project.name} – KPA Electrochemistry`; }

function save() {
  if (document.querySelector('dialog[open]')) return;
  commitTyping();
  const file = `${project.name.replace(/[^\p{L}\p{N} ._-]+/gu, '_')}${EXTENSION}`;
  const text = saveProject(project, viewNow());
  download(file, text, 'application/json');
  if (dirty()) { asked = { file, id: JSON.parse(text).savedAt, state: stateNow() }; }
  showDirty();
  setStatus(`${file} was sent to your download folder. ${dirty() ? 'The browser does not say whether it was written: when the file is there, press "File is there". Until then the work counts as not saved.' : ''}`.trim());
}
/* the user has seen the file */
const confirmSave = h('button', { type: 'button', id: 'save-confirm', class: 'mini', hidden: true, title: 'The project file is in the download folder', onclick: () => { if (asked?.state !== stateNow()) return showDirty(); confirmed(); setStatus('Project saved.'); } }, 'File is there');
function confirmed() { savedText = asked.state; asked = null; wasSaved = true; recovery.clear(); showDirty(); }
/* a copy of unsaved work for a crash or a closed window */
const kept = h('small', { id: 'kept' });
let copied = false;                                          // the copy holds the present work
const viewNow = () => ({ activeId: view.activeId, selected: view.selected, series: view.series ?? null, tab, technique, suite: studio.view(), equalAxes: plots.nyquist.equal });
const aboutProject = p => [p.spectra.length && `${p.spectra.length} spectr${p.spectra.length === 1 ? 'um' : 'a'}`, p.datasets.length && `${p.datasets.length} other dataset${p.datasets.length === 1 ? '' : 's'}`].filter(Boolean).join(', ') || 'no data, settings only';
const recovery = createRecovery({
  make: () => ({ name: project.name, about: aboutProject(project), ...(asked?.state === stateNow() ? { asked: { file: asked.file, id: asked.id } } : {}), text: saveProject(project, viewNow()) }),
  changed({ at, error, pending }) {
    const failed = kept.classList.contains('bad'); copied = !!at;
    kept.classList.toggle('bad', !!error);
    kept.textContent = error ? 'no recovery copy: save often' : pending && dirty() ? 'copy pending…' : at && dirty() ? `copy kept ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    kept.title = error ? `The browser could not keep a copy of unsaved work (${error.message || error.name}).` : pending ? 'The latest change is not in the recovery copy yet.' : at ? 'A copy of your unsaved work is on this computer. After a crash it is offered when the app starts.' : '';
    if (error && !failed) setStatus('The browser cannot keep a recovery copy of unsaved work. A crash would lose it: save the project often.', 'error');
  },
});
let offers = [];
const findOffers = () => recovery.offers().then(l => { offers = l; if (l.length) render(); }).catch(() => {});
async function restore(o) {
  if (busy) return;
  busy = true;
  try {
    const c = await recovery.get(o.id);
    if (!c) throw new Error('The copy no longer exists.');
    const { project: p, view: v, notes } = await openProject(c.text);
    if (!await mayLeave('Restore the copy')) return;
    useProject(p, v); savedText = null; offers = offers.filter(x => x.id !== o.id);
    render(); const written = await recovery.flush();
    // the old copy goes only when this window has written its own
    if (written) await recovery.remove(o.id);
    setStatus([`Restored "${p.name}" as it was on ${when(o.at)}. Save the project to keep it.`, ...notes].join(' '), 'warn');
  } catch (e) { setStatus(`"${o.name}" was not restored; the copy is still there. ${e.message}`, 'error'); } finally { busy = false; }
}
async function dropCopy(o) {
  if (!await ask('Delete the unsaved work?', `"${o.name}" of ${when(o.at)} (${o.about}) cannot be brought back after this.`, [{ label: 'Keep it', value: false, primary: true }, { label: 'Delete', value: true }])) return;
  try { await recovery.remove(o.id); offers = offers.filter(x => x.id !== o.id); render(); } catch (e) { setStatus(`The copy was not deleted. ${e.message}`, 'error'); }
}
/* true when it is fine to leave the present project */
async function mayLeave(what) {
  commitTyping();
  if (dirty() && asked?.state === stateNow()) return !!await ask('Is the project file there?', `${asked.file} was sent to your download folder, but the browser does not say whether it was written. Look for it there first.`, [{ label: 'Cancel', value: false, primary: true }, { label: `The file is there: ${what.toLowerCase()}`, value: true }]);
  return !dirty() || !!await ask('Unsaved changes', `"${project.name}" has changes that are not saved. ${what} anyway?`, [{ label: 'Cancel', value: false, primary: true }, { label: `${what} without saving`, value: true }]);
}
function useProject(p, v = {}, opened = false) {
  runner.cancel(); lastTargets = {}; sessionFiles.length = 0; asked = null; recovery.clear();
  project = p;
  errorsOf.clear(); fitErrors.clear(); fitNotes.clear(); seriesErrors.clear();
  Object.assign(view, { activeId: v.activeId ?? null, selected: v.selected ?? null, series: v.series ?? null });
  tab = TABS.includes(v.tab) ? v.tab : 'data';
  studio.reset(v.suite); technique = studio.techs.some(t => t.id === v.technique) ? v.technique : 'eis'; home = !opened && !p.spectra.length && !p.datasets.length;
  plots.nyquist.equal = equalBox.checked = v.equalAxes !== false;
  showAllPoints();
  nameInput.value = project.name;
  savedText = stateNow(); wasSaved = !!opened;
  render();
}
async function openFile(file) {
  if (busy) return;
  try {
    const text = await file.text(), { project: p, view: v, notes } = await openProject(text), id = JSON.parse(text).savedAt;
    // the file that was asked for is there and complete: its work is saved
    if (asked?.id === id && asked.state === stateNow()) confirmed();
    if (!await mayLeave('Open another project')) return;
    useProject(p, v, true);
    for (const o of offers.filter(q => q.asked?.id === id)) recovery.remove(o.id).then(() => { offers = offers.filter(q => q !== o); }).catch(() => {});
    setStatus([`Opened ${file.name}: ${p.spectra.length} spectra, ${p.datasets.length} other datasets. Results are shown as saved, not recalculated.`, ...notes].join(' '), notes.length ? 'warn' : 'info');
  } catch (e) { setStatus(`${file.name} was not opened. ${e.message}`, 'error'); }
}
async function startNew() { if (await mayLeave('Start a new project')) { useProject(newProject()); setStatus('New project.'); } }

/* ---------- samples ---------- */
async function editMapping(x) {
  const imp = importOf(x), file = fileOf(x);
  const ans = await importDialog({ name: file.name, file: file.name, text: decodeBytes(file.name, file.bytes, imp.settings.sheet), settings: imp.settings, editing: true, notes: notesOf(file.bytes, imp.settings.sheet) });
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
  mark(x, o, m) {
    if (m) { unmark(x); render(); return setStatus(`${x.name}: ${m.ok ? 'mark taken back' : 'the mark that no longer held was removed'}. No result of this sample is marked for reporting.`); }
    const old = x.report && resultsOf(project, x).find(q => q.source === x.report.source);
    if (markResult(project, x, o)) { render(); setStatus(`${x.name}: marked for reporting: ${sourceText(o.r)}${o.r.sigma === null ? ' (R only, no conductivity)' : ''}.${old ? ` The mark on "${sourceText(old.r)}" was taken away.` : ''} Nothing is calculated from it.`, o.r.flagged ? 'warn' : 'info'); }
  },
  rename(id, name) { const x = project.spectra.find(o => o.id === id); if (name !== x.name) Object.assign(x, { name, renamed: true }); afterPointer(render); },
};

/* ---------- screen ---------- */
const el = { side: h('nav', { id: 'side', 'aria-label': 'Samples' }), center: h('section', { id: 'center' }), panel: h('aside', { id: 'panel', 'aria-label': 'Settings of the open sample' }) };
const cols = columns(el.side, el.center, el.panel);
const plots = { nyquist: new Plot('nyquist', { height: 442 }), mod: new Plot('mod', { height: 200 }), phase: new Plot('phase', { height: 200 }) };
// the residuals of the open sample, drawn beside the plots in the large view of the circuit fit
const resid = new Plot({ id: 'residuals', title: 'Residuals of the fit', x: { scale: 'log' }, y: { scale: 'linear' }, xLabel: () => 'Frequency (Hz)', yLabel: () => 'Residual (%)', minTicks: 4, zero: true, empty: 'The residuals appear here after a fit' }, { height: 170 });
resid.el.querySelector('figcaption span').after(h('span', { class: 'reskey', title: '(fit − measured) / |Z|, in %' }, h('span', { class: 'resdef' }, '(fit − meas.) / |Z| '), swatch(0), 'Re(Z) ', swatch(1), 'Im(Z)'));
const legend = h('div', { id: 'legend' });
const equalBox = h('input', { type: 'checkbox', id: 'equal', checked: true, onchange: e => { plots.nyquist.equal = e.target.checked; plots.nyquist.draw(); } });
plots.nyquist.el.querySelector('figcaption').append(h('label', { class: 'tick' }, equalBox, 'equal axes'));
const table = h('div', { id: 'table' }), tabs = h('div', { id: 'tabs', role: 'tablist' });
el.center.append(legend, h('div', { id: 'plots' }, plots.nyquist.el, h('div', {}, plots.mod.el, plots.phase.el), resid.el), largeFit.bar(el.center), tabs, table);

function pick(id, rowId) {
  if (tab !== 'fit') tab = 'data';
  view.selected = { id, rowId };
  view.activeId = id;
  render();
}
function describe(id, rowId) {
  const x = project.spectra.find(o => o.id === id), r = x.rows.find(o => o.rowId === rowId);
  return [x.name, r.f ? `f = ${show(r.f)} Hz` : 'no frequency', `Z′ = ${show(r.re)} Ω`, `−Z″ = ${show(-r.im)} Ω`, `line ${r.line} in the file`];
}
for (const p of Object.values(plots)) interact(p, { pick, describe });
interact(resid, { pick: (_, rowId) => pick(active().id, rowId), describe: (_, rowId) => { const x = active(), q = residuals(x.fitResult, x).find(o => o.rowId === rowId); return [x.name, `f = ${show(q.f)} Hz`, `Re(Z): ${show(q.re)} %`, `Im(Z): ${show(q.im)} %`]; } });
// the two Bode plots share their frequency range
for (const [a, b] of [[plots.mod, plots.phase], [plots.phase, plots.mod]]) a.changed = v => { b.view = v && { x: v.x, y: b.view?.y || [b.Y.min, b.Y.max] }; b.draw(); };

/* the large view: as much of the height as there is, so that Nyquist, Bode and residuals are seen together */
const isLarge = () => technique === 'eis' && tab === 'fit' && project.spectra.length > 0 && largeFit.on();
function sizeLarge() {
  const box = plots.nyquist.el.parentElement, W = box.clientWidth, H = box.clientHeight; if (!isLarge() || !W || !H) return;
  const one = W < 560, head = p => p.el.offsetHeight - p.height; box.classList.toggle('one', one);
  const low = Math.min(230, Math.max(one ? 105 : 120, Math.round(0.3 * H) - head(resid))), high = H - low - head(resid) - 6;
  resid.setHeight(low); plots.nyquist.setHeight(Math.max(one ? 170 : 190, high - head(plots.nyquist)));
  for (const p of [plots.mod, plots.phase]) p.setHeight(one ? 170 : Math.max(100, Math.floor((high - 6) / 2) - head(p)));
  largeFit.size();
}
new ResizeObserver(() => sizeLarge()).observe(plots.nyquist.el.parentElement);
function applyLarge() {
  const on = isLarge(), was = el.center.classList.contains('fit-large'); largeFit.show(on);
  if (on) return requestAnimationFrame(sizeLarge);
  if (was) { plots.nyquist.el.parentElement.classList.remove('one'); plots.nyquist.setHeight(442); for (const p of [plots.mod, plots.phase]) p.setHeight(200); }
}
function renderResiduals(x) {
  if (!isLarge()) return;
  const r = x.fitResult, edited = r && isEdited(project, `${x.id}.fitResult`, r), stale = r && isFitStale(project, x), list = r && !edited ? residuals(r, x) : [];
  resid.el.querySelector('figcaption span').textContent = `Residuals: ${x.name}${stale ? ' (out of date)' : ''}`; resid.el.classList.toggle('oldfig', !!stale);
  resid.k.empty = edited ? 'Not drawn: the saved fit is not verified' : 'The residuals appear here after a fit';
  resid.update([['re', 'Re(Z)'], ['im', 'Im(Z)']].map(([k, name], slot) => ({ id: k, name, slot, line: false, points: list.map(p => ({ x: p.f, y: p[k], rowId: p.rowId })) })), { selected: view.selected?.id === x.id ? { id: 're', rowId: view.selected.rowId } : null });
}

let cellCache = {};
function renderData(x) {
  const n = project.spectra.reduce((k, o) => k + resultsOf(project, o).length, 0);
  const button = (id, label) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-selected': String(tab === id), onclick: () => { openTab(id); } }, label);
  fill(tabs, button('data', ['Data', h('span', { class: 'cut', title: x.name }, `: ${x.name}`)]), button('fit', ['Circuit fit', project.spectra.some(o => o.fitResult) && h('small', {}, ' ✓')]), button('temp', ['Temperature', project.series.some(o => o.result) && h('small', {}, ' ✓')]), button('results', `Results (${n})`), h('span', { class: 'gap' }),
    tab === 'fit' && h('button', { type: 'button', id: 'fit-large', 'aria-pressed': String(largeFit.on()), title: 'Circuit, Nyquist, Bode and residuals side by side over the whole width; press again to go back. Zoom, settings and data stay.', onclick: () => { largeFit.set(!largeFit.on()); keepFocus(render); } }, 'Large view'),
    tab === 'results' && n > 0 && [h('button', { type: 'button', id: 'export-csv', title: 'Commas between cells, decimal points', onclick: () => exportCsv(',') }, 'Export CSV'), h('button', { type: 'button', id: 'export-csv-semi', title: 'Semicolons between cells, decimal commas: for Excel in French, German, Vietnamese…', onclick: () => exportCsv(';') }, 'Export CSV (1,5 ;)')]);
  if (tab === 'temp' && project.series.some(o => o.result)) tabs.append(...[[',', 'Export series CSV', 'temp-csv'], [';', 'Export series CSV (1,5 ;)', 'temp-csv-semi']].map(([sep, label, id]) => h('button', { type: 'button', id, onclick: () => { download(`temperature_series_${new Date().toISOString().slice(0, 10)}.csv`, seriesCsv(project, sep), 'text/csv'); setStatus('Series exported to your download folder.'); } }, label)));
  if (tab === 'results') return keepFocus(() => fill(table, resultsTable(project, { activeId: x.id, refused: refusals() }, samples)));
  if (tab === 'temp') {
    const groups = groupsOf(project), g = groups.includes(view.series) ? view.series : groups.includes(x.group) ? x.group : groups[0], o = g && seriesOf(project, g);
    return keepFocus(() => fill(table, seriesSheet(project, { group: g, series: o, stale: o && isSeriesStale(project, o), edited: !!o?.result && isEdited(project, `series.${g}`, o.result), state: o?.result && stateLine(project, `series.${g}`, o.result, isSeriesStale(project, o), 'A temperature, a conductivity or a setting changed, a conductivity is not verified, or the chosen arcs do not belong together.', 'Press Calculate series.'), errors: seriesErrors.get(g), isStale: q => isStale(project, q), isSigmaStale: q => isSigmaStale(project, q) }, temps)));
  }
  if (tab === 'fit') return keepFocus(() => fill(table, fitSheet(x, { busy: runner.busy, errors: fitErrors.get(x.id), note: fitNotes.get(x.id), stale: isFitStale(project, x), edited: isEdited(project, `${x.id}.fitResult`, x.fitResult), sigmaStale: isSigmaStale(project, x), state: x.fitResult && stateLine(project, `${x.id}.fitResult`, x.fitResult, isFitStale(project, x), 'The data or fit settings changed after this fit.', 'Press Fit to update it.'), sigmaState: x.fitSigma && stateLine(project, `${x.id}.fitSigma`, x.fitSigma, isSigmaStale(project, x), 'The fit, the data or the geometry changed after this result was calculated.', 'Fit again if needed, then calculate the conductivity again.'), selectedRow: view.selected?.id === x.id ? view.selected.rowId : null, large: isLarge() }, fitting)));
  if (cellCache.settings !== importOf(x).settings) cellCache = { settings: importOf(x).settings, ...originalCells(project, x.importId) };
  renderTable(table, { spectrum: x, header: cellCache.header, cells: cellCache.cells, selected: view.selected?.id === x.id ? view.selected.rowId : null, dim: outside(x) }, rowId => pick(x.id, rowId));
}

function renderPlots() {
  const shown = project.spectra.filter(x => x.visible);
  fill(legend, shown.map(x => h('span', { class: x.id === view.activeId ? 'active' : '' }, swatch(x.slot), x.name)));
  for (const [kind, p] of Object.entries(plots)) p.update(shown.map(x => ({ id: x.id, slot: x.slot, active: x.id === view.activeId, points: points(x.rows, kind), dim: outside(x) })),
    { selected: view.selected, curves: shown.filter(x => x.fitResult && !isEdited(project, `${x.id}.fitResult`, x.fitResult)).map(x => ({ id: x.id, name: `${x.name}: fit of ${x.fitResult.circuit}${isFitStale(project, x) ? ' (out of date)' : ''}`, stale: isFitStale(project, x), points: curvePoints(curveOf(x), kind) })), marks: kind === 'nyquist' ? shown.filter(x => x.result?.marker > 0).map(x => ({ slot: x.slot, x: x.result.marker, stale: isStale(project, x), name: `${x.name}: R = ${show(x.result.R)} Ω${isStale(project, x) ? ' (out of date)' : ''}` })) : [] });
}
const showAllPoints = () => Object.values(plots).forEach(p => { p.view = null; });
studio = createStudio({ project: () => project, render: () => render(), setStatus, download, details: d => importDetails(project, techName, { only: d }), choose: () => fileInput.click(), example: () => loadDemo() });
const techName = id => (id === 'eis' ? 'EIS' : studio.techs.find(t => t.id === id)?.name || id);
const sessionFiles = [];                                  // what happened to the files of this session
const nav = h('nav', { id: 'techs', 'aria-label': 'Techniques' });
const homeButton = h('button', { type: 'button', id: 'home', onclick: () => { commitTyping(); setTimeout(() => { home = true; keepFocus(render); }); } }, icon('home'), h('span', {}, 'Home'));
fill($('rail'), h('div', { class: 'brand', title: 'KPA Electrochemistry' }, 'KPA'), homeButton, nav);
const openTechnique = id => { commitTyping(); setTimeout(() => { technique = id; home = false; keepFocus(render); }); };
function renderNav() {
  const has = t => !!(t.id === 'eis' ? project.spectra.length : project.datasets.some(d => Object.hasOwn(d.techs, t.id)) || project.results.some(r => r.tech === t.id));
  homeButton.setAttribute('aria-pressed', String(home)); document.body.classList.toggle('at-home', home);
  fill(nav, [{ id: 'eis' }, ...studio.techs].map(t => h('button', { type: 'button', id: `tech-${t.id}`, class: t.id === 'sim' ? 'apart' : '', title: ABOUT[t.id].name, 'aria-pressed': String(!home && technique === t.id), onclick: () => openTechnique(t.id) }, icon(t.id), h('span', {}, ABOUT[t.id].short), has(t) && h('span', { class: 'dot', title: 'has data' }))));
}
/* the lower part of the page under the plots: brought into view when it is opened */
function openTab(id) {
  tab = id; keepFocus(render);
  const c = el.center.getBoundingClientRect(), t = tabs.getBoundingClientRect();
  if (c.bottom - table.getBoundingClientRect().top < 160) el.center.scrollTop += table.getBoundingClientRect().top - c.top - t.height - 4;
}
function render() {
  showDirty(); renderNav(); renderFlow(); applyLarge();
  if (home) {
    const n = t => (t === 'eis' ? project.spectra.length : project.datasets.filter(d => Object.hasOwn(d.techs, t)).length);
    return fill($('workspace'), homeScreen({ offers, busy, counts: Object.fromEntries(Object.keys(ABOUT).map(t => [t, n(t)])) }, { choose: () => fileInput.click(), open: () => projectInput.click(), paste, restore, drop: dropCopy, go: openTechnique, demo: id => { technique = id; loadDemo(); } }));
  }
  if (technique !== 'eis') return studio.render($('workspace'), technique);
  const sel = view.selected && project.spectra.find(x => x.id === view.selected.id);
  if (view.selected && !sel?.rows.some(r => r.rowId === view.selected.rowId)) view.selected = null;
  if (!project.spectra.length) {
    view.activeId = null;
    return fill($('workspace'), emptyState('eis', ['impedance spectra: frequency, Re(Z), Im(Z)'], { choose: () => fileInput.click(), demo: loadDemo }));
  }
  if (!active()) view.activeId = project.spectra[0].id;
  if (!el.side.isConnected) fill($('workspace'), ...cols);
  renderSidebar(el.side, { project, activeId: view.activeId, badge: x => { const l = resultsOf(project, x); return l.map(o => h('small', { class: o.stale ? 'old' : '' }, `${markOf(project, x, o)?.ok ? '★ ' : ''}R = ${show(o.r.R)} Ω${l.length > 1 || o.source === 'fit' ? `, ${o.source === 'fit' ? `circuit fit, ${o.r.use.join(' + ')}` : 'resistance panel'}` : ''}${o.stale ? isEdited(project, o.key, o.r) ? ' (not verified)' : ' (out of date)' : ''}`)); } }, samples);
  renderPlots(); renderResiduals(active());
  renderData(active());
  keepFocus(() => renderPanel(active()));
}
/* rows outside the frequency window are drawn faint */
function outside(x) {
  if (tab === 'fit') return fitRows(x).out;
  const a = x.analysis;
  if (!['auto', 'hf', 'arc'].includes(a.method)) return null;
  const lo = typed(a.fmin, '').v, hi = typed(a.fmax, '').v;
  return lo || hi ? new Set(x.rows.filter(r => r.f && ((lo && r.f < lo) || (hi && r.f > hi))).map(r => r.rowId)) : null;
}
const curves = new WeakMap();                            // fit result -> its curve
const curveOf = x => { if (!curves.has(x.fitResult)) curves.set(x.fitResult, curve(x.fitResult)); return curves.get(x.fitResult); };

/* ---------- circuit fits ---------- */
const fitErrors = new Map(), fitNotes = new Map();
const runner = new FitRunner(() => { if (project.spectra.length) render(); renewTargets(); });
const fitRuns = x => [runner.now, ...runner.queue].some(t => t?.id === x.id);
function startFits(list) {
  const tasks = [];
  let ok = 0, bad = 0, dropped = 0;
  const report = () => setStatus([ok && `${ok} fit${ok > 1 ? 's' : ''} finished.`, bad && `${bad} not fitted: ${list.filter(x => fitErrors.has(x.id)).map(x => `${x.name}: ${fitErrors.get(x.id).join(' ')}`).join(' | ')}`, dropped && `${dropped} thrown away because the settings changed meanwhile.`].filter(Boolean).join(' '), bad ? 'error' : dropped || list.some(x => x.fitResult?.flagged) ? 'warn' : 'info');
  for (const x of list) {
    const p = prepare(project, x);
    fitErrors.delete(x.id);
    if (p.errors) { fitErrors.set(x.id, p.errors); bad++; continue; }
    const key = JSON.stringify(p.inputs);
    tasks.push({ id: x.id, job: p.job, done: r => {
      if (!project.spectra.includes(x) || JSON.stringify(fitInputs(project, x)) !== key) dropped++;
      else if (r.error) { fitErrors.set(x.id, [r.error]); bad++; } else { x.fitResult = finish(p, r); ok++; }
      if (runner.queue.length === 0) report();
    } });
  }
  if (!tasks.length) { render(); return report(); }
  setStatus(`Fitting ${tasks.length} sample${tasks.length > 1 ? 's' : ''}…`);
  runner.add(tasks);
}
const editFit = fn => { const x = active(); fn(x.fit, x); fitErrors.delete(x.id); afterPointer(render); };
const fitting = {
  circuit(text) { editFit((f, x) => { const note = setCircuit(f, text); if (note && !/cannot be read/.test(note)) fitNotes.set(x.id, note); else fitNotes.delete(x.id); }); },
  par(key, v) { editFit(f => { f.pars[key] = { init: '', fix: false, ...f.pars[key], ...v }; if (!f.pars[key].init && !f.pars[key].fix) delete f.pars[key]; }); },
  use(name, on) { editFit(f => { f.use = on ? [...f.use, name] : f.use.filter(n => n !== name); if (!on && f.place) delete f.place[name]; }); },
  place(name, k) { editFit(f => { f.place = { ...f.place, [name]: k }; if (!k) delete f.place[name]; }); },
  field(k, v) { editFit(f => { f[k] = v; }); },
  exclude() { editFit(f => { const id = view.selected.rowId; f.exclude = f.exclude.includes(id) ? f.exclude.filter(o => o !== id) : [...f.exclude, id]; }); },
  include() { editFit(f => { f.exclude = []; }); },
  fit() { startFits([active()]); },
  async fitAll() { const to = await targets('fit', { title: 'Fit several samples', about: 'Each selected sample is fitted with its own circuit and settings.', verb: n => `Fit ${many(n)}`, note: x => { const no = x.fit.circuit && prepare(project, x).errors; return !x.fit.circuit ? 'has no circuit' : no ? `cannot be fitted: ${no.join(' ')}${x.fitResult ? ' Its earlier fit stays.' : ''}` : [`${x.fit.circuit}, membrane: ${resistorsOf(x)}`, x.fitResult && 'its fit is replaced', x.fitSigma && 'the conductivity from its fit goes out of date'].filter(Boolean).join(' · '); } }); if (to) startFits(to); },
  cancel() { runner.cancel(); setStatus('Fit stopped; nothing changed.'); },
  async copy() {
    const from = active(), to = await targets('circuit', { title: `Copy the circuit of ${from.name}`, about: `${from.fit.circuit}, membrane: ${resistorsOf(from)}; with start and fixed values and window. The circuit and the membrane resistor of the chosen samples are replaced. The left-out points of each sample stay its own.`, from, verb: n => `Copy circuit to ${many(n)}`, note: x => (x.fit.circuit ? `replaces ${x.fit.circuit}, membrane: ${resistorsOf(x)}` : 'has no circuit yet') });
    if (!to) return;
    for (const x of to) { x.fit = { ...structuredClone(from.fit), exclude: x.fit.exclude }; fitErrors.delete(x.id); fitNotes.delete(x.id); }
    render(); setStatus(`Circuit, fixed values, resistor choice and window copied to ${to.length} sample${to.length === 1 ? '' : 's'}.`);
  },
  sigmaAll() { return batch('fit'); },
  sigma() {
    const x = active(), r = fitConductivity(project, x);
    if (r.errors) fitErrors.set(x.id, r.errors); else { x.fitSigma = r.result; fitErrors.delete(x.id); }
    render(); setStatus(r.errors ? r.errors.join(' ') : r.result.sigma === null ? `No conductivity: ${r.result.sigmaError}` : 'Conductivity calculated from the fitted resistance.', r.errors ? 'error' : r.result.flagged || r.result.sigmaError ? 'warn' : 'info');
  },
};

/* ---------- temperature series ---------- */
const seriesErrors = new Map();
const currentGroup = () => { const g = groupsOf(project); return g.includes(view.series) ? view.series : g.includes(active().group) ? active().group : g[0]; };
const editTemps = fn => { fn(); seriesErrors.clear(); afterPointer(render); };
const temps = {
  group(id, name) { editTemps(() => { project.spectra.find(x => x.id === id).group = name.trim(); view.series = name.trim() || view.series; pruneSeries(project); }); },
  temp(id, v) { editTemps(() => { const x = project.spectra.find(o => o.id === id); x.temp = { ...x.temp, ...v, ...(v.value === undefined ? {} : { from: '' }) }; }); },
  async groupSeveral(name) {
    if (!name.trim()) return setStatus('Type a name for the series first.', 'error');
    const to = await targets('series', { title: `Samples of the series "${name.trim()}"`, about: 'One sample at several temperatures, under one set of conditions.', verb: n => `Put ${many(n)} in the series`, note: x => (x.group ? `now in series "${x.group}"` : '') });
    if (!to) return;
    editTemps(() => { for (const x of to) x.group = name.trim(); view.series = name.trim(); pruneSeries(project); });
    setStatus(`${many(to.length)} put in series "${name.trim()}".`);
  },
  fromNames() {
    let n = 0;
    editTemps(() => { for (const x of project.spectra) if (!x.temp.value) { const C = Memb.tFromName(x.name); if (C !== null) { x.temp = { ...x.temp, value: String(+C.toFixed(2)), unit: 'C' }; n++; } } });
    setStatus(`${n} temperature${n === 1 ? '' : 's'} read from the sample names. Check them.`, n ? 'warn' : 'info');
  },
  async program() {
    commitTyping();
    const p = project, ans = await programDialog(p, { group: currentGroup() || '', open: expandOne });
    if (!ans || p !== project) return;
    editTemps(() => {
      for (const { id, C, at } of ans.spectra) { const x = project.spectra.find(o => o.id === id); x.group = ans.group; x.temp = { ...x.temp, value: C === null ? '' : String(+C.toFixed(2)), unit: 'C', use: C !== null, at, from: ans.from }; }
      view.series = ans.group; pruneSeries(project);
      const s = ensureSeries(project, ans.group).settings, l = project.spectra.filter(x => x.group === ans.group); s.steady = 'auto';
      if (!s.source) s.source = l.some(x => x.fitSigma) && !l.some(x => x.result) ? 'fit' : l.some(x => x.result) && !l.some(x => x.fitSigma) ? 'graph' : '';
    });
    const n = ans.spectra.filter(q => q.C !== null).length; setStatus(`${many(n)} got a temperature${n < ans.spectra.length ? `; ${ans.spectra.length - n} lie outside and are not ticked` : ''}. Check them, then press "Calculate series".`, n < ans.spectra.length ? 'warn' : 'info');
  },
  choose(g) { view.series = g; render(); },
  set(k, v) { const g = currentGroup(); editTemps(() => { ensureSeries(project, g).settings[k] = v; }); },
  calculate() {
    const g = currentGroup(), r = calculateSeries(project, g);
    if (r.errors) seriesErrors.set(g, r.errors); else { ensureSeries(project, g).result = r.result; seriesErrors.delete(g); }
    render(); setStatus(r.errors ? 'The series was not calculated.' : `Series "${g}" calculated.`, r.errors ? 'error' : r.result.warnings.length ? 'warn' : 'info');
  },
};

/* the text of one chosen table: a temperature log. -> {name, text, sheet} or null */
async function expandOne(file) {
  const { items, report } = await expandItems([{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }], chooseSheets);
  if (!items.length) { if (report[0]?.state === 'refused') throw new Error(report[0].text); return null; }
  return { name: file.name, text: decodeBytes(items[0].name, items[0].bytes, items[0].sheet), sheet: items[0].sheet };
}

const errorsOf = new Map();                              // spectrum id -> messages of its last failed calculation
/* what is missing after a calculation, by name: a result without σ is not a complete one */
const withoutSigma = list => { const l = list.filter(o => o && o.r.sigma === null); return l.length > 0 && `${l.length} of them without conductivity: ${l.map(o => `${o.name}: ${o.r.sigmaError}`).join(' | ')}`; };
function run(list) {
  let done = 0;
  for (const x of list) {
    const r = calculate(project, x);
    if (r.errors) errorsOf.set(x.id, r.errors); else { x.result = r.result; errorsOf.delete(x.id); done++; }
  }
  render();
  const failed = list.length - done;
  setStatus([done && `${done} result${done > 1 ? 's' : ''} calculated.`, withoutSigma(list.filter(x => !errorsOf.has(x.id)).map(x => ({ name: x.name, r: x.result }))), failed && `${failed} not calculated: ${list.filter(x => errorsOf.has(x.id)).map(x => `${x.name}: ${errorsOf.get(x.id).join(' ')}`).join(' | ')}`].filter(Boolean).join(' '), failed ? 'error' : list.some(x => x.result?.flagged || x.result?.sigmaError) ? 'warn' : 'info');
}
/* the samples of one action, chosen by name; the last choice for the same action is offered again, and shown */
let lastTargets = {};
const many = n => `${n} sample${n === 1 ? '' : 's'}`;
async function targets(action, { from = null, note = () => '', ...o }) {
  commitTyping();
  const last = lastTargets[action] || [], p = project, ids = await chooseTargets({ ...o, chosen: last, items: () => p.spectra.filter(x => x !== from).map(x => ({ id: x.id, name: x.name, plotted: x.visible, note: note(x) })) });
  if (!ids || p !== project) return null;
  lastTargets[action] = [...ids, ...(from && last.includes(from.id) ? [from.id] : [])];
  return project.spectra.filter(x => ids.includes(x.id));
}
/* conductivity from the fits of several samples: every sample with its own circuit and its own ticked resistors */
function runSigma(list) {
  const bad = [], good = [];
  for (const x of list) { const r = fitConductivity(project, x); if (r.errors) { fitErrors.set(x.id, r.errors); bad.push(x); } else { x.fitSigma = r.result; fitErrors.delete(x.id); good.push({ name: x.name, r: r.result }); } }
  render();
  setStatus([good.length && `${good.length} result${good.length > 1 ? 's' : ''} from circuit fits calculated.`, withoutSigma(good), bad.length && `${bad.length} not calculated: ${bad.map(x => `${x.name}: ${fitErrors.get(x.id).join(' ')}`).join(' | ')}`].filter(Boolean).join(' '), bad.length ? 'error' : good.some(o => o.r.flagged || o.r.sigmaError) ? 'warn' : 'info');
}
/* start: which resistance the list opens with. What each sample will give is found by the calculation itself, before it is run */
async function batch(start) {
  commitTyping();
  const p = project, item = source => x => {
    const see = foresee(p, x, source), held = resultsOf(p, x).find(o => o.source === source), m = held && markOf(p, x, held);
    return { id: x.id, name: x.name, plotted: x.visible, see, ready: see.sigma.ok, note: [!see.old ? 'no result yet' : see.R.ok ? 'its result is replaced' : `not calculated; its earlier result stays${isEdited(p, held.key, held.r) ? ', not verified' : held.stale ? ', out of date' : ''}`, see.R.ok && m?.ok && 'its mark for reporting will lapse', source === 'fit' && fitRuns(x) && 'its fit is still running'].filter(Boolean).join(' · '), lines: [{ k: 'R', ...see.R }, { k: 'σ', ...see.sigma }, { k: '± of σ', ...see.u }] };
  };
  const way = (source, about) => ({ label: FROM[source], about, items: () => p.spectra.map(item(source)) });
  const ids = await chooseTargets({ title: 'Calculate several samples', verb: n => `Calculate ${many(n)}`, tally, chosen: lastTargets.calculate || [],
    ways: { start, options: { graph: way('graph', 'Each selected sample is calculated with its own method and geometry.'), fit: way('fit', 'Each selected sample is calculated from its own fit, its own ticked resistors and its own geometry. Circuits may differ; no resistor is taken over from another sample.') } } });
  if (!ids || p !== project) return;
  lastTargets.calculate = [...ids];
  (ids.way === 'fit' ? runSigma : run)(project.spectra.filter(x => ids.includes(x.id)));
}
const refusals = () => project.spectra.flatMap(x => [[errorsOf, 'calculation'], [fitErrors, 'fit']].filter(([m]) => m.has(x.id)).map(([m, what]) => ({ x, what, text: m.get(x.id).join(' ') })));
const analysis = {
  set(fn) { fn(); errorsOf.delete(view.activeId); afterPointer(render); },
  useSelected() { analysis.set(() => { active().analysis.pointRow = view.selected.rowId; }); },
  async copyGeometry() {
    const blank = JSON.stringify(newAnalysis().geometry), from = active(), to = await targets('geometry', { title: `Copy the geometry of ${from.name}`, about: geometryText(from.analysis.geometry), from, verb: n => `Copy geometry to ${many(n)}`, note: x => { const g = JSON.stringify(x.analysis.geometry); return g === JSON.stringify(from.analysis.geometry) ? 'has the same geometry' : g === blank ? 'has no geometry yet' : 'its own geometry is replaced'; } });
    if (!to) return;
    for (const x of to) x.analysis.geometry = structuredClone(from.analysis.geometry);
    render();
    setStatus(`Geometry copied to ${to.length} sample${to.length === 1 ? '' : 's'}.`);
  },
  calculate() { run([active()]); },
  calculateAll() { return batch('graph'); },
};
function renderPanel(x) {
  const imp = importOf(x), file = fileOf(x);
  fill(el.panel, h('h2', {}, x.name),
    h('p', { class: 'meta' }, [file.name, imp.meta.technique, imp.meta.started && `started ${imp.meta.started}`].filter(Boolean).join(' · ')),
    h('p', { class: 'actions' }, h('button', { type: 'button', id: 'edit-mapping', onclick: () => editMapping(x) }, 'Edit mapping…'), h('button', { type: 'button', id: 'source-details', onclick: () => importDetails(project, techName, { only: x }) }, 'Import details…'), h('button', { type: 'button', id: 'remove', onclick: () => removeSample(x) }, 'Remove…')),
    x.warnings.map(w => h('p', { class: 'msg warn' }, w)),
    analysisPanel(x, { stale: isStale(project, x), state: x.result && stateLine(project, `${x.id}.result`, x.result, isStale(project, x), 'The data or settings changed after this result was calculated.', 'Press Calculate to update it.'), selectedRow: view.selected?.id === x.id, errors: errorsOf.get(x.id), other: x.fitSigma && `${x.fitSigma.use.join(' + ')} of ${x.fitSigma.circuit}, R = ${show(x.fitSigma.R)} Ω${isSigmaStale(project, x) ? ' (out of date)' : ''}` }, analysis));
}

function exportFigure() {
  const custom = technique !== 'eis' ? studio.figures(technique) : null;
  if (technique === 'eis' ? !project.spectra.length : !custom) return setStatus(technique === 'eis' ? 'Import a file first.' : 'There is no figure yet: plot a dataset or calculate a result.', 'error');
  exportDialog({ project, equal: plots.nyquist.equal, tab, custom }, { download, setStatus });
}

function exportData() {
  if (!project.spectra.length && !project.datasets.length && !project.results.length) return setStatus('Import a file first.', 'error');
  dataExportDialog(project, technique === 'eis' ? { id: 'eis', name: 'EIS' } : studio.techs.find(t => t.id === technique), { download, setStatus });
}

async function quit() {
  if (!await mayLeave('Quit')) return;
  try {
    const r = await fetch('/quit', { method: 'POST', headers: { 'X-KPA-Quit': '1' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    savedText = stateNow(); await recovery.clear();
    document.body.replaceChildren(h('main', { class: 'stopped' }, h('h1', {}, 'KPA Electrochemistry has stopped'), h('p', {}, 'You can close this tab.')));
  } catch (e) { setStatus(`Could not stop the app: ${e.message}. Close its console window instead.`, 'error'); }
}

const fileInput = h('input', { type: 'file', id: 'file-input', multiple: true, hidden: true, accept: '.mpt,.mpr,.csv,.txt,.tsv,.dat,.dta,.xlsx,.xlsm', onchange: async e => { const f = [...e.target.files]; e.target.value = ''; await pickFiles(f); } });
const button = (id, label, onclick, cls) => h('button', { type: 'button', id, onclick, class: cls }, label);
const projectInput = h('input', { type: 'file', id: 'project-input', hidden: true, accept: '.json', onchange: e => { const f = e.target.files[0]; if (f) openFile(f).finally(() => { e.target.value = ''; }); } });
$('toolbar').append(fileInput, projectInput, nameInput, mark, confirmSave, kept, h('span', { class: 'gap' }), button('new', 'New', startNew, 'quiet'), button('open', 'Open…', () => projectInput.click(), 'quiet'), button('save', 'Save project', save), h('span', { class: 'rule' }), startLayout($('workspace')), detailSwitch(() => render()), themeButton(), button('quit', 'Quit', quit, 'quiet'));
/* the same four steps in every technique */
const importButton = button('import', '', () => fileInput.click(), 'primary'), compareButton = button('compare', '', () => { commitTyping(); setTimeout(() => (technique === 'eis' ? active() && openTab('results') : studio.open('compare'))); }), analyzeButton = button('analyze', 'Settings', () => { commitTyping(); setTimeout(analyze); });
const step = (n, name, ...kids) => h('div', { class: 'step', role: 'group', 'aria-label': name }, h('span', { class: 'step-name' }, h('b', {}, n), name), kids);
const title = h('h1', { id: 'tech-title' });
const flow = h('nav', { id: 'flow', 'aria-label': 'Workflow' },
  title, step(1, 'Data', importButton, button('paste', 'Paste…', paste, 'quiet'), button('demo', 'Demo', loadDemo, 'quiet'), button('sources-open', 'Details…', () => importDetails(project, techName, { log: sessionFiles }), 'quiet')),
  step(2, 'Analyze', analyzeButton), step(3, 'Compare', compareButton),
  step(4, 'Export', button('export-data', 'Data…', () => { commitTyping(); setTimeout(exportData); }), button('figure', 'Figure…', () => { commitTyping(); setTimeout(() => exportFigure()); })));
$('toolbar').after(flow);
/* nothing is chosen here: it goes to the settings, or to the list of calculations */
function analyze() {
  showSettings();
  if (technique !== 'eis') return studio.open('analyze');
  if (active()) document.getElementById('method')?.focus();
}
function eisCounts() {
  const c = { current: 0, check: 0, 'out of date': 0, 'not verified': 0, refused: refusals().length };
  for (const x of project.spectra) for (const o of resultsOf(project, x)) { const s = stateOf(project, o.key, o.r, o.stale, o.r.flagged); c[s.edited ? 'not verified' : o.stale ? 'out of date' : o.r.flagged ? 'check' : 'current']++; }
  const marked = project.spectra.filter(x => resultsOf(project, x).some(o => markOf(project, x, o)?.ok)).length, lapsed = project.spectra.filter(x => x.report).length - marked;
  return { counts: c, scope: `${project.spectra.filter(x => x.visible).length} of ${project.spectra.length} plotted`, open: active()?.name, note: [marked && `★ ${marked} marked for reporting`, lapsed && `${lapsed} mark${lapsed > 1 ? 's' : ''} lapsed`].filter(Boolean).join(', ') };
}
function renderFlow() {
  const name = techName(technique), s = technique === 'eis' ? eisCounts() : studio.summary(technique), n = Object.values(s.counts).reduce((a, b) => a + b, 0);
  title.textContent = ABOUT[technique].name; importButton.textContent = technique === 'sim' ? 'Import recording…' : 'Import files…'; importButton.title = `Import files into ${name}`; importButton.setAttribute('aria-label', `Import files into ${name}`);
  compareButton.textContent = `Results (${n - s.counts.refused})`; compareButton.title = `All results of ${name}, side by side`;
  fill($('summary'), h('strong', {}, name), s.open && h('span', { class: 'sum-open' }, `open: ${s.open}`), h('span', {}, s.scope), Object.entries(s.counts).filter(([, k]) => k).map(([k, v]) => h('span', { class: `chip ${{ current: '', refused: 'bad' }[k] ?? 'old'}`, 'data-state': k }, `${v} ${k}`)), !n && h('span', {}, 'no results'), s.note && h('span', { class: 'chip' }, s.note));
}
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && recovery.pending()) recovery.flush(); });
window.addEventListener('beforeunload', e => { commitTyping(); if (dirty() && !(asked?.state === stateNow() && copied)) e.preventDefault(); });
const dropping = on => document.body.classList.toggle('dropping', on);
document.addEventListener('dragover', e => { e.preventDefault(); dropping(!document.querySelector('dialog[open]')); });
document.addEventListener('dragleave', e => { if (!e.relatedTarget) dropping(false); });
document.addEventListener('drop', e => { e.preventDefault(); dropping(false); if (e.dataTransfer?.files.length && !document.querySelector('dialog[open]')) pickFiles([...e.dataTransfer.files]); });
render();
setStatus('Ready. Everything stays on this computer.');
findOffers();
