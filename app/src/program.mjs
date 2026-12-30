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
  if (f.zero === 'clock' && zero === null) return { error: 'The files give no clock time, so the program can only be counted from the first spectrum.' };
  if (f.zero === 'clock' && !fin(Date.parse(`${f.start}Z`))) return { error: 'Type the date and time at which the program was started.' };
  const start = f.zero === 'clock' ? Date.parse(`${f.start}Z`) : null, typed = String(f.list ?? '').replace(/−/g, '-');
  const at = abs => series.map(q => ({ t: abs === null ? q.t : q.t + (zero - abs) / 1000, v: q.v })).sort((a, b) => a.t - b.t);
  const program = ovenProgram({ list: list ? typed : '', T0: num('T0'), T1: num('T1'), step: num('step'), back: !!f.back, hold: String(f.hold ?? ''), rate: num('rate'), rateDown: num('rateDown'), cool: f.cool === 'natural' ? 'natural' : '', start: start === null ? '' : f.start, delay: num('delay') ?? 0 }, { series: at });
  return program.err ? { error: program.err } : { program };
}
/* a temperature log -> {log} (s, °C), {error}, or {ask: name of the column} when the file does not say that its first column is a
   time, or in which unit. unit: the seconds per unit the user then states. Nothing is assumed about a column without a unit */
export function logOf(text, sheet, unit = null) {
  let log = null, table = null;
  // the line with the names is the one under which most rows have both a time and a temperature
  for (const d of sheet === undefined ? Object.keys(DELIMITERS) : ['\t']) {
    const lines = linesOf(text).slice(0, 60);
    for (let i = 0; i < lines.length; i++) {
      const names = lines[i].split(d); if (names.length < 2 || !names.some(c => /temp|^\W*T\W/i.test(`${c} `)) || !names.some(c => /[a-z]/i.test(c)) || names.some(c => /^\s*[-+]?\d+([.,]\d+)?\s*$/.test(c))) continue;
      try { const t = readTable(text, { delimiter: d, headerLine: i + 1, sheet }), q = Memb.logFromTable(t.header, t.records.map(r => r.cells)); if (q && q.names.t && q.t.length > (log?.t.length ?? 0)) { log = q; table = t; } } catch { /* not a table with this separator */ }
    }
  }
  if (!log) return { error: 'No time and temperature columns were found. The file needs one column with "time" or "date" in its name and one with "temp" or "T".' };
  if (log.abs === null) {
    const name = log.names.t, k = table.header.indexOf(name), clock = table.records.some(r => /^\s*\d+:\d\d/.test(r.cells[k] ?? '')), f = clock ? 1 : (/(^|[^a-z])time([^a-z]|$)|^\W*t([^a-z]|$)/i.test(name) ? timeUnit(name) ?? timeUnit(`/${table.units?.[k] ?? ''}`) : null) ?? unit;
    if (!f) return { ask: name };
    // read again under a name whose unit the tool takes as it is, so that the unit counts once
    if (!clock) { const names = table.header.map((h, i) => (i === k ? 'time/s' : h)), q = Memb.logFromTable(names, table.records.map(r => r.cells)); log = { ...q, t: q.t.map(v => v * f), names: { ...q.names, t: name }, ...(timeUnit(name) || clock ? {} : { stated: f }) }; }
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
