// The three columns of the workspace: both sides can be closed and resized, or closed together to give the plots the screen.
// This is a setting of this browser, not of the project: nothing here is saved with data.
import { h } from '../dom.mjs';

const KEY = 'kpa-layout', LIMITS = { side: [150, 520], panel: [230, 720] }, FIRST = { side: 240, panel: 330, sideOpen: true, panelOpen: true, focus: false, large: false, split: 0 };
let s = { ...FIRST };
try { const o = JSON.parse(localStorage.getItem(KEY)); for (const k of Object.keys(FIRST)) if (typeof o?.[k] === typeof FIRST[k]) s[k] = o[k]; } catch { /* first start, or storage is off */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* works without */ } };
const clamp = (k, v) => Math.round(Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v)));
let ws = null, focusButton = null;
// the large view of the circuit fit covers the sides while it is shown; opening one there does not change the setting
let over = false, peek = { side: false, panel: false }, middle = null;
const open = k => (over ? peek[k] : !s.focus && s[`${k}Open`]), grips = {};

function apply() {
  if (!ws) return;
  // on a small or enlarged screen the sides give way before the plots do
  ws.style.setProperty('--side', open('side') ? `min(${s.side}px, 24vw)` : '0px'); ws.style.setProperty('--panel', open('panel') ? `min(${s.panel}px, 35vw)` : '0px');
  for (const k of ['side', 'panel']) {
    ws.classList.toggle(`no-${k}`, !open(k));
    for (const g of grips[k] || []) { g.bar.setAttribute('aria-valuenow', s[k]); g.bar.tabIndex = open(k) ? 0 : -1; g.button.textContent = (k === 'side') === open(k) ? '‹' : '›'; g.button.setAttribute('aria-expanded', String(open(k))); g.button.title = `${open(k) ? 'Close' : 'Open'} ${g.what}`; g.button.setAttribute('aria-label', g.button.title); }
  }
  focusButton?.setAttribute('aria-pressed', String(over ? !peek.side && !peek.panel : s.focus));
}
const change = o => { Object.assign(s, o); keep(); apply(); };
function toggle(k) { if (over) { peek[k] = !peek[k]; apply(); } else if (s.focus) change({ focus: false, sideOpen: k === 'side', panelOpen: k === 'panel' }); else change({ [`${k}Open`]: !s[`${k}Open`] }); }

function grip(k, what) {
  const sign = k === 'side' ? 1 : -1, id = k === 'side' ? 'side' : 'panel';
  const bar = h('div', { class: 'grip-bar', role: 'separator', tabindex: 0, 'aria-orientation': 'vertical', 'aria-label': `Width of ${what}`, 'aria-controls': id, 'aria-valuemin': LIMITS[k][0], 'aria-valuemax': LIMITS[k][1], title: 'Drag, or use the arrow keys. Double-click: first width.' });
  const button = h('button', { type: 'button', class: 'grip-button', id: `toggle-${k}`, 'aria-controls': id, onclick: () => toggle(k) });
  let from = null;
  const width = () => ws.querySelector(`#${id}`).getBoundingClientRect().width;
  bar.addEventListener('pointerdown', e => { if (e.button || !open(k)) return; from = { x: e.clientX, w: width() }; bar.setPointerCapture(e.pointerId); e.preventDefault(); });
  bar.addEventListener('pointermove', e => { if (from) { s[k] = clamp(k, from.w + sign * (e.clientX - from.x)); apply(); } });
  for (const t of ['pointerup', 'pointercancel']) bar.addEventListener(t, () => { if (from) { from = null; keep(); } });
  bar.addEventListener('dblclick', () => change({ [k]: FIRST[k] }));
  bar.addEventListener('keydown', e => { const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (d) { e.preventDefault(); change({ [k]: clamp(k, width() + sign * d) }); } });
  (grips[k] ||= []).push({ bar, button, what });
  return h('div', { class: `grip grip-${k}` }, button, bar);
}
/* the children of the workspace: side, grip, center, grip, panel */
export function columns(side, center, panel) { return [side, grip('side', 'the list of datasets'), center, grip('panel', 'the settings'), panel]; }
export function showSettings() { if (over) { peek.panel = true; apply(); } else if (!open('panel')) change(s.focus ? { focus: false, sideOpen: false, panelOpen: true } : { panelOpen: true }); }
/* the large view of the circuit fit: plots and residuals on the left, circuit and result on the right, the border can be moved.
   on(): is it switched on in this browser; show(shown): called at every redraw */
