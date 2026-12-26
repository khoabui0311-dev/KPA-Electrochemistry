// Small DOM helpers. Text always goes in as text nodes, never as HTML: file names and cells are untrusted input.
const SVG = 'http://www.w3.org/2000/svg';

const clean = kids => kids.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false);
/* replace the content of an element; null, undefined and false are skipped */
export const fill = (el, ...kids) => el.replaceChildren(...clean(kids));

function build(el, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...clean(kids));
  return el;
}
export const h = (tag, attrs, ...kids) => {
  const { value, ...rest } = attrs || {};
  const el = build(document.createElement(tag), rest, kids);
  if (value !== undefined && value !== null) el.value = value;      // after the options of a <select> exist
  return el;
};
export const s = (tag, attrs, ...kids) => build(document.createElementNS(SVG, tag), attrs, kids);

export function setStatus(text, kind = 'info') {
  const el = document.getElementById('status');
  el.textContent = text;
  el.className = kind;
}

/* Ask a question in a dialog; resolves with the value of the chosen button, or null when cancelled (Escape). */
export function ask(title, text, buttons) {
  return new Promise(resolve => {
    const dlg = h('dialog', { class: 'ask', 'aria-label': title }, h('h2', {}, title), [].concat(text).map(t => h('p', {}, t)),
      h('div', { class: 'buttons' }, buttons.map(b => h('button', { type: 'button', class: b.primary ? 'primary' : '', onclick: () => { done(b.value); } }, b.label))));
    const done = v => { dlg.remove(); resolve(v); };
    dlg.addEventListener('cancel', e => { e.preventDefault(); done(null); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/* Leaving a field by clicking a button fires `change` between pointerdown and click. Redrawing at that moment would
   replace the button and lose the click, so a redraw after an edit waits until the click has been delivered. */
let down = false;
const waiting = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { down = true; }, true);
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, () => { down = false; setTimeout(() => { const list = [...waiting]; waiting.clear(); list.forEach(fn => fn()); }); }, true);
}
export const afterPointer = fn => { if (down) waiting.add(fn); else setTimeout(fn); };   // later: Tab has then moved the focus

/* run a redraw and put the focus back on the element with the same id, its text selected as Tab does */
export function keepFocus(draw) {
  const was = document.activeElement?.id;
  draw();
  const el = was && document.getElementById(was);
  if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (el.matches('input:not([type=checkbox])')) el.select(); }
}
