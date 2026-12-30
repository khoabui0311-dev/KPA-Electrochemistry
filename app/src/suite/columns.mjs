// Reading a table (CV, charge-discharge, polarization, recordings…) from the original bytes, with the line splitting and
// number rules of the EIS importer. A mapping says which column is what and in which unit; every line keeps its number and,
// when it cannot be used, the reason. Unit words are read from the header; a missing or contradicting unit is asked for.
import { linesOf, readRecord, readTable, isMpt, declaredHeader, looksNumeric, decimalOf as decimalIn, numberOf, toNumber, badReason, DELIMITERS } from '../importer.mjs';
import { sheetChecks, sheetLabel, isSheetTick, bare, bareText } from '../io/cells.mjs';
import { Dunn } from '../../lib/kpa_cv.mjs';
import { Instr } from '../../lib/kpa_instrument_io.mjs';

/* quantity -> {unit: [factor to the working unit, pattern after normalising the text, basis]} */
export const UNITS = {
  time: { s: [1, /^(s|sec|secs|second|seconds)$/i], ms: [1e-3, /^(ms|msec)$/], 'µs': [1e-6, /^us$/], min: [60, /^(min|mins|minutes?)$/i], h: [3600, /^(h|hr|hrs|hours?)$/i], d: [86400, /^(d|days?)$/i] },
  volt: { V: [1, /^(V|volts?)$/i], mV: [1e-3, /^mV$/i], 'µV': [1e-6, /^uV$/i] },
  current: { A: [1, /^(A|amps?|amperes?)$/, 'A'], mA: [1e-3, /^mA$/, 'A'], 'µA': [1e-6, /^uA$/, 'A'], nA: [1e-9, /^nA$/, 'A'],
    'A/cm²': [1, /^A\/cm2$/, 'A/cm²'], 'mA/cm²': [1e-3, /^mA\/cm2$/, 'A/cm²'], 'µA/cm²': [1e-6, /^uA\/cm2$/, 'A/cm²'], 'A/m²': [1e-4, /^A\/m2$/, 'A/cm²'], 'A/g': [1, /^A\/g$/, 'A/g'], 'mA/g': [1e-3, /^mA\/g$/, 'A/g'] },
  // basis = the load role of KPA-PIEZO-01: P kPa, F N, S %, D µm, A V
  load: { kPa: [1, /^kPa$/, 'P'], Pa: [1e-3, /^Pa$/, 'P'], MPa: [1e3, /^MPa$/, 'P'], N: [1, /^N$/, 'F'], mN: [1e-3, /^mN$/, 'F'], kN: [1e3, /^kN$/, 'F'], '% strain': [1, /^%$/, 'S'], 'strain (fraction)': [100, /^(mm\/mm|m\/m)$/, 'S'],
    'µm': [1, /^um$/, 'D'], mm: [1e3, /^mm$/, 'D'], 'V (analog channel)': [1, /^V$/, 'A'], 'mV (analog channel)': [1e-3, /^mV$/, 'A'] },
  length: { 'µm': [1e-6, /^um$/], mm: [1e-3, /^mm$/], nm: [1e-9, /^nm$/], m: [1, /^m$/] },
  soc: { '%': [0.01, /^%$/], 'fraction (0–1)': [1, /^(-|1|fraction)$/] },
  count: { '': [1, /^$/] },
};
const role = (q, label, need, re, extra) => ({ q, label, need, re, ...extra });
const T = role('time', 'Time', true, /^(elapsed ?|test ?|total ?)?(time|t)$|^zeit$|^temps$/i), CYC = role('count', 'Cycle number', false, /^cycle([ _](number|index|id|no\.?))?$/i);
const E = label => role('volt', label, true, /^(<?e(we|cell)?>?|ewe-ece|u|v|potential|voltage|cell ?voltage|we ?potential|we\(1\)\.potential|ecell|vf|potential applied)$/i, { flip: true });
const I = need => role('current', 'Current', need, /^(<i>|i|j|im|current|current ?density|control|we\(1\)\.current)$/i, { flip: true });
const MOVED = (need, label = 'Displacement') => role('length', label, need, /^(displacement( beside the load)?|extension|position|settlement|u)$/i, { flip: true });
const LOAD = need => role('load', 'Load', need, /^(applied ?)?(stress|pressure|force|load|strain|compression|displacement|analog.*|q)$/i, { flip: true });
export const KINDS = {
  cv: { name: 'Cyclic voltammogram', roles: { E: E('Potential'), I: I(true), cycle: CYC }, meta: ['rate'] },
  gcd: { name: 'Charge–discharge (time, voltage)', roles: { t: T, V: E('Voltage'), I: I(false), cycle: CYC }, meta: ['current'] },
  film: { name: 'Voltage and current of a film (4 bands)', roles: { t: { ...T, need: false }, V: E('Voltage between the inner bands'), I: I(true) }, meta: ['filmL', 'filmW', 'filmD'] },
  iv: { name: 'Polarization curve / LSV (current, voltage)', roles: { E: E('Potential or cell voltage'), I: I(true) }, meta: ['area', 'soc', 'hfr', 'fe'] },
  timeE: { name: 'Voltage against time', roles: { t: T, y: E('Voltage or potential') }, meta: [] },
  timeI: { name: 'Current against time', roles: { t: T, y: I(true) }, meta: [] },
  ocv: { name: 'Open-circuit voltage against SOC', roles: { soc: role('soc', 'State of charge', true, /^(soc|state ?of ?charge)$/i), V: E('Open-circuit voltage') }, meta: [] },
  piezo: { name: 'Voltage recording under load', roles: { t: T, V: E('Voltage'), M: LOAD(false), sig: role('volt', 'Voltage uncertainty', false, /^(sigma|sd|std|uncertainty|error)( ?(of )?v(oltage)?)?$/i), u: MOVED(false, 'Displacement beside the load') }, meta: [] },
  load: { name: 'Separate load log', roles: { t: T, M: LOAD(true) }, meta: [] },
  disp: { name: 'Load and displacement against time', roles: { t: T, u: MOVED(true), M: LOAD(true) }, meta: [] },
};
export const WORKING = { time: 's', volt: 'V', length: 'm', soc: 'fraction', count: '' };