export const largeFit = {
  on: () => s.large,
  set(v) { change({ large: v }); },
  bar(center) {
    middle = center; let from = null;
    const part = () => { const c = center.getBoundingClientRect(), b = bar.getBoundingClientRect(); return 100 * (b.left - c.left) / Math.max(1, c.width - b.width); }, to = v => { s.split = Math.round(10 * Math.min(75, Math.max(25, v))) / 10; largeFit.size(); };
    const bar = h('div', { class: 'grip-bar', id: 'fit-split', role: 'separator', tabindex: 0, 'aria-orientation': 'vertical', 'aria-label': 'Width of the plots beside the circuit', 'aria-valuemin': 25, 'aria-valuemax': 75, title: 'Drag, or use the arrow keys. Double-click: first width.' });
    bar.addEventListener('pointerdown', e => { if (e.button) return; from = { x: e.clientX, v: part() }; bar.setPointerCapture(e.pointerId); e.preventDefault(); });
    bar.addEventListener('pointermove', e => { if (from) to(from.v + 100 * (e.clientX - from.x) / Math.max(1, center.clientWidth)); });
    for (const t of ['pointerup', 'pointercancel']) bar.addEventListener(t, () => { if (from) { from = null; keep(); } });
    bar.addEventListener('dblclick', () => { s.split = 0; keep(); largeFit.size(); });
    bar.addEventListener('keydown', e => { const d = { ArrowLeft: -2.5, ArrowRight: 2.5 }[e.key]; if (d) { e.preventDefault(); to(part() + d); keep(); } });
    largeFit.now = () => bar.setAttribute('aria-valuenow', Math.round(part()));
    return h('div', { class: 'grip grip-fit' }, bar);
  },
  size() { middle.style.gridTemplateColumns = over ? (s.split ? `minmax(0, ${s.split}fr) 14px minmax(0, ${100 - s.split}fr)` : 'minmax(300px, 1fr) 14px minmax(0, 620px)') : ''; if (over) largeFit.now(); },
  show(shown) { if (shown !== over) { over = shown; peek = { side: false, panel: false }; middle.classList.toggle('fit-large', shown); apply(); largeFit.size(); } },
};
/* a control that gets the focus by Tab must not end up under a bar that stays in place: keep the height of these bars free */
function clearOfBars() {
  const tall = (box, which) => Math.max(0, ...[...box.querySelectorAll(which)].map(e => e.offsetHeight));
  for (const [id, above, below] of [['center', '#tabs, #tab-pick-box', '#tabs'], ['panel', null, '.run']]) { const box = ws.querySelector(`#${id}`); if (!box) continue; box.style.scrollPaddingTop = `${above ? tall(box, above) + 4 : 4}px`; box.style.scrollPaddingBottom = `${tall(box, below) + 4}px`; }
  for (const wrap of ws.querySelectorAll('.table-wrap, .sheet')) if (wrap.querySelector('td input, td select')) { wrap.style.scrollPaddingTop = `${tall(wrap, over ? 'thead, .fit-actions' : 'thead') + 4}px`; if (over) wrap.style.scrollPaddingBottom = `${tall(wrap, '.fit-actions') + 4}px`; }
}
export function startLayout(workspace) {
  ws = workspace;
  // measured at the key press: the bars change with the text in them, the width and the zoom of the browser
  document.addEventListener('keydown', e => { if (e.key === 'Tab') clearOfBars(); }, true);
  focusButton = h('button', { type: 'button', id: 'focus-plots', title: 'Close both sides, or open them again. Settings, zoom and data stay as they are.', onclick: () => { if (over) { const some = peek.side || peek.panel; peek = { side: !some, panel: !some }; return apply(); } change(s.focus ? { focus: false, sideOpen: true, panelOpen: true } : { focus: true }); } }, 'Focus plots');
  apply();
  return focusButton;
}
