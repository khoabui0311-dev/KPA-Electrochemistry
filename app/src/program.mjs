// Temperatures of spectra that were measured one after another while an oven went through its steps: when each spectrum was
// measured (from the file or typed), and the temperature at that time from the oven program or a temperature log. The
// program, the log and the finding of stable points are those of MEMBRANE-01; nothing is assumed about missing times.
import { Memb, Instr, ovenProgram } from '../lib/kpa_membrane.mjs';
import { originalCells } from './project.mjs';
import { readTable, linesOf, DELIMITERS } from './importer.mjs';

const fin = Number.isFinite;
/* seconds per unit of a time column, from its name ("time/s", "Time (min)", "t_h"); null when the name has no unit */
const UNITS = { ms: 1e-3, s: 1, sec: 1, secs: 1, second: 1, seconds: 1, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 };
export const timeUnit = head => UNITS[String(head ?? '').trim().toLowerCase().match(/[/([_\s,]\s*([a-z]+)\.?\s*[)\]]?$/)?.[1]] ?? null;

const firstRow = f => [...f.cells].find(([, c]) => c.some(v => fin(Instr.num(String(v ?? '')))))?.[0];
/* when each spectrum started: its first row in the time column, and the clock time at which the file says it was started.
   Without a time in the file only the spectrum at its beginning has the start of the file; the others are not known.
   -> Map id -> {abs (ms) or null, rel (s) or null, importId} */
export function spectrumTimes(project, list = project.spectra) {
  const files = new Map(), out = new Map();
  for (const x of list) {
    const imp = project.imports.find(i => i.id === x.importId), started = imp?.meta?.started ? Memb.dateOf(imp.meta.started) : NaN;
    if (!files.has(x.importId)) { let f = null; try { f = originalCells(project, x.importId); } catch { /* no times */ } files.set(x.importId, f); }
    const f = files.get(x.importId), k = f ? f.header.findIndex(q => Memb.roleOf(q) === 't') : -1, cell = k < 0 ? '' : String(f.cells.get(x.rows[0]?.line)?.[k] ?? '').trim();
    const date = Memb.dateOf(cell), clock = cell.includes(':') ? Instr.hms(cell) : NaN, n = cell === '' ? NaN : Instr.num(cell), unit = k < 0 ? null : timeUnit(f.header[k]), rel = fin(n) && unit ? n * unit : fin(clock) && !fin(date) ? clock : null;
    const begins = f && x.rows[0]?.line === firstRow(f);
    out.set(x.id, { importId: x.importId, rel, abs: fin(date) ? date : fin(started) && (rel !== null || begins) ? started + (rel ?? 0) * 1000 : null });
  }
  return out;
}
/* the spectra on one axis: seconds after the first one. Clock times when the files have them; the time column alone only
   for spectra of one file. -> {at: Map id -> s or null, zero: clock time of 0 (ms) or null} */
export function timeAxis(times) {
  const l = [...times.entries()], abs = l.filter(([, t]) => t.abs !== null), one = new Set(l.map(([, t]) => t.importId)).size === 1;
  if (abs.length) { const zero = Math.min(...abs.map(([, t]) => t.abs)); return { zero, at: new Map(l.map(([id, t]) => [id, t.abs === null ? null : (t.abs - zero) / 1000])) }; }
  const ok = one && l.length > 0 && l.every(([, t]) => t.rel !== null), first = ok ? Math.min(...l.map(([, t]) => t.rel)) : 0;
  return { zero: null, at: new Map(l.map(([id, t]) => [id, ok ? t.rel - first : null])) };
}

/* the form of an oven program as typed -> {program} of MEMBRANE-01 or {error}. series: [{t (s after the first spectrum), v}],
   for natural cooling only; zero: clock time of the first spectrum (ms) or null */
