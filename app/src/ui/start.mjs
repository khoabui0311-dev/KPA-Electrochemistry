// The home screen: open files, find a technique by the question it answers, or take up work that was left unsaved.
// Also what a technique shows while it holds no data.
import { h } from '../dom.mjs';
import { icon } from './icons.mjs';

export const when = at => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
/* per technique: a short name for the rail, the question it answers, what it gives */
export const ABOUT = {
  eis: { short: 'EIS', name: 'Impedance (EIS)', asks: 'How well does my membrane conduct?', gives: ['Resistance and conductivity', 'Circuit fit', 'Activation energy (Arrhenius, VTF)', 'Oven programs'] },
  cv: { short: 'CV', name: 'Cyclic voltammetry', asks: 'Surface or diffusion? How fast is the reaction?', gives: ['Peaks and area', 'Dunn and Trasatti', 'D, k⁰ and b-value', 'Capacitance'] },
  gcd: { short: 'Charge', name: 'Charge–discharge', asks: 'How much does my cell store, and for how long?', gives: ['Capacity, capacitance, ESR', 'C-rate and utilization', 'Ragone plot', 'Cycle life'] },
  cat: { short: 'Catalysis', name: 'Electrocatalysis', asks: 'How active and stable is my catalyst?', gives: ['Overpotential and Tafel slope', 'C_dl and ECSA', 'Stability', 'Faradaic efficiency'] },
  ely: { short: 'Electrolyzer', name: 'Electrolyzer', asks: 'Where does my cell lose voltage and energy?', gives: ['Loss breakdown', 'Efficiency and kWh/kg', 'Durability'] },
  rfb: { short: 'Flow cell', name: 'Flow battery', asks: 'How efficient is my flow cell, and what fades?', gives: ['CE, VE, EE and utilization', 'Polarization and ASR', 'OCV and crossover'] },
  film: { short: 'Film σ', name: 'Film conductivity', asks: 'How well does my film conduct electrons?', gives: ['4-band method (PEDOT:PSS films)', 'Sheet resistance', 'Conductivity in S/cm'] },
  piezo: { short: 'Piezoionic', name: 'Piezoionic', asks: 'What voltage does pressing the gel give?', gives: ['Rise and decay times', 'Sensitivity', 'Lock-in', 'Interface kinetics'] },
  sim: { short: 'Simulate', name: 'Piezoionic simulation', asks: 'What would a model of my gel predict?', gives: ['Voltage in 1D, 2D, 3D', 'Field maps', 'Fit to a recording'] },
};
const FORMATS = 'EC-Lab .mpr and .mpt, Gamry .dta, CSV or text, Excel .xlsx.';
const button = (id, label, onclick, cls, extra = {}) => h('button', { type: 'button', id, class: cls, onclick, ...extra }, label);

export function homeScreen({ offers, busy, counts }, act) {
  return h('div', { class: 'home', id: 'start' },
    offers.length > 0 && h('section', { class: 'tile left-behind', id: 'left-behind', 'aria-label': 'Unsaved work' }, h('h2', {}, 'Unsaved work was found'), h('p', {}, 'The app was closed before this was known to be saved. The copy is on this computer only.'),
      h('ul', {}, offers.map(o => h('li', { 'data-copy': o.id }, h('span', {}, h('strong', {}, o.name), h('small', {}, `${when(o.at)} · ${o.about}`), o.asked && h('small', {}, `Sent to the download folder as ${o.asked.file}. Open that file, or delete this copy when the file is there.`)), h('button', { type: 'button', class: 'primary', disabled: busy, onclick: () => act.restore(o) }, 'Restore'), h('button', { type: 'button', disabled: busy, 'aria-label': `Delete the copy of ${o.name}`, onclick: () => act.drop(o) }, 'Delete…'))))),
    h('section', { class: 'tile hero' }, h('div', {}, h('h1', {}, 'Open your measurements'), h('p', {}, 'Drop files anywhere in this window. Each file is opened in the technique it belongs to.'), h('p', { class: 'help' }, FORMATS)),
      h('div', { class: 'actions' }, button('start-import', 'Choose files…', act.choose, 'primary big'), button('start-open', 'Open a saved project…', act.open), button('start-paste', 'Paste cells…', act.paste))),
    h('h2', { class: 'home-head' }, 'What do you want to find out?'),
    h('div', { class: 'cards' }, Object.entries(ABOUT).map(([id, t]) => h('section', { class: 'tile tech-card', 'data-tech': id, 'aria-label': t.name },
      h('div', { class: 'card-head' }, icon(id, 26), h('h3', {}, t.name), counts[id] > 0 && h('span', { class: 'chip' }, `${counts[id]} in this project`)),
      h('p', { class: 'asks' }, t.asks), h('ul', {}, t.gives.map(g => h('li', {}, g))),
      h('div', { class: 'actions' }, button(`home-${id}`, 'Open', () => act.go(id), '', { 'aria-label': `Open ${t.name}` }), button(id === 'eis' ? 'start-demo' : `example-${id}`, 'Try an example', () => act.demo(id), 'quiet', { 'aria-label': `Try an example of ${t.name}` }))))),
    h('p', { class: 'help home-foot' }, 'Everything stays on this computer. Examples are calculated data, not measurements.'));
}
/* a technique without data. wants: the kinds of files it can use */
export function emptyState(id, wants, act) {
  const t = ABOUT[id];
  return h('section', { class: 'tile empty-tech', id: 'empty-tech' }, icon(id, 40), h('h2', {}, t.asks), h('p', {}, wants.length ? `Bring ${wants.join('; ')}.` : 'This technique needs no file.'),
    h('div', { class: 'actions' }, button('empty-import', 'Choose files…', act.choose, 'primary big'), button('empty-demo', 'Try an example', act.demo)),
    h('p', { class: 'help' }, `You can also drop files here. ${FORMATS}`), h('p', { class: 'help' }, `You get: ${t.gives.join(' · ')}`));
}
