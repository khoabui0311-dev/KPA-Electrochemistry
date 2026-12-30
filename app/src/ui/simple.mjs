// Which settings of a calculation stand in the form at once, and which are folded under "More settings" in the simple view.
// Only the place on the screen: the values, checks and messages of a folded setting are the same.
import { checkField } from '../suite/workflow.mjs';

/* a setting is shown at once when the user has to give it; these are shown as well, or folded although they are needed */
const SHOW = {
  'cv-dunn': ['cycle', 'rates'], 'cv-trasatti': ['pick'], 'cv-kinetics': ['n', 'A', 'C', 'L', 'rho', 'M', 'x'], 'cv-storage': ['mass', 'area', 'volume'],
  'gcd-rate': ['mass', 'area', 'volume', 'theory', 'capth', 'nth', 'Mth', 'mact', 'oneC'], 'gcd-cycling': ['mass', 'area', 'volume', 'ref'], 'cat-lsv': ['targets', 'tafel', 'irTo'], 'cat-stab': ['from'], 'ely-cell': ['target'], 'ely-dur': ['from'],
  'rfb-cycling': ['n', 'conc', 'volCls'], 'rfb-pol': ['lo', 'hi'], 'rfb-ocv': ['lo', 'hi'], 'rfb-pseudo': ['n', 'conc', 'volCls'], 'rfb-self': ['soc0', 'n', 'conc', 'volCls'],
  'pz-sync': ['loadFrom', 'from', 'thrL', 'ctl'], 'pz-events': ['loadFrom', 'Aload', 'L', 'cal', 'from', 'dx'], 'pz-whole': ['loadFrom', 'Aload', 'L', 'cal', 'from', 'dx'], 'sim-virtual': ['vary', 'vn', ...['rest', 'hold', 'ramp', 'level', 'kap', 'E', 'eta', 'dp', 'dm', 'c0', 'L', 'cdl', 'rp'].map(k => `v_x_${k}`), 'L', 'E', 'kap', 'levels', 'hold', 'rest'], 'pz-press': ['loadFrom', 'Aload', 'L', 'cal', 'from', 'thrL'], 'pz-raw': ['loadFrom', 'Aload', 'L', 'cal', 'from', 'thrL', 'rmodel', 'rsplit', 'rtau1', 'rtau2', 'train', 'apart'], 'pz-lockin': ['loadFrom', 'Aload', 'L', 'cal', 'f'], 'pz-align': ['known'],
};
const ALWAYS = ['grid', 'presets', 'note'];
const empty = v => v === undefined || v === null || v === '';
export function isMain(wf, f) {
  if (ALWAYS.includes(f.type) || SHOW[wf.id]?.includes(f.k)) return true;
  return !!f.req && empty(f.def);
}
/* the fields that are shown -> {main, more}, each with the headings that still have a field under them.
   A calculation whose settings are all folded, or that has only a few, is not split */
export function splitForm(wf, fields) {
  const parts = { main: [], more: [] }; let head = null, put = {};
  for (const f of fields) {
    if (f.type === 'head') { head = f; put = {}; continue; }
    const k = isMain(wf, f) ? 'main' : 'more';
    if (head && !put[k]) { parts[k].push(head); put[k] = true; }
    parts[k].push(f);
  }
  const n = parts.more.filter(f => f.k).length;
  return wf.id === 'pz-eis' || n < 2 ? { main: fields, more: [] } : parts;
}
/* one line about folded settings: what differs from the first values, by name. bad: one of them cannot be used */
export function saysOf(fields, form) {
  const list = fields.filter(f => f.k), first = f => f.def ?? (f.type === 'bool' ? false : ''), same = f => String(form[f.k] ?? '') === String(first(f));
  const changed = list.filter(f => !same(f)), say = f => { const v = form[f.k], o = (f.options || []).find(z => z[0] === v); return `${f.label}: ${o ? o[1] : v === true ? 'yes' : v === false ? 'no' : empty(v) ? 'empty' : `${v}${f.unit ? ` ${f.unit}` : ''}`}`; };
  return { text: changed.length ? `Changed: ${changed.map(say).join('; ')}` : `${list.length} at their usual values`, bad: list.some(f => checkField(f, form[f.k]).bad), changed: changed.length };
}
/* the words on the tab of a calculation, so that all of them fit on one line; the full name is the heading beside it */
const TAB = { 'cv-cycles': 'Peaks', 'cv-dunn': 'Dunn', 'cv-trasatti': 'Trasatti', 'cv-kinetics': 'Kinetics', 'cv-storage': 'Capacitance', 'gcd-rate': 'Capacity and ESR', 'gcd-cycling': 'Cycling', 'cat-lsv': 'LSV and Tafel', 'cat-cdl': 'C_dl and ECSA', 'cat-stab': 'Stability', 'ely-cell': 'Losses and efficiency', 'rfb-cycling': 'Cycling', 'rfb-pol': 'Polarization', 'rfb-ocv': 'OCV and Nernst', 'rfb-pseudo': 'Pseudo-OCV', 'rfb-self': 'Self-discharge',
  'film-4band': '4 bands', 'pz-events': 'Events', 'pz-whole': 'Whole recording', 'pz-lockin': 'Lock-in', 'pz-align': 'Align a log', 'pz-bv': 'Butler–Volmer', 'pz-cv': 'CV: D, k⁰', 'pz-eis': 'Impedance', 'pz-press': 'Presses', 'pz-raw': 'Raw OCV fit', 'pz-sync': 'Force and OCV', 'sim-run': 'Simulate', 'sim-mech': 'From displacement', 'sim-volt': 'Fit a voltage', 'sim-map': 'Field maps', 'sim-split': 'Parts', 'sim-score': 'Score', 'sim-conv': 'Mesh check', 'sim-virtual': 'Press a gel' };
export const tabName = wf => TAB[wf.id] || wf.title;
