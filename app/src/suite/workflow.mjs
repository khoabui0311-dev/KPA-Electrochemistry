// The host of all technique workflows. A workflow is a description: which datasets it needs, its input fields, and a pure
// function run(ctx, params) that calls a Library tool. The host checks the inputs, runs it in a worker, stores the result
// with everything it was made from, and says when that no longer matches (stale). It never fills in a missing number.
import { signature, payload, KINDS, datasetsFor } from './datasets.mjs';
import { id, sha256 } from '../project.mjs';
import { APP_VERSION, LIBRARY_COMMIT } from '../version.mjs';

/* ---------- what the user states about one dataset ---------- */
const REFS = [['rhe', 'RHE (already converted)'], ['she', 'SHE / NHE'], ['agcl_sat', 'Ag/AgCl, sat. KCl'], ['agcl_3m', 'Ag/AgCl, 3 M KCl'], ['sce', 'SCE'], ['hgo', 'Hg/HgO, 1 M KOH'], ['mse', 'Hg/Hg₂SO₄, sat. K₂SO₄']];
export const META = {
  rate: { label: 'Scan rate', unit: 'mV/s', type: 'num', pos: true }, current: { label: 'Applied current', type: 'num', pos: true }, currentUnit: { label: 'Unit of that current', type: 'select', options: [['mA', 'mA'], ['A', 'A'], ['uA', 'µA'], ['A/g', 'A/g'], ['mA/g', 'mA/g'], ['mA/cm2', 'mA/cm²']] },
  area: { label: 'Electrode area', unit: 'cm²', type: 'num', pos: true }, load: { label: 'Catalyst loading', unit: 'mg/cm²', type: 'num', pos: true }, ref: { label: 'Reference electrode', type: 'select', options: REFS },
  pH: { label: 'pH', type: 'num' }, Ru: { label: 'Solution resistance R_u', unit: 'Ω', type: 'num', min: 0 }, comp: { label: 'Already compensated by the instrument', unit: '%', type: 'num', min: 0, max: 100 },
  rf: { label: 'Roughness factor', type: 'num', pos: true }, sites: { label: 'Active sites', unit: 'nmol/cm²', type: 'num', pos: true },
  soc: { label: 'State of charge', unit: '%', type: 'num', min: 0, max: 100 }, hfr: { label: 'High-frequency resistance', unit: 'Ω·cm²', type: 'num', min: 0 }, fe: { label: 'Faradaic efficiency of this curve', unit: '%', type: 'num', min: 0, max: 100 },
};
const META_OF = { cv: { cat: ['rate', 'area'], any: ['rate'] }, gcd: { any: ['current', 'currentUnit'] }, iv: { cat: ['ref', 'pH', 'area', 'Ru', 'comp', 'load', 'rf', 'sites'], ely: ['hfr', 'fe'], rfb: ['area', 'soc', 'hfr'], any: [] } };
export const metaFor = (tech, kind) => META_OF[kind]?.[tech] || META_OF[kind]?.any || [];

