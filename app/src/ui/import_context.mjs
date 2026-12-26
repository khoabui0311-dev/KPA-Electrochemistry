// The first lines of every import dialog: into which technique, from which file and sheet, and how each column will be used.
import { h } from '../dom.mjs';

/* uses: [[quantity, column name or null, unit or null, remark, needs a unit]] */
export function importContext(id, { technique, file, sheet, uses }) {
  const miss = t => h('b', { class: 'need' }, t);
  return h('dl', { class: 'context', id }, h('dt', {}, 'Technique'), h('dd', {}, h('strong', {}, technique)), h('dt', {}, 'File'), h('dd', {}, file), sheet !== undefined && [h('dt', {}, 'Sheet'), h('dd', {}, sheet)],
    h('dt', {}, 'Used as'), h('dd', { class: 'uses' }, uses.map(([q, column, unit, remark, unitless]) => h('span', { class: 'use' }, `${q}: `, column === null ? miss('column not chosen') : [`"${column}"`, unitless ? null : [' in ', unit || miss('unit not chosen')], remark && `, ${remark}`]))));
}
