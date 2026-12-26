// How this browser shows the app: simple or all settings, light or dark. Never saved with data and never part of a result.
import { h, fill } from '../dom.mjs';
import { icon } from './icons.mjs';

const read = (k, allowed, first) => { try { const v = localStorage.getItem(k); return allowed.includes(v) ? v : first; } catch { return first; } };
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* works without */ } };
let detail = read('kpa-detail', ['simple', 'advanced'], 'simple'), theme = read('kpa-theme', ['light', 'dark'], null);
export const isSimple = () => detail === 'simple';

/* opened: groups that the user opened, by id; they stay open over a redraw */
const opened = new Set();
/* settings that most calculations do not need. Simple: folded, with what they hold in one line, so that nothing works unseen.
   says: that line; open: something in there needs attention; advanced: they stand in the form like all others */
export function more(id, says, kids, { open = false } = {}) {
  const list = kids.flat(Infinity).filter(Boolean);
  if (!list.length) return null;
  if (!isSimple()) return h('div', { class: 'more-open' }, list);
  return h('details', { class: 'more', id, open: open || opened.has(id), ontoggle: e => { if (e.target.open) opened.add(id); else opened.delete(id); } }, h('summary', {}, 'More settings', says && h('small', {}, says)), list);
}
export function detailSwitch(render) {
  const box = h('div', { id: 'detail', class: 'segmented', role: 'group', 'aria-label': 'Settings shown' });
  const draw = () => fill(box, [['simple', 'Simple', 'Shows what a calculation needs; the rest is folded under "More settings"'], ['advanced', 'Advanced', 'Shows every setting']].map(([k, t, title]) => h('button', { type: 'button', id: `detail-${k}`, title, 'aria-pressed': String(detail === k), onclick: () => { detail = k; keep('kpa-detail', k); draw(); render(); document.getElementById(`detail-${k}`)?.focus(); } }, t)));
  draw(); return box;
}
const dark = () => (theme ? theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
const paint = () => { document.documentElement.dataset.theme = dark() ? 'dark' : 'light'; };
export function themeButton() {
  const b = h('button', { type: 'button', id: 'theme', class: 'quiet', title: 'Light or dark screen. Exported figures are always on white.', 'aria-label': 'Dark screen', onclick: () => { theme = dark() ? 'light' : 'dark'; keep('kpa-theme', theme); draw(); } }, icon('sun', 18));
  const draw = () => { paint(); b.setAttribute('aria-pressed', String(dark())); };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw); draw(); return b;
}
