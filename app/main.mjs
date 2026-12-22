// KPA Electrochemistry: application entry point.
import { h, setStatus } from './src/dom.mjs';
import { decodeBytes, review, suggest } from './src/importer.mjs';
import { importDialog, pasteDialog } from './src/import_dialog.mjs';
import { newProject, addImport } from './src/project.mjs';

const $ = id => document.getElementById(id);
const project = newProject();
let busy = false;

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
  if (added.length) render();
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
      await addImport(project, { name, bytes, source: 'demo', settings: suggest(decodeBytes(name, bytes)) });
    }
    render();
    setStatus('Demo loaded: calculated (synthetic) spectra, not measurements.');
  } catch (e) { setStatus(`Demo: ${e.message}`, 'error'); }
}

/* ---------- screen ---------- */
function render() {
  $('workspace').replaceChildren(h('ul', { id: 'datasets' }, project.spectra.map(s => h('li', {}, `${s.name}: ${s.rows.length} rows`))));
}

async function quit() {
  try {
    const r = await fetch('/quit', { method: 'POST', headers: { 'X-KPA-Quit': '1' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    document.body.replaceChildren(h('main', { class: 'stopped' }, h('h1', {}, 'KPA Electrochemistry has stopped'), h('p', {}, 'You can close this tab.')));
  } catch (e) { setStatus(`Could not stop the app: ${e.message}. Close its console window instead.`, 'error'); }
}

const fileInput = h('input', { type: 'file', id: 'file-input', multiple: true, hidden: true, accept: '.mpt,.csv,.txt,.tsv,.dat', onchange: async e => { const f = [...e.target.files]; e.target.value = ''; await pickFiles(f); } });
const button = (id, label, onclick, cls) => h('button', { type: 'button', id, onclick, class: cls }, label);
$('toolbar').append(fileInput, button('import', 'Import files…', () => fileInput.click(), 'primary'), button('paste', 'Paste data…', paste), button('demo', 'Load demo', loadDemo),
  h('span', { class: 'gap' }), button('quit', 'Quit', quit));
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files.length && !document.querySelector('dialog[open]')) pickFiles([...e.dataTransfer.files]); });
$('workspace').replaceChildren(h('p', { class: 'empty' }, 'Import EC-Lab .mpt or CSV/TXT files (or drop them here), paste cells, or load the demo.'));
setStatus('Ready. Everything stays on this computer.');
