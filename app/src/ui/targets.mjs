// Which datasets an action changes. Being open and being plotted say nothing about that: the user picks the targets by name,
// and sees how many there are and what is replaced, before anything is copied or calculated.
import { h, fill } from '../dom.mjs';

/* items: [{id, name, plotted, note}], note = what happens to this one. chosen: ids picked last time for the same
   action (shown again, never used unseen; the choice for one action says nothing about another).
   verb(n): text of the button. -> ids in the order of the list, or null */
export function chooseTargets({ title, about, items, chosen = [], verb }) {
  const back = document.activeElement?.id, on = new Set(items.filter(x => chosen.includes(x.id)).map(x => x.id));
  return new Promise(resolve => {
    const dlg = h('dialog', { class: 'targets', id: 'targets', 'aria-label': title });
    const close = v => { dlg.remove(); if (back) document.getElementById(back)?.focus({ preventScroll: true }); resolve(v); };
    const ok = h('button', { type: 'button', id: 'targets-ok', class: 'primary', onclick: () => close(items.filter(x => on.has(x.id)).map(x => x.id)) }), says = h('p', { class: 'meta', id: 'targets-count', role: 'status' });
    const boxes = items.map(x => h('input', { type: 'checkbox', 'data-target': x.id, checked: on.has(x.id), onchange: e => { if (e.target.checked) on.add(x.id); else on.delete(x.id); update(); } }));
    function update() { const n = on.size; boxes.forEach(b => { b.checked = on.has(b.dataset.target); }); ok.disabled = !n; ok.textContent = verb(n); says.textContent = `${n} of ${items.length} selected${n ? `: ${items.filter(x => on.has(x.id)).map(x => x.name).join(', ')}` : '. Nothing is selected for you.'}`; }
    const put = (id, label, which) => h('button', { type: 'button', class: 'mini', id, onclick: () => { on.clear(); items.filter(which).forEach(x => on.add(x.id)); update(); } }, label);
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    fill(dlg, h('h2', {}, title), about && h('p', { class: 'help' }, about),
      h('p', { class: 'line' }, 'Select ', put('targets-all', 'All', () => true), put('targets-plotted', 'Plotted ones', x => x.plotted), put('targets-none', 'None', () => false)),
      h('ul', { class: 'target-list' }, items.map((x, i) => h('li', {}, h('label', {}, boxes[i], h('span', {}, x.name), h('small', {}, [x.plotted ? 'plotted' : 'not plotted', x.note].filter(Boolean).join(' · ')))))),
      says, h('div', { class: 'buttons' }, h('button', { type: 'button', id: 'targets-cancel', onclick: () => close(null) }, 'Cancel'), ok));
    update(); document.body.append(dlg); dlg.showModal();
  });
}
/* shown in the plots or not; a checkbox is only used for the input of a calculation */
export const plotToggle = (id, name, on, set) => h('button', { type: 'button', id: `eye-${id}`, class: 'eye', 'aria-pressed': String(on), 'aria-label': `Plot ${name}`, title: on ? 'Shown in the plots. Press to hide it; this changes no calculation.' : 'Hidden in the plots. Press to show it; this changes no calculation.', onclick: () => set(!on) }, on ? '◉' : '○');