/* ---------- numbers typed by the user ---------- */
const NUM = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?$/i;
export function parseNum(text) {
  const s = String(text ?? '').trim().replace(/[−–]/g, '-');
  if (!s) return { v: null };
  if (/^[+-]?[1-9]\d{0,2},\d{3}$/.test(s)) return { bad: `"${s}" could mean ${s.replace(',', '.')} or ${s.replace(',', '')}: write it without a comma` };
  const v = NUM.test(s) ? Number(s.replace(',', '.')) : NaN;
  return Number.isFinite(v) ? { v } : { bad: `"${s}" is not a number` };
}
export function checkField(f, raw) {
  if (f.type === 'bool') return { v: !!raw };
  if (f.type === 'grid') {
    const rows = (raw || []).filter(r => f.cols.some(c => String(r[c.k] ?? '').trim())), out = [];
    for (const [i, r] of rows.entries()) { const o = {}; for (const c of f.cols) { const x = checkField({ ...c, label: `${f.label}, row ${i + 1}, ${c.label}` }, r[c.k]); if (x.bad) return x; o[c.k] = x.v; } out.push(o); }
    return f.req && !out.length ? { bad: `${f.label}: enter at least one row.` } : { v: out };
  }
  const s = String(raw ?? '').trim();
  if (!s) return f.req ? { bad: f.type === 'select' ? `Choose: ${f.label}.` : `Enter ${f.label}.` } : { v: f.type === 'nums' ? [] : null };
  if (f.type === 'select') return f.options.some(([v]) => v === s) ? { v: s } : { bad: `Choose: ${f.label}.` };
  if (f.type === 'text') return { v: s };
  if (f.type === 'nums') {
    const out = [];
    for (const part of s.split(/[;\s]+|,\s+/).filter(Boolean)) { if (part.includes(',')) return { bad: `${f.label}: write "${s}" with points for decimals and spaces between the numbers.` }; const x = parseNum(part); if (x.bad) return { bad: `${f.label}: ${x.bad}.` }; const b = bounds(f, x.v); if (b) return b; out.push(x.v); }
    return { v: out };
  }
  const x = parseNum(s);
  return x.bad ? { bad: `${f.label}: ${x.bad}.` } : bounds(f, x.v) || x;
}
function bounds(f, v) {
  const say = t => ({ bad: `${f.label} must be ${t} (got ${v}).` });
  if (f.int && !Number.isInteger(v)) return say('a whole number');
  if (f.pos && !(v > 0)) return say('above zero');
  if (f.min !== undefined && v < f.min) return say(`at least ${f.min}`);
  if (f.max !== undefined && v > f.max) return say(`at most ${f.max}`);
  return null;
}
export const defaults = wf => Object.fromEntries(wf.fields.filter(f => f.k).map(f => [f.k, f.def ?? (f.type === 'bool' ? false : f.type === 'grid' ? [] : '')]));
export const formKey = wf => wf.form || wf.id;
export const formOf = (p, wf) => ({ ...defaults(wf), ...p.forms[formKey(wf)] });
export const shownFields = (wf, form) => wf.fields.filter(f => !f.show || f.show(form)).map(f => (typeof f.options === 'function' ? { ...f, options: f.options(form) } : f));

/* ---------- a run: inputs checked, data collected ---------- */
export function selection(p, wf) { return wf.kinds ? datasetsFor(p, wf.tech).filter(d => d.techs[wf.tech] && wf.kinds.includes(d.kind)) : []; }
/* the inputs a result depends on; also the staleness key */
function inputsOf(p, wf, list, form) {
  const params = {}, linked = [];
  for (const f of shownFields(wf, form)) if (f.k) { params[f.k] = form[f.k]; if (f.type === 'dataset' && form[f.k]) { const d = p.datasets.find(x => x.id === form[f.k]); if (d) linked.push(d); } }
  const seen = [...list, ...linked.filter(d => !list.includes(d))];
  return JSON.parse(JSON.stringify({ workflow: wf.id, version: wf.version || 1, tool: wf.tool, library: LIBRARY_COMMIT, params, use: list.map(d => d.id), datasets: seen.map(d => signature(p, d, wf.meta || [])) }));
}
export function prepareRun(p, wf) {
  const form = formOf(p, wf), errors = [], params = {}, list = selection(p, wf), extra = {};
  for (const f of shownFields(wf, form)) if (f.k) {
    if (f.type === 'dataset') {
      const d = p.datasets.find(x => x.id === form[f.k] && f.kinds.includes(x.kind));
      if (!d && f.req) errors.push(`Choose: ${f.label}.`);
      params[f.k] = d ? d.id : null; if (d) extra[d.id] = payload(p, d);
      continue;
    }
    const x = checkField(f, form[f.k]);
    if (x.bad) errors.push(x.bad); else params[f.k] = x.v;
  }
  if (wf.kinds) {
    const what = wf.kinds.map(k => KINDS[k].name.toLowerCase()).join(' or '), min = wf.min ?? 1;
    if (list.length < min) errors.push(`Tick at least ${min} dataset${min > 1 ? 's' : ''} of this kind: ${what}.`);
    if (wf.max && list.length > wf.max) errors.push(`Tick only ${wf.max === 1 ? 'one dataset' : `${wf.max} datasets`} of this kind: ${what}.`);
  }
  const data = [];
  for (const d of list) {
    const q = payload(p, d); q.m = {};
    for (const k of wf.meta || []) { const f = META[k], x = checkField({ ...f, label: `${d.name}: ${f.label}`, req: (wf.metaReq || []).includes(k) }, d.meta[k]); if (x.bad) errors.push(x.bad); else q.m[k] = x.v; }
    data.push(q);
  }
  if (errors.length) return { errors };
  return { job: { id: wf.id, data, extra, params }, inputs: inputsOf(p, wf, list, form), names: Object.fromEntries([...data, ...Object.values(extra)].map(d => [d.id, d.name])) };
}
export const sameInputs = (p, wf, inputs) => JSON.stringify(inputsOf(p, wf, selection(p, wf), formOf(p, wf))) === JSON.stringify(inputs);