/* ---------- unit words ---------- */
const plain = u => String(u || '').replace(/[μµ]/g, 'u').replace(/[⁻−–]/g, '-').replace(/¹/g, '1').replace(/²/g, '2').replace(/\^/g, '').replace(/(?<!\s)\s+vs\.?.*$/i, '').replace(/[·⋅*]|\.(?=\D)/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/\s*\/?\s*cm-2$/, '/cm2').replace(/\s*\/?\s*m-2$/, '/m2').replace(/\s+g-1$/, '/g').replace(/\s+/g, '');
export function unitKey(q, text) { const p = plain(text); return p || q === 'count' ? Object.keys(UNITS[q]).find(k => UNITS[q][k][1].test(p)) ?? null : null; }
/* a header cell -> {name, unit text} */
export function splitHeader(cell) {
  const s = String(cell ?? '').trim();
  let m = s.match(/^(.*?)(?:(?<!\s)\s+)?[[(]([^[\]()]*)[\])]\s*$/) || s.match(/^([^/]+?)(?:(?<!\s)\s+)?\/\s*(.+)$/);
  if (m) return { name: m[1].replace(/_/g, ' ').trim(), unit: m[2].trim() };
  m = s.match(/^(.+?)(?:(?<=^.)|(?<![\s_]))[\s_]+([^\s_]+)$/);
  if (m && Object.keys(UNITS).some(q => q !== 'count' && q !== 'soc' && unitKey(q, m[2]))) return { name: m[1].replace(/_/g, ' ').trim(), unit: m[2] };
  return { name: s.replace(/_/g, ' '), unit: '' };
}
export function statedUnit(q, t, col) {
  const a = splitHeader(t.header[col]).unit, b = t.units?.[col] || '', ka = unitKey(q, a), kb = unitKey(q, b);
  return { key: ka && kb && ka !== kb ? null : ka || kb, text: ka && kb && ka !== kb ? `${a} / ${b}` : a || b };
}

