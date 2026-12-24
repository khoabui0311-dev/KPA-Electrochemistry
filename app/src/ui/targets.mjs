// Which datasets an action changes. Being open and being plotted say nothing about that: the user picks the targets by name,
// and sees how many there are and what is replaced, before anything is copied or calculated.
import { h, fill } from '../dom.mjs';

/* items: [{id, name, plotted, note}], note = what happens to this one. chosen: ids picked last time for the same
   action (shown again, never used unseen; the choice for one action says nothing about another).
   verb(n): text of the button. ways: {start, options: {id: {label, about, items}}}: the same samples seen in several ways, one
   of which the user picks; an item may carry lines [{k, ok, text}] (what it will give, and why not) and ready; tally(items) sums
   the chosen ones up. -> ids in the order of the list, with .way when there are ways; or null */
export function chooseTargets({ title, about, items, chosen = [], verb, ways = null, tally = null }) {
  let way = ways?.start; if (ways) ({ items, about } = ways.options[way]);
  const back = document.activeElement?.id, on = new Set(items.filter(x => chosen.includes(x.id)).map(x => x.id));
  return new Promise(resolve => {
    const dlg = h('dialog', { class: 'targets', id: 'targets', 'aria-label': title });
    const close = v => { dlg.remove(); if (back) document.getElementById(back)?.focus({ preventScroll: true }); resolve(v); };
    const ok = h('button', { type: 'button', id: 'targets-ok', class: 'primary', onclick: () => close(Object.assign(items.filter(x => on.has(x.id)).map(x => x.id), ways ? { way } : {})) }), says = h('p', { class: 'meta', id: 'targets-count', role: 'status' }), sums = h('p', { class: 'meta', id: 'targets-tally', role: 'status', hidden: !tally }), list = h('ul', { class: 'target-list' }), told = h('p', { class: 'help', id: 'targets-about' });
    let boxes = [];
    const draw = () => { boxes = items.map(x => h('input', { type: 'checkbox', 'data-target': x.id, checked: on.has(x.id), onchange: e => { if (e.target.checked) on.add(x.id); else on.delete(x.id); update(); } }));
      fill(told, about); told.hidden = !about;
      fill(list, items.map((x, i) => h('li', {}, h('label', {}, boxes[i], h('span', {}, x.name), h('small', {}, [x.plotted ? 'plotted' : 'not plotted', x.note].filter(Boolean).join(' · ')),
        x.lines && h('span', { class: 'foresee' }, x.lines.map(l => h('span', { class: l.ok ? '' : 'no' }, h('b', {}, `${l.k}: ${l.ok ? 'yes' : 'no'}`), ` ${l.text}`)))))));
    };
    function update() { const n = on.size; boxes.forEach(b => { b.checked = on.has(b.dataset.target); }); ok.disabled = !n; ok.textContent = verb(n); says.textContent = `${n} of ${items.length} selected${n ? `: ${items.filter(x => on.has(x.id)).map(x => x.name).join(', ')}` : '. Nothing is selected for you.'}`; if (tally) sums.textContent = n ? `Will be available. ${tally(items.filter(x => on.has(x.id)))}` : 'Select samples to see what they will give.'; }
    const put = (id, label, which) => h('button', { type: 'button', class: 'mini', id, onclick: () => { on.clear(); items.filter(which).forEach(x => on.add(x.id)); update(); } }, label);
    dlg.addEventListener('cancel', e => { e.preventDefault(); close(null); });
    fill(dlg, h('h2', {}, title),
      ways && h('fieldset', { class: 'ways' }, h('legend', {}, 'Resistance from'), Object.entries(ways.options).map(([k, o]) => h('label', { class: 'tick' }, h('input', { type: 'radio', name: 'targets-way', id: `targets-way-${k}`, checked: k === way, onchange: () => { way = k; ({ items, about } = ways.options[k]); draw(); update(); } }), o.label))),
      told,
      h('p', { class: 'line' }, 'Select ', put('targets-all', 'All', () => true), put('targets-plotted', 'Plotted ones', x => x.plotted), put('targets-none', 'None', () => false), tally && put('targets-ready', 'Those that will give σ', x => x.ready)),
      list, says, sums, h('div', { class: 'buttons' }, h('button', { type: 'button', id: 'targets-cancel', onclick: () => close(null) }, 'Cancel'), ok));
    draw(); update(); document.body.append(dlg); dlg.showModal();
  });
}
/* shown in the plots or not; a checkbox is only used for the input of a calculation */
export const plotToggle = (id, name, on, set) => h('button', { type: 'button', id: `eye-${id}`, class: 'eye', 'aria-pressed': String(on), 'aria-label': `Plot ${name}`, title: on ? 'Shown in the plots. Press to hide it; this changes no calculation.' : 'Hidden in the plots. Press to show it; this changes no calculation.', onclick: () => set(!on) }, on ? '◉' : '○');