/* everything but the user's own label */
export const digestOf = ({ digest, kept, label, ...r }) => sha256(new TextEncoder().encode(JSON.stringify(r)));
/* Results of a draft of the Excel import whose datasets need the label alone (byLabel, datasets.mjs) but do not say that they
   were read so. They are out of date unless the calculation, repeated with the rows of today, gives the same: then they are in `checked` */
const checked = new WeakSet();
const byLabel = (p, r) => ({ ...r.inputs, datasets: r.inputs.datasets.map(s => (!s.byLabel && p.datasets.find(d => d.id === s.id)?.byLabel ? { ...s, byLabel: true } : s)) });
const alike = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)) : a && b && typeof a === 'object' && typeof b === 'object' ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b, k) && alike(a[k], b[k])) : a === b);
/* -> null: nothing to say; or why the result is out of date */
export async function checkDraft(p, wf, r) {
  if (!wf || !r.inputs.datasets.some(s => !s.byLabel && p.datasets.find(d => d.id === s.id)?.byLabel)) return null;
  checked.add(r); const other = isStale(p, wf, r); let same = null;                                // out of date for another reason?
  if (wf.tech !== 'sim') try {                                                                     // a simulation takes too long, and tells its own time
    const now = { ...p, forms: { [formKey(wf)]: r.inputs.params }, datasets: p.datasets.map(d => ({ ...d, name: r.names[d.id] ?? d.name, techs: { [wf.tech]: r.inputs.use.includes(d.id) } })) }, q = prepareRun(now, wf);
    if (!q.errors) { const got = await execute(wf, structuredClone(q.job)); same = Object.keys(got).every(k => alike(JSON.parse(JSON.stringify(got[k])), r[k])); }
  } catch { /* the rows of today give no result: the saved one came from others */ same = false; }
  if (same) return null;
  checked.delete(r);
  return other ? null : `The result "${r.title}"${r.kept ? ` (${r.label || 'kept'})` : ''} ${same === null ? 'may come' : 'comes'} from other rows of the sheet than its datasets hold: a draft of the Excel import made it. It is shown as saved and marked out of date. Calculate it again.`;
}
/* the current result of a workflow follows the form; a kept one is a record of its own settings and only follows its data */
export function isStale(p, wf, r) {
  if (!wf || r.inputs.library !== LIBRARY_COMMIT || r.inputs.version !== (wf.version || 1)) return true;
  const inputs = checked.has(r) ? byLabel(p, r) : r.inputs;
  if (!r.kept) return !sameInputs(p, wf, inputs);
  return inputs.datasets.some(s => { const d = p.datasets.find(x => x.id === s.id); return !d || JSON.stringify(JSON.parse(JSON.stringify(signature(p, d, wf.meta || [])))) !== JSON.stringify(s); });
}
export async function storeResult(p, wf, { inputs, names }, result, now = new Date()) {
  const r = { id: id(p, 'R'), workflow: wf.id, tech: wf.tech, title: wf.title, tool: wf.tool, simulated: !!wf.simulated, app: APP_VERSION, kept: false, computedAt: now.toISOString(), inputs, names, ...result };
  r.digest = await digestOf(r);
  const old = p.results.findIndex(q => q.workflow === wf.id && !q.kept);
  if (old >= 0) p.results.splice(old, 1, r); else p.results.push(r);
  return r;
}

