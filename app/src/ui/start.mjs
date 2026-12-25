// The first screen of an empty project: what can be done now, and work that was left unsaved.
import { h } from '../dom.mjs';

export const when = at => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
export function startScreen({ offers, busy }, act) {
  const b = (id, label, fn, cls) => h('button', { type: 'button', id, class: cls, onclick: fn }, label);
  return h('div', { class: 'start', id: 'start' },
    offers.length > 0 && h('section', { class: 'card left-behind', id: 'left-behind', 'aria-label': 'Unsaved work' }, h('h2', {}, 'Unsaved work was found'), h('p', {}, 'The app was closed before this was saved. The copy is on this computer only.'),
      h('ul', {}, offers.map(o => h('li', { 'data-copy': o.id }, h('span', {}, h('strong', {}, o.name), h('small', {}, `${when(o.at)} · ${o.about}`)), h('button', { type: 'button', class: 'primary', disabled: busy, onclick: () => act.restore(o) }, 'Restore'), h('button', { type: 'button', disabled: busy, 'aria-label': `Delete the copy of ${o.name}`, onclick: () => act.drop(o) }, 'Delete…'))))),
    h('section', { class: 'card' }, h('h1', {}, 'Open your measurements'), h('p', {}, 'Drop files anywhere in this window, or choose them. If a file belongs to another technique, the app offers to open it there.'),
      h('p', { class: 'actions' }, b('start-import', 'Choose files…', act.choose, 'primary'), b('start-open', 'Open a saved project…', act.open), b('start-paste', 'Paste cells…', act.paste), b('start-demo', 'Try the demo', act.demo)),
      h('p', { class: 'help' }, 'EC-Lab .mpt, Gamry .dta, CSV or text, Excel .xlsx. For an EC-Lab .mpr file, use "Export as text" in EC-Lab first.')),
    h('p', { class: 'help steps' }, 'Then: check the columns, calculate, compare the results, save the project.'));
}
