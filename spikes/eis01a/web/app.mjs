import { loadWorkbook, selectDataset, activeDataset, selectRow, changeTab } from './state.mjs';
const $ = id => document.getElementById(id);
const tabs = Array.from(document.querySelectorAll('[data-tab]'));
let state = null;
let busy = false;
let currentTab = 'workbook';
const number = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 9, useGrouping: false });
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function empty(title, detail) {
  const block = el('div', undefined, 'empty');
  block.append(el('h3', title), el('p', detail));
  $('panel').replaceChildren(block);
}
function heading(title, description) {
  const wrapper = el('div', undefined, 'panel-heading');
  const text = el('div');
  text.append(el('h3', title), el('p', description));
  wrapper.append(text);
  return wrapper;
}
function renderWorkbook(d) {
  const wrap = el('div', undefined, 'table-wrap');
  const table = el('table');
  table.setAttribute('aria-label', 'Canonical impedance rows, read-only');
  const head = el('thead'); const hrow = el('tr');
  for (const label of ['Row ID', 'f (Hz)', "Z′ (Ω)", "Z″ (Ω)"]) {
    const th = el('th', label); th.scope = 'col'; hrow.append(th);
  }
  head.append(hrow); const body = el('tbody');
  for (const r of d.rows) {
    const selected = state.selected?.datasetId === d.id && state.selected?.rowId === r.row_id;
    const row = el('tr'); row.dataset.selected = String(selected); row.dataset.rowId = r.row_id;
    const pickCell = el('td'); const pick = el('button', r.row_id, 'row-pick');
    pick.type = 'button'; pick.setAttribute('aria-pressed', String(selected));
    pick.setAttribute('aria-label', `Select source row ${r.row_id}`);
    pick.addEventListener('click', () => { state = selectRow(state, r.row_id); render(); Array.from($('panel').querySelectorAll('tr[data-row-id]')).find(e => e.dataset.rowId === r.row_id)?.querySelector('button').focus(); });
    pickCell.append(pick); row.append(pickCell);
    for (const k of ['f_Hz','Z_re_ohm','Z_im_ohm']) row.append(el('td', number.format(r[k])));
    body.append(row);
  }
  table.append(head,body);wrap.append(table);
  const foot = el('div', state.selected ? `Selected source row: ${state.selected.rowId} · view selection only` : 'Acquisition order preserved · select a row by ID', 'tablefoot');
  $('panel').replaceChildren(heading('Impedance spectrum', `${d.rows.length} source rows · canonical Hz and Ω`),wrap,foot);
}
function renderGraph(d) {
  if (!d.preview) return empty('No static preview for this sample', 'The shared interactive graph renderer is not connected. Inspect the workbook instead.');
  const img = el('img', undefined, 'graph-img');
  img.src = d.preview; img.alt = 'Static synthetic F05 preview: Nyquist semicircle with −Im Z ordinate; Bode impedance magnitude and signed phase versus frequency.';
  $('panel').replaceChildren(heading('Nyquist & Bode', 'Synthetic F05 · pre-rendered chart'),img,el('div','Static reference only. Interactive graph linking, axis editing, zoom and export await the approved Library renderer.', 'graph-note'));
}
function render() {
  for (const tab of tabs) tab.dataset.tab === currentTab ? tab.setAttribute('aria-current','page') : tab.removeAttribute('aria-current');
  $('plot').disabled = !state;
  $('sample-tag').hidden = !state;
  if (!state) {
    $('dataset-name').textContent = 'Quick analysis';
    $('datasets').replaceChildren(el('p','Load the synthetic sample to begin.','muted'));
    empty('No sample loaded','Inspect a known synthetic EIS spectrum without importing experimental data.');
    return;
  }
  const d = activeDataset(state);
  $('dataset-name').textContent = d.name;
  const buttons = state.datasets.map(ds => {
    const button = el('button', ds.name, 'dataset'); button.type = 'button'; button.dataset.id = ds.id;
    button.setAttribute('aria-pressed', String(ds.id === d.id));button.append(el('small', `${ds.id} · ${ds.rows.length} rows`));
    button.addEventListener('click', () => { state = selectDataset(state,ds.id); render(); Array.from($('datasets').querySelectorAll('button')).find(b => b.dataset.id === ds.id)?.focus(); });
    return button;
  });
  $('datasets').replaceChildren(...buttons);
  $('notice').textContent = `${d.rows.length} canonical rows · ${d.id} · original fixture unchanged`;
  if (currentTab === 'workbook') renderWorkbook(d);
  else if (currentTab === 'graph') renderGraph(d);
  else if (currentTab === 'analysis') empty('Analysis is not connected','Circuit fitting and conductivity require independently approved scientific methods. No fit has been run.');
  else empty('No analysis results','Immutable results will appear after an explicitly run, validated analysis.');
}
function go(tab) {
  currentTab = tab; if (state) state = changeTab(state,tab); render();
}
for (const tab of tabs) tab.addEventListener('click', () => go(tab.dataset.tab));
$('plot').addEventListener('click', () => go('graph'));
$('load').addEventListener('click', async () => {
  if (busy) return;
  busy = true; $('load').disabled = true; $('notice').textContent = 'Loading pinned synthetic fixture…';
  try {
    const response = await fetch('/api/mock-workbook', {cache:'no-store'});
    if (!response.ok) throw new Error('Sample unavailable');
    state = loadWorkbook(await response.json()); currentTab = 'workbook'; render();
    $('status').textContent = 'Loaded read-only synthetic fixture · no production analysis';
  } catch (e) {
    state = null; currentTab = 'workbook'; render();
    $('notice').textContent = 'Could not load the pinned synthetic fixture. Check the local server and retry.';
    $('status').textContent = 'Sample not loaded';
  } finally { busy = false; $('load').disabled = false; }
});
render();