export function programOf(f, { series = [], zero = null } = {}) {
  const num = k => { const v = String(f[k] ?? '').trim().replace('−', '-'); if (v === '') return undefined; const n = +v; return fin(n) ? n : NaN; };
  const names = { T0: 'first temperature', T1: 'last temperature', step: 'step', rate: 'heating rate', rateDown: 'cooling rate', delay: 'delay' }, list = f.way === 'list';
  for (const k of [...(list ? [] : ['T0', 'T1', 'step']), 'rate', ...(f.cool === 'natural' ? [] : ['rateDown']), ...(f.zero === 'clock' ? [] : ['delay'])]) if (Number.isNaN(num(k))) return { error: `The ${names[k]} is not a number. Use a decimal point.` };
  if (list && !/^[\s\d.,;+\-−]+$/.test(String(f.list ?? ''))) return { error: 'Type the temperatures of the steps, for example 30; 40; 50.' };
  /* a comma between two digits is a decimal comma to one reader and the next step to another: it is not read either way */
  for (const [k, what] of [...(list ? [['list', 'temperatures']] : []), ['hold', 'hold times']]) if (/\d,\d/.test(String(f[k] ?? ''))) return { error: `The comma in the ${what} can be read in two ways. Use a decimal point, and ; between the values, for example ${k === 'list' ? '30.5; 40.5' : '7.5; 5'}.` };
  const items = v => String(v ?? '').replace(/−/g, '-').split(/[;,\s]+/).filter(Boolean), odd = [...(list ? items(f.list) : []), ...items(f.hold)].find(v => !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(v));
  if (odd !== undefined) return { error: `"${odd}" is not a number. Type the ${list && items(f.list).includes(odd) ? 'temperatures of the steps in °C, for example 30; 40; 50' : 'hold times in minutes, for example 60, or 60; 30; 30'}.` };
  if (f.zero === 'clock' && zero === null) return { error: 'The files give no clock time, so the program can only be counted from the first spectrum.' };
  if (f.zero === 'clock' && !fin(Date.parse(`${f.start}Z`))) return { error: 'Type the date and time at which the program was started.' };
  const start = f.zero === 'clock' ? Date.parse(`${f.start}Z`) : null, typed = String(f.list ?? '').replace(/−/g, '-');
  const at = abs => series.map(q => ({ t: abs === null ? q.t : q.t + (zero - abs) / 1000, v: q.v })).sort((a, b) => a.t - b.t);
  const program = ovenProgram({ list: list ? typed : '', T0: num('T0'), T1: num('T1'), step: num('step'), back: !!f.back, hold: String(f.hold ?? ''), rate: num('rate'), rateDown: num('rateDown'), cool: f.cool === 'natural' ? 'natural' : '', start: start === null ? '' : f.start, delay: num('delay') ?? 0 }, { series: at });
  if (program.err) return { error: program.err };
  const holds = items(f.hold).length, steps = program.sp.length;
  return holds > 1 && holds !== steps ? { error: `${holds} hold times are given for ${steps} steps. Type one for all steps, or one for each.` } : { program };
}
/* The dates and clock times of a log, written so that they can be read in one way only (2024-03-05 13:00:00): loggers write the
   day or the month first, use AM and PM, or put the date and the time in two columns. order: 'dmy' or 'mdy' when the user has
   stated it. -> {header, cells, name (of the columns with the date) or null, unsure: a date that can be read in two ways, or null} */
const CLOCK = '(\\d{1,2}):(\\d{2})(?::(\\d{2}(?:[.,]\\d+)?))?\\s*([ap])?\\.?(?:m\\.?)?', DATE = new RegExp(`^(\\d{1,4})([-/.])(\\d{1,2})\\2(\\d{1,4})(?:[ T,]+${CLOCK}\\s*(?:Z|[-+]\\d\\d:?\\d\\d)?)?$`, 'i'), TIME = new RegExp(`^${CLOCK}$`, 'i');
const two = v => String(v).padStart(2, '0');
const hour24 = (h, half) => (half ? h % 12 + (/p/i.test(half) ? 12 : 0) : h);
function clockCells(header, cells, order) {
  const at = (r, k) => String(r[k] ?? '').trim(), most = re => header.findIndex((_, k) => cells.length > 0 && cells.filter(r => re.test(at(r, k))).length > cells.length / 2);
  const iD = most(DATE), iT = most(TIME), plain = { header, cells, name: null, unsure: null };
  const time = m => `${two(hour24(+m[0], m[3]))}:${m[1]}:${(m[2] ?? '00').replace(',', '.')}`;
  if (iD < 0) return iT < 0 || !cells.some(r => TIME.exec(at(r, iT))?.[4]) ? plain : { ...plain, cells: cells.map(r => { const m = TIME.exec(at(r, iT)); return m ? r.map((v, k) => (k === iT ? time(m.slice(1)) : v)) : r; }) };
  const dates = cells.map(r => DATE.exec(at(r, iD))), own = dates.some(m => m?.[5] !== undefined && !(iT >= 0 && +m[5] === 0 && +m[6] === 0 && !+(m[7] ?? 0)));      // Excel shows a day alone as its midnight
  if (!own && iT < 0) return plain;                                   // days without a time say nothing about the hours
  const days = dates.filter(m => m && m[1].length < 3), first = days.some(m => m[2] === '.' || +m[1] > 12), second = days.some(m => +m[3] > 12), open = days.find(m => m[1] !== m[3]);
  const way = first ? 'dmy' : second ? 'mdy' : order;
  const out = cells.map((r, i) => {
    const m = dates[i], c = m && (own ? m.slice(5, 9) : TIME.exec(at(r, iT))?.slice(1)); if (!m || !c || c[0] === undefined) return r.map((v, k) => (k === iD ? '' : v));
    const iso = m[1].length > 2, [y, mo, d] = iso ? [m[1], m[3], m[4]] : way === 'dmy' ? [m[4], m[3], m[1]] : [m[4], m[1], m[3]];
    const good = +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31, text = good ? `${+y < 100 ? 2000 + +y : y}-${two(mo)}-${two(d)} ${time(c)}` : '';
    return r.map((v, k) => (k === iD ? text : v));
  });
  /* the tool takes the column whose name says "date" */
  return { header: header.map((h, k) => (k === iD ? 'date' : /date|stamp|clock/i.test(h) ? 'other' : h)), cells: out, name: own ? header[iD] : `${header[iD]} + ${header[iT]}`, unsure: way || !open ? null : open[0] };
}
const logTable = (t, order, header = t.header) => { const c = clockCells(header, t.records.map(r => r.cells), order), q = Memb.logFromTable(c.header, c.cells); return q && { ...q, names: { ...q.names, t: q.abs !== null && c.name ? c.name : q.names.t }, unsure: q.abs !== null ? c.unsure : null }; };
/* a temperature log -> {log} (s, °C), {error}, or {ask: name of the column} when the file does not say that its first column is a
   time, or in which unit; with date: a date that can be read in two ways. unit: the seconds per unit, order: 'dmy' or 'mdy' that
   the user then states. Nothing is assumed about a column without a unit or a date like 05/03/2024 */
