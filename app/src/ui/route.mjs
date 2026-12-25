// Which technique a file belongs to, as far as the file itself says so. Used only to ask: the user decides where it goes.
import { suggest, linesOf, isMpt } from '../importer.mjs';
import { suggestMapping, suggestLayout, KINDS } from '../suite/columns.mjs';
import { tech } from '../suite/registry.mjs';

const NAMED = [[/impedance/i, 'eis'], [/cyclic voltammetry/i, 'cv'], [/galvanostatic cycling|constant current.*cycling|charge.?discharge/i, 'gcd']];
/* 'eis', 'cv', 'gcd' or null when the file does not say it. Columns of an impedance count first, then the technique that
   EC-Lab writes in the header of its text files */
export function techniqueOf(text, sheet) {
  let s; try { s = suggest(text, sheet); } catch { return null; }
  if (s.re.col !== null && s.im.col !== null) return 'eis';
  const lines = linesOf(text);
  if (sheet !== undefined || !isMpt(lines)) return null;
  const head = lines.slice(0, 40).map(l => l.trim()), hit = NAMED.find(([re]) => head.some(l => l.length < 80 && !l.includes('\t') && re.test(l)));
  if (!hit || hit[1] === 'eis') return null;
  // the columns must be there too, so that the offer leads somewhere
  const m = suggestMapping(text, hit[1], suggestLayout(text));
  return Object.entries(KINDS[hit[1]].roles).every(([r, d]) => !d.need || m.cols[r]?.col != null) ? hit[1] : null;
}
/* can the open technique use it? A recording at constant current is also a voltage against time */
const USABLE = { eis: [], cv: ['cv'], gcd: ['gcd', 'timeE', 'piezo'] };
export const takes = (open, want) => want === null || open === want || USABLE[want].some(k => tech(open)?.kinds.includes(k));
/* files -> [{id, items}] by the technique they belong to; files that say nothing stay with the open one */
export function sortFiles(items, open, textOf) {
  const by = new Map();
  for (const it of items) {
    let want = null; try { want = techniqueOf(textOf(it), it.sheet); } catch { /* refused later, with its reason */ }
    const id = takes(open, want) ? open : want;
    by.set(id, [...(by.get(id) || []), it]);
  }
  return [...by].map(([id, list]) => ({ id, items: list }));
}