/* ---------- table and first guess ---------- */
const table = (text, m) => {
  const t = readTable(text, m), r0 = t.records[0], look = m.sheet === undefined ? looksNumeric : c => looksNumeric(bare(c));
  if (!t.units && r0 && r0.cells.some(Boolean) && !r0.cells.some(look) && r0.cells.some(c => Object.keys(UNITS).some(q => q !== 'count' && unitKey(q, (m.sheet === undefined ? c : bare(c)).replace(/^[[(]|[\])]$/g, ''))))) { t.units = r0.cells.map(c => (m.sheet === undefined ? c : bare(c)).replace(/^[[(]|[\])]$/g, '')); r0.units = true; }
  return t;
};
/* sheet: the name of the worksheet when the text comes from a workbook; it stays in the mapping */
export function suggestLayout(text, sheet) {
  const lines = linesOf(sheet === undefined ? text : bareText(text)), own = sheet === undefined ? {} : { sheet };
  if (isMpt(lines)) { const n = declaredHeader(lines); if (n > 0 && n < lines.length) return { delimiter: '\t', headerLine: n, ...own }; }
  let best = null;
  const N = Math.min(lines.length, 400);
  for (const d of sheet === undefined ? Object.keys(DELIMITERS) : ['\t']) {
    let count = 0, first = -1;
    for (let i = 0; i < N; i++) { const c = readRecord(lines, i, d).cells; if (c.length >= 2 && c.filter(looksNumeric).length >= 2) { count++; if (first < 0) first = i; } }
    if (count && (!best || count > best.count)) best = { count, first, d };
  }
  if (!best) return { delimiter: sheet === undefined ? ',' : '\t', headerLine: null, ...own };
  // the column names: the nearest text line above the numbers with several cells (a line of units may stand between)
  // (CHI text files leave an empty line between the names and the numbers)
  let head = -1, from = best.first - 1;
  while (sheet === undefined && from > 0 && !lines[from].trim()) from--;
  for (let i = from; i >= Math.max(0, from - 2); i--) { const c = readRecord(lines, i, best.d).cells; if (c.length >= 2 && !c.some(looksNumeric)) head = i; else break; }
  return { delimiter: best.d, headerLine: head + 1, ...own };
}
export function suggestMapping(text, kind, layout = suggestLayout(text)) {
  const m = { v: 1, kind, ...layout, decimal: null, cols: {}, group: null, ack: [] };
  if (m.headerLine === null) return m;
  const t = table(text, m), used = new Set();
  // EC-Lab writes a status "error" (0 or 1) beside every point: never an uncertainty
  if (isMpt(linesOf(text))) t.header.forEach((c, i) => { if (c.trim() === 'error') used.add(i); });
  for (const [r, def] of Object.entries(KINDS[kind].roles)) {
    const hit = t.header.flatMap((c, i) => (!used.has(i) && def.re.test(splitHeader(c).name) ? [i] : []));
    // a measured current is preferred to a programmed one, as EC-Lab lists both
    // and a force or stress to a displacement beside it, which has a role of its own
    const best = hit.length > 1 && r === 'I' ? hit.filter(i => !/^control/i.test(t.header[i])) : hit.length > 1 && r === 'M' && KINDS[kind].roles.u ? hit.filter(i => !KINDS[kind].roles.u.re.test(splitHeader(t.header[i]).name)) : hit;
    m.cols[r] = best.length === 1 ? { col: best[0], unit: statedUnit(def.q, t, best[0]).key } : { col: null, unit: null };
    if (best.length === 1) used.add(best[0]);
  }
  m.decimal = decimalOf(t, m).decimal;
  return m;
}
const chosen = m => Object.entries(m.cols).filter(([, c]) => c.col !== null);
const decimalOf = (t, m) => { const c = chosen(m).map(([, x]) => x.col); if (m.sheet !== undefined && m.group && c.length) c.push(m.group.col); return decimalIn(t.records.flatMap(r => (c.length ? c.map(i => r.cells[i] ?? '') : r.cells)), m); };

/* the curve a row belongs to. A worksheet says the same value in several ways (10, a formula that gave 10, "10" as text): the
   value counts, not the way it is written; null: there is no value to use */