/* ---------- building a result ---------- */
/* only plain JSON leaves a run: a number that does not exist is null, never 0 or text */
export const clean = v => (v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? null : ArrayBuffer.isView(v) || Array.isArray(v) ? Array.from(v, clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x !== 'function').map(([k, x]) => [k, clean(x)])) : v);
const MAX = 2000, r7 = v => (Number.isFinite(v) ? +v.toPrecision(7) : null);
/* figure points: lowest and highest of each stretch, so no spike is lost */
export function thin(x, y, max = MAX) {
  const n = x.length;
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const keep = new Set([0, n - 1]), k = Math.floor(max / 2);
  for (let b = 0; b < k; b++) { let lo = -1, hi = -1; for (let i = Math.floor(b * n / k); i < Math.floor((b + 1) * n / k); i++) if (Number.isFinite(y[i])) { if (lo < 0 || y[i] < y[lo]) lo = i; if (hi < 0 || y[i] > y[hi]) hi = i; } if (lo >= 0) { keep.add(lo); keep.add(hi); } }
  return [...keep].sort((a, b) => a - b);
}
export class Result {
  constructor() { this.values = []; this.tables = []; this.figures = []; this.warnings = []; this.methods = []; this.thinned = false; }
  /* a value that cannot be given keeps its reason in `note` */
  value(name, value, unit = '', { se = null, note = '', of = '' } = {}) { this.values.push({ of, name, value: clean(value), unit, se: clean(se), note }); return this; }
  table(title, columns, rows, note = '') { this.tables.push({ title, columns, rows: clean(rows), note }); return this; }
  /* series: {name, slot, x, y, line?, markers?, dash?, open?, color?, row? (file lines), ds? (dataset id), err?, kind: 'measured'|'fit'|'simulated'} */
  figure(title, ...panels) {
    this.figures.push({ title, panels: panels.map(p => ({ x: { scale: 'linear', ...p.x }, y: { scale: 'linear', ...p.y }, zero: !!p.zero, series: p.series.filter(s => s && s.x.length).map(s => {
      const at = thin(s.x, s.y); if (at.length < s.x.length) this.thinned = true;
      const get = a => (a ? at.map(i => r7(a[i])) : undefined);
      return { name: s.name, slot: s.slot ?? 0, kind: s.kind || 'measured', ...(s.line === undefined ? {} : { line: s.line }), ...(s.markers === undefined ? {} : { markers: s.markers }), ...(s.dash ? { dash: s.dash } : {}), ...(s.color ? { color: s.color } : {}), ...(s.open ? { open: true } : {}), ...(s.ds ? { ds: s.ds } : {}), x: get(s.x), y: get(s.y), ...(s.row ? { row: at.map(i => s.row[i]) } : {}), ...(s.err ? { err: get(s.err) } : {}) };
    }) })) });
    return this;
  }
  warn(...t) { for (const x of t.flat()) if (x && !this.warnings.includes(x)) this.warnings.push(x); return this; }
  method(...t) { for (const x of t.flat()) if (x) this.methods.push(x); return this; }
  done() { const { values, tables, figures, warnings, methods, thinned } = this; return { values, tables, figures, warnings, methods, thinned }; }
}
export const refuse = text => { throw new Error(text); };
/* rows where all named columns are numbers: {role: array…, line, at (index in the dataset)} */
export function complete(d, roles) {
  const out = { line: [], at: [] }; for (const r of roles) out[r] = [];
  for (let i = 0; i < d.line.length; i++) if (roles.every(r => Number.isFinite(d.cols[r]?.[i]))) { out.line.push(d.line[i]); out.at.push(i); for (const r of roles) out[r].push(d.cols[r][i]); }
  return out;
}
/* time must increase: a repeated or returning time is refused with its line, never sorted away */
export function increasing(d, c, strict = true) { for (let i = 1; i < c.t.length; i++) if (strict ? c.t[i] <= c.t[i - 1] : c.t[i] < c.t[i - 1]) refuse(`${d.name}: the time ${c.t[i] < c.t[i - 1] ? 'goes back' : 'repeats'} at line ${c.line[i]}. Split the file into separate measurements, or leave those rows out.`); return c; }
/* the current of all datasets on one basis: 'A', 'A/cm²' or 'A/g'. A density is never divided again. */
export function basisOf(data, col = 'I') { const b = [...new Set(data.map(d => d.basis[col]))]; if (b.length > 1) refuse(`The ticked datasets have currents on different bases (${b.join(', ')}). Use one basis.`); return b[0]; }
/* total current or a density -> per area or mass; refuses a second division */
export function perSample(basis, per, amount, what) {
  const target = { area: 'A/cm²', mass: 'A/g', none: basis }[per];
  if (per === 'none' || basis === target) { if (amount !== null && amount !== undefined && basis !== 'A') refuse(`The current is already per ${basis === 'A/g' ? 'mass' : 'area'} (${basis}); leave the ${what} empty, or it would be divided twice.`); return { f: 1, basis }; }
  if (basis !== 'A') refuse(`The current is in ${basis}; it cannot be given per ${per}.`);
  if (!(amount > 0)) refuse(`Enter the ${what}.`);
  return { f: 1 / amount, basis: target };
}
export async function execute(wf, job, progress = () => {}) {
  const R = new Result();
  await wf.run({ data: job.data, extra: job.extra, progress }, job.params, R);
  for (const d of job.data) { if (d.dropped) R.warn(`${d.name}: ${d.dropped} unusable row${d.dropped > 1 ? 's' : ''} of the file left out.`); if (d.excluded) R.warn(`${d.name}: ${d.excluded} row${d.excluded > 1 ? 's' : ''} left out by you.`); }
  return clean(R.done());
}