export function logOf(text, sheet, unit = null, order = null) {
  let log = null, table = null;
  // the line with the names is the one under which most rows have both a time and a temperature
  for (const d of sheet === undefined ? Object.keys(DELIMITERS) : ['\t']) {
    const lines = linesOf(text).slice(0, 60);
    for (let i = 0; i < lines.length; i++) {
      const names = lines[i].split(d); if (names.length < 2 || !names.some(c => /temp|^\W*T\W/i.test(`${c} `)) || !names.some(c => /[a-z]/i.test(c)) || names.some(c => /^\s*[-+]?\d+([.,]\d+)?\s*$/.test(c))) continue;
      try { const t = readTable(text, { delimiter: d, headerLine: i + 1, sheet }), q = logTable(t, order); if (q && q.names.t && q.t.length > (log?.t.length ?? 0)) { log = q; table = t; } } catch { /* not a table with this separator */ }
    }
  }
  if (!log) return { error: 'No time and temperature columns were found. The file needs one column with "time" or "date" in its name and one with "temp" or "T".' };
  if (log.unsure) return { ask: log.names.t, date: log.unsure };
  delete log.unsure;
  if (log.abs === null) {
    const name = log.names.t, k = table.header.indexOf(name), clock = table.records.some(r => /^\s*\d+:\d\d/.test(r.cells[k] ?? '')), f = clock ? 1 : (/(^|[^a-z])time([^a-z]|$)|^\W*t([^a-z]|$)/i.test(name) ? timeUnit(name) ?? timeUnit(`/${table.units?.[k] ?? ''}`) : null) ?? unit;
    if (!f) return { ask: name };
    // read again under a name whose unit the tool takes as it is, so that the unit counts once
    if (!clock) { const names = table.header.map((h, i) => (i === k ? 'time/s' : h)), q = logTable(table, order, names); delete q.unsure; log = { ...q, t: q.t.map(v => v * f), names: { ...q.names, t: name }, ...(timeUnit(name) || clock ? {} : { stated: f }) }; }
  }
  if (log.t.some((v, i) => i && v < log.t[i - 1])) return { error: 'The times of the log do not increase from row to row.' };
  return { log };
}
/* the temperature of every spectrum: at = s after the first spectrum, zero = its clock time; offset = s of the log at the
   first spectrum, used when one of the two has no clock time. -> Map id -> °C, or null where nothing is known */
export function temperaturesAt(log, at, { zero = null, offset = 0 } = {}) {
  const shift = log.abs !== null && zero !== null ? (zero - log.abs) / 1000 : offset;
  return new Map([...at].map(([id, t]) => { const C = t === null || !fin(t) ? NaN : Memb.logAt(log, t + shift); return [id, fin(C) ? C : null]; }));
}