export const curveOf = (cell, m) => (m.sheet === undefined ? (cell ?? '').trim() : sheetLabel(cell, x => toNumber(x, m.decimal || '.')));
/* the distinct values of a column that separates several curves in one file */
export function groupsIn(text, m) { const t = table(text, m), used = chosen(m).map(([, c]) => c.col); if (m.group && m.sheet !== undefined) return [...new Set(t.records.filter(r => !r.units && used.some(c => r.cells[c])).map(r => curveOf(r.cells[m.group.col], m)))].filter(Boolean); return m.group ? [...new Set(t.records.filter(r => !r.units && r.cells.some(Boolean)).map(r => (r.cells[m.group.col] ?? '').trim()))].filter(Boolean) : []; }

/* ---------- apply a mapping ---------- */
/* -> {table, line[], reason[] (null: used), cols {role: Float64Array in the working unit, NaN where unusable}, basis {role},
       n {ok, bad, blank}, problems [{field, text}], confirms, warnings, ready,
       otherRows: a draft of the Excel import read other rows for this curve (see readStored in datasets.mjs)} */
export function readColumns(text, m) {
  const out = { table: null, line: [], reason: [], cols: {}, basis: {}, n: { ok: 0, bad: 0, blank: 0 }, problems: [], confirms: [], warnings: [], ready: false, otherRows: false };
  const need = (field, t) => out.problems.push({ field, text: t }), K = KINDS[m.kind];
  if (m.headerLine === null) { need('headerLine', 'No table was found. Enter the line with the column names (0 if there is none) and the separator.'); return out; }
  let t;
  try { t = out.table = table(text, m); } catch (e) { need('headerLine', e.message); return out; }
  out.warnings.push(...t.notes);
  const n = t.header.length, act = [];
  for (const [r, def] of Object.entries(K.roles)) {
    const c = m.cols[r];
    if (!c || c.col === null || !(c.col < n)) { if (def.need) need(r, `Choose the ${def.label.toLowerCase()} column.`); continue; }
    const said = statedUnit(def.q, t, c.col), u = UNITS[def.q][c.unit ?? ''];
    if (!u) { need(r, `Choose the unit of "${t.header[c.col]}"${said.text ? ` (the file says "${said.text}")` : ': the file does not say it'}.`); continue; }
    if (def.q !== 'count' && said.text && said.key !== c.unit) out.confirms.push({ id: `${r}:${c.col}:${c.unit}`, text: `The file says "${t.header[c.col]}"${t.units?.[c.col] ? ` (${t.units[c.col]})` : ''}, but you chose ${c.unit}.` });
    if (c.flip) out.warnings.push(`The sign of "${t.header[c.col]}" is reversed, as you chose.`);
    out.basis[r] = u[2] ?? null;
    act.push([r, c.col, u[0] * (c.flip ? -1 : 1), def]);
  }
  if (new Set(act.map(a => a[1])).size < act.length) need('columns', 'The same column is used twice.');
  if (m.decimal !== '.' && m.decimal !== ',') need('decimal', `${decimalOf(t, m).why || ''} Choose the decimal separator.`.trim());
  if (m.group && !(m.group.col < n)) need('group', 'The column that separates the curves does not exist.');
  if (m.sheet !== undefined) { const c = sheetChecks(t, act.map(a => a[1]), { sheet: m.sheet, ack: m.ack, label: m.group && m.group.col < n ? m.group.col : null }); out.confirms.push(...c.confirms); out.warnings.push(...c.warnings);
    // text cells 1.1 and 1.10 have one value but can be two names: put together only when the user says so
    if (m.group && m.group.col < n) {
      const by = new Map(); for (const r of t.records) { const cell = r.units ? '' : (r.cells[m.group.col] ?? '').trim(), l = curveOf(cell, m); if (l) (by.get(l) || by.set(l, new Set()).get(l)).add(/^=?'/.test(cell) ? bare(cell).trim() : l); }
      const twice = [...by.values()].filter(x => x.size > 1).map(x => [...x].join(' and '));
      if (twice.length) out.confirms.push({ id: `label:${m.group.col}`, text: `"${t.header[m.group.col]}" writes the same number in different ways (${twice.slice(0, 3).join('; ')}${twice.length > 3 ? '; …' : ''}). They are read as one curve. If they are different ones, cancel and give them different names in Excel, such as "run 1.10". Tick to read them as one.`, said: `labels read as one: ${twice.join('; ')}` });
    } }
  const ready = !out.problems.length, vals = act.map(() => []), lost = [];
  // a cell can hold any text, "-" too: whether curves are separated is never told by a label
  const split = m.sheet !== undefined && !!m.group, one = split && m.group.value !== undefined, marked = split && out.confirms.some(c => isSheetTick(c.id) && c.id.split(':')[1] === String(m.group.col));
  for (const r of t.records) {
    if (!r.cells.some(Boolean)) { out.n.blank++; continue; }
    if (r.units) continue;
    if (m.sheet === undefined) { if (m.group && m.group.value !== undefined && curveOf(r.cells[m.group.col], m) !== m.group.value) continue; }
    else if (act.length && act.every(a => !r.cells[a[1]])) { out.n.blank++; continue; }        // a note beside the table, or a longer table next to it
    const curve = split ? curveOf(r.cells[m.group.col], m) : null, mine = !one || curve === m.group.value;
    if (split && !curve) lost.push(r.line);
    if (one && (mine ? !marked && (r.cells[m.group.col] ?? '').trim() !== curve : curve === '-')) out.otherRows = true;
    if (!mine) continue;
    out.line.push(r.line);
    let why = r.cells.length < n ? 'missing_field' : r.cells.length > n ? 'extra_field' : split && !curve ? 'no_group' : null;
    const row = act.map(([, col, f, def]) => {
      if (why || !ready) return NaN;
      const cell = r.cells[col];
      if (cell === '') { why = 'missing_value'; return NaN; }
      const x = numberOf(cell, m);
      if (x.bad) { why = badReason(x.bad, 'nonfinite_value'); return NaN; }
      return def.q === 'count' ? x.v : x.v * f + 0;
    });
    // one unusable cell leaves the whole row out: a value is never paired with a guess
    row.forEach((v, k) => vals[k].push(why ? NaN : v));
    out.reason.push(why);
    if (why) out.n.bad++; else out.n.ok++;
  }
  act.forEach(([r], k) => { out.cols[r] = Float64Array.from(vals[k]); });
  if (ready) {
    if (lost.length && one) out.warnings.push(`${lost.length} row${lost.length > 1 ? 's' : ''} of the sheet ${lost.length > 1 ? 'have' : 'has'} no usable value in "${t.header[m.group.col]}" (line ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ', …' : ''}) and ${lost.length > 1 ? 'belong' : 'belongs'} to no dataset.`);
    if (!out.n.ok) need('rows', 'No row could be read with these settings.');
    if (out.n.bad) out.warnings.push(`${out.n.bad} row${out.n.bad > 1 ? 's' : ''} cannot be used (${lines(out, r => r)}). They stay in the table, marked, and are left out of plots and calculations.`);
    if (out.cols.t) { const back = out.line.filter((l, i) => i && out.cols.t[i] < out.cols.t[i - 1]); if (back.length) out.warnings.push(`The time goes back at line ${back.slice(0, 5).join(', ')}${back.length > 5 ? ', …' : ''}: several measurements in one file? Nothing is sorted; calculations that need increasing time will refuse it.`); }
  }
  out.confirms = out.confirms.map(c => ({ ...c, done: m.ack.includes(c.id) }));
  out.ready = !out.problems.length && out.confirms.every(c => c.done);
  return out;
}
const lines = (d, sel) => { const l = d.line.filter((_, i) => sel(d.reason[i])); return `line ${l.slice(0, 5).join(', ')}${l.length > 5 ? ', …' : ''}`; };

/* ---------- what the file itself says about the measurement; shown to the user, never applied unseen ---------- */
/* mV/s from the time column: the slope of the full sweeps. null when there is no such column with a unit, or when the sweeps
   differ by more than 2 % (several rates in one file). The potential that the instrument was told is preferred: it has no noise */
let lastRate = {};
export function measuredRate(text, t, m) {
  const key = JSON.stringify([m.delimiter, m.headerLine, m.sheet, m.decimal, m.cols.E]); if (lastRate.text === text && lastRate.key === key) return lastRate.v;
  const find = re => { const l = t.header.flatMap((c, i) => (re.test(splitHeader(c).name) ? [i] : [])); return l.length === 1 ? l[0] : null; };
  const unit = (q, c) => UNITS[q][statedUnit(q, t, c).key ?? '']?.[0], it = find(T.re), ctl = find(/^control$/i), told = ctl !== null && unit('volt', ctl), ie = told ? ctl : m.cols.E?.col ?? null;
  const ut = it === null ? null : unit('time', it), ue = told || UNITS.volt[m.cols.E?.unit ?? '']?.[0]; let v = null;
  if (ut && ue && ie !== null && (m.decimal === '.' || m.decimal === ',')) {
    const x = [], y = []; for (const r of t.records) { const a = r.units ? NaN : numberOf(r.cells[it] ?? '', m).v, b = r.units ? NaN : numberOf(r.cells[ie] ?? '', m).v; if (Number.isFinite(a) && Number.isFinite(b)) { x.push(a * ut); y.push(b * ue); } }
    const all = x.length > 20 && x.every((a, i) => !i || a >= x[i - 1]) ? Instr.sweepRates(x, y) : [], span = Math.max(0, ...all.map(q => q.span)), rates = all.filter(q => q.span > 0.9 * span && x[q.b] > x[q.a]).map(q => 1000 * q.span / (x[q.b] - x[q.a]));
    if (rates.length && span > 0 && Math.max(...rates) <= 1.02 * Math.min(...rates)) v = +(rates.reduce((a, b) => a + b, 0) / rates.length).toPrecision(3);
  }
  lastRate = { text, key, v }; return v;
}
export function statedMeta(name, text, m) {
  const out = {}, from = {}, t = m.headerLine === null ? null : table(text, m);
  if (m.kind === 'cv') {
    const pre = (t?.preamble || []).join('\n'), v = pre.match(/^dE\/dt\s+([\d.,]+)\s*$/m), u = pre.match(/^dE\/dt unit\s+(\S+)\s*$/m);
    if (v && u && /^m?V\/s$/.test(u[1])) { out.rate = String(+v[1].replace(',', '.') * (u[1] === 'V/s' ? 1000 : 1)); from.rate = 'from the file header'; }
    else { const own = m.sheet === undefined ? null : Dunn.findScanRate(m.sheet), r = own || Dunn.findScanRate(name); if (r) { out.rate = String(+r.toPrecision(6)); from.rate = own ? 'from the sheet name' : 'from the file name'; } }
    if (!out.rate && !m.group) { const v = t && measuredRate(text, t, m); if (v) { out.rate = String(v); from.rate = 'measured from the time column'; } }
  }
  const e = t && m.cols.E?.col !== null && m.cols.E ? `${t.header[m.cols.E.col]} ${t.units?.[m.cols.E.col] || ''}` : '';
  if (/\brhe\b/i.test(e)) { out.ref = 'rhe'; from.ref = 'from the column name'; } else if (/\b(she|nhe)\b/i.test(e)) { out.ref = 'she'; from.ref = 'from the column name'; }
  if (m.group && t) {
    const h = splitHeader(t.header[m.group.col]), val = m.group.value, num = val !== undefined && looksNumeric(val) ? +val.replace(',', '.') : null;
    const per = plain(h.unit).match(/^(m?)V\/?s(-1)?$/);
    if (m.kind === 'cv' && num > 0 && /rate/i.test(h.name) && per) { out.rate = String(num * (per[1] ? 1 : 1000)); from.rate = `from the column "${t.header[m.group.col]}"`; }
    if (m.kind === 'iv' && num !== null && /^soc|state of charge/i.test(h.name) && h.unit === '%') { out.soc = String(num); from.soc = `from the column "${t.header[m.group.col]}"`; }
  }
  return { meta: out, from };
}
