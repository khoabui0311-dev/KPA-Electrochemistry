// Impedance transport under Piezoionic: hand-written formulas, the original code, and every way a link can become invalid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { add, run, val, col, newProject } from './suite_util.mjs';
import { freqs, csv as eisCsv } from './synthetic.mjs';
import { suggest } from '../src/importer.mjs';
import { addImport } from '../src/project.mjs';
import { setCircuit, fitNow } from '../src/fit.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { storeResult, isStale, formKey, prepareRun, digestOf } from '../src/suite/workflow.mjs';
import { workflow, workflows } from '../src/suite/registry.mjs';
import { demoPiezo } from '../src/suite/piezo.mjs';
import { resultCsv, resultRecord } from '../src/suite/output.mjs';
import { PIEZO_EIS_COMMIT, labelOf } from '../src/suite/piezo_eis.mjs';
import { Piezo } from '../lib/kpa_piezo.mjs';
import * as Tool from '../lib/kpa_piezo_eis.mjs';

const near = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`), wf = workflow('pz-eis'), F = 96485.33212, Rg = 8.314462618;
const Rb = 50, Rp = 1000, Q = 1e-5, n = 0.9, C = 'R1-p(R2,CPE1)', w = f => 2 * Math.PI * f;
const cell = f => { const a = 1 / Rp + Q * w(f) ** n * Math.cos(n * Math.PI / 2), b = Q * w(f) ** n * Math.sin(n * Math.PI / 2), d = a * a + b * b; return [Rb + a / d, -b / d]; };
const noisy = (z, e, seed) => { const r = () => (seed = seed * 16807 % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()); return f => { const v = z(f), m = Math.hypot(...v); return v.map(q => q + e * m * g()); }; };
async function spectrum(p, z = cell, circuit = C, more = {}, F0 = freqs(1e6, 0.1, 10), name = 'gel.csv') {
  const text = eisCsv(F0, z), [x] = await addImport(p, { name, bytes: new TextEncoder().encode(text), source: 'file', settings: suggest(text) });
  setCircuit(x.fit, circuit); Object.assign(x.fit, more); refit(p, x); return x;
}
const refit = (p, x) => { const r = fitNow(p, x); assert.ok(r.result, r.errors?.join()); x.fitResult = r.result; };
const token = (p, k, form) => wf.fields.find(f => f.k === k).options(form, p)[0]?.[0] ?? '';
const base = x => ({ fit: x.id, model: 'interface', Rb: 'R1', Rp: 'R2', Q: 'CPE1', cell: 'symmetric' });
const confirmed = (p, form) => { const f = { ...form }; f.okFit = token(p, 'okFit', f); if (f.tau) f.okTau = token(p, 'okTau', f); return f; };
const full = { geo: 'stack', L: '2', A: '4', Rin: '10', T: '25', n: '1', c: '10', couple: 'redox' };
async function store(p, id, form) { const r = await run(p, id, form); assert.equal(r.errors, undefined, r.errors?.join()); const { prepared, ...x } = r; return storeResult(p, workflow(id), prepared, x); }
const tauResult = async p => { for (const f of demoPiezo().filter(f => /steps/.test(f.name))) await add(p, 'piezo', f.kind, f.name, f.text, f.meta); return store(p, 'pz-events', { model: 'rd' }); };

test('the Library commit in the results is the pinned one', () => {
  const lock = JSON.parse(readFileSync(new URL('../../library.lock.json', import.meta.url), 'utf8')); assert.equal(lock.pins['toolbox/kpa_piezo_eis.mjs'], PIEZO_EIS_COMMIT); assert.notEqual(lock.commit, PIEZO_EIS_COMMIT);
});
test('every value against formulas written out here, and against the original code', async () => {
  const p = newProject(), x = await spectrum(p), r = await run(p, 'pz-eis', confirmed(p, { ...base(x), ...full })); assert.equal(r.errors, undefined, r.errors?.join());
  const T = 298.15, k = 0.2 / 4, par = 1 / (1 / Rb + 1 / Rp), cap = R => Q ** (1 / n) * R ** ((1 - n) / n), rct = Rp / 2 * 4, j0 = Rg * T / (F * rct), all = r.tables.find(t => t.title === 'How each value was obtained').rows, by = id => all.find(q => q[0] === id);
  const items = Tool.impedanceTransport({ circuit: C, params: Object.fromEntries(x.fitResult.params.map(q => [q.key, q])), model: 'interface', roles: { Rb: 'R1', Rp: 'R2', Q: 'CPE1' }, fmin: 0.1, fmax: 1e6, cell: 'symmetric', k, Rin: 1e7, Ae: 4, n: 1, T, c: 1e-5, couple: 'redox', spacing: 0.2 }).items, label = id => labelOf(items.find(q => q.id === id).label)[0]; assert.equal(new Set(items.map(q => labelOf(q.label)[0])).size, items.length, 'no two values share a name');
  const hand = { sigma: k / Rb, Cint: cap(Rp), Cdl: cap(par), tauInt: (Rp * Q) ** (1 / n), tauCell: Rb * cap(par), CdlA: 2 * cap(Rp) / 4, rct, j0, k0: j0 / (F * 1e-5) };
  const P = { R1: Rb, R2: Rp, 'CPE1.Q': Q, 'CPE1.n': n }, o = Piezo.interfaceOf(P, { Rb: 'R1', Rp: 'R2', Q: 'CPE1' }, [], { Ae: 4, k, n: 1, c: 1e-5, T, couple: 'redox', half: 0.1, fmin: 0.1, Rin: 1e7 });
  for (const [id, v] of Object.entries(hand)) { near(items.find(q => q.id === id).value, val(r, label(id)), 1e-12, id); near(val(r, label(id)), v, 1e-5, `${id} by hand`); near(val(r, label(id)), o[id], 1e-5, `${id} original`); assert.ok(['derived', 'exploratory'].includes(by(label(id))[2])); }
  assert.deepEqual(col(r, 'Taken from the fit', 'Parameter'), ['R1', 'R2', 'CPE1.Q', 'CPE1.n']); assert.deepEqual(col(r, 'Taken from the fit', 'Stated as'), ['gel', 'interface', 'double layers', 'double layers']);
  const measured = new Set(col(r, 'Taken from the fit', 'Value')); for (const q of all) assert.ok(!measured.has(q[3]), 'inputs and derived values are separate');
  assert.equal(r.tables.find(t => t.title === 'Not offered by this method').rows.length, Tool.LIMITS.length); assert.equal(r.tables.find(t => t.title === 'Sources').rows[0][6], p.files[0].sha256);
});
test('blocking electrodes, a strip, and what is not stated is withheld with a reason', async () => {
  const z = f => [80 , -1 / (w(f) * 2e-6)], p = newProject(), x = await spectrum(p, z, 'R1-C1'), form = { fit: x.id, model: 'blocking', Rb: 'R1', Q: 'C1', cell: 'other', geo: 'plane', L: '1', d: '5', w: '10' }, r = await run(p, 'pz-eis', confirmed(p, form));
  assert.equal(r.errors, undefined, r.errors?.join()); near(r.values.find(v => v.unit === 'S cm⁻¹').value, 0.5 / (1 * 0.1) / 80, 1e-6); near(r.values.find(v => v.unit === 's').value, 80 * 2e-6, 1e-5);
  assert.ok(r.tables.find(t => t.title === 'Not given').rows.length > 0); assert.equal(r.values.some(v => /exchange/i.test(v.name)), false);
});
test('an upper limit of an error is never in the standard error column; noise stays inside it', async () => {
  const p = newProject(), x = await spectrum(p, noisy(cell, 0.01, 4711)), r = await run(p, 'pz-eis', confirmed(p, { ...base(x), ...full, uk: '5' })), rows = r.tables.find(t => t.title === 'How each value was obtained').rows; let bounds = 0;
  for (const q of rows) { const v = r.values.find(z => z.name === q[0]); if (/upper/.test(q[5])) { bounds++; assert.equal(v.se, null); assert.match(v.note, /at most/); } else assert.equal(v.se, q[4]); }
  assert.ok(bounds > 0); const tau = rows.find(q => /interface/i.test(q[0]) && q[6] === 's'); assert.ok(Math.abs(tau[3] - (Rp * Q) ** (1 / n)) < 4 * tau[4]);
});
test('no value without a choice and a confirmation; the confirmation ends with every change', async () => {
  const p = newProject(), x = await spectrum(p), e = await run(p, 'pz-eis', {}); for (const t of ['Fit of the spectrum', 'Model of the cell', 'I confirm', 'Electrodes']) assert.match(e.errors.join(' '), new RegExp(t));
  const form = confirmed(p, { ...base(x), ...full }), ok = await run(p, 'pz-eis', form); assert.equal(ok.errors, undefined);
  for (const change of [{ Rb: 'R2', Rp: 'R1' }, { model: 'blocking' }]) assert.match((await run(p, 'pz-eis', { ...form, ...change })).errors.join(' '), /I confirm/);
  const twin = await spectrum(p, cell, C, {}, undefined, 'twin.csv'); assert.match((await run(p, 'pz-eis', { ...form, fit: twin.id })).errors.join(' '), /I confirm/);
  await run(p, 'pz-eis', form); x.fit.fmin = '1'; assert.match((await run(p, 'pz-eis', form)).errors.join(' '), /out of date/); refit(p, x); assert.match((await run(p, 'pz-eis', form)).errors.join(' '), /I confirm/);
  const wrong = await run(p, 'pz-eis', confirmed(p, { ...base(x), Rb: 'R2', Rp: 'R1' })); assert.ok(wrong.errors, 'roles against the places in the circuit are refused');
});
test('unsupported circuits are refused with the reason', async () => {
  const p = newProject(), x = await spectrum(p, f => { const v = cell(f); return [v[0], v[1] - 1 / (w(f) * 1e-4)]; }, 'R1-p(R2,CPE1)-C1'); assert.match((await run(p, 'pz-eis', confirmed(p, base(x)))).errors.join(' '), /arc may be the gel/);
});
test('times of a result: by hand, confirmed, and withdrawn when that result changes', async () => {
  const p = newProject(), x = await spectrum(p), t = await tauResult(p), td = val(t, 'Decay time τ_d'), tr = val(t, 'Rise time τ_r');
  const form = { ...base(x), ...full, tauFrom: 'result', tau: t.id, Lion: '2', ell: '3' }; assert.match((await run(p, 'pz-eis', { ...form, okFit: token(p, 'okFit', form) })).errors.join(' '), /belongs to this cell/);
  const ok = confirmed(p, form), r = await store(p, 'pz-eis', ok), d = r.values.filter(v => v.of === 'transient').map(v => v.value); near(d[0], (2e-3) ** 2 / (Math.PI ** 2 * td), 1e-9); near(d[1], (3e-3) ** 2 / tr, 1e-9); near(d[0], Piezo.apparent(tr, td, 2e-3, 3e-3).Dion, 1e-9);
  assert.match(JSON.stringify(r.tables.find(q => q.title === 'Not given').rows), /State the salt/); assert.equal(isStale(p, wf, r), false); r.kept = true; assert.equal(isStale(p, wf, r), false);
  p.forms[formKey(workflow('pz-events'))].model = 'rdp'; assert.equal(isStale(p, wf, r), true, 'a kept result follows its sources'); assert.match((await run(p, 'pz-eis', ok)).errors.join(' '), /out of date/);
  p.forms[formKey(workflow('pz-events'))].model = 'rd'; assert.equal(isStale(p, wf, r), false); p.results = p.results.filter(q => q.id !== t.id); assert.equal(isStale(p, wf, r), true);
});
test('D₊ and D₋: made from known values, only after the statement', async () => {
  const D1 = 1.5e-5, D2 = 0.5e-5, cs = 1e-4, T = 298.15, sig = F * F * cs * (D1 + D2) / (Rg * T), Damb = 2 * D1 * D2 / (D1 + D2), k = sig * Rb, A = 0.2 / k, taud = 0.2 ** 2 / (Math.PI ** 2 * Damb), p = newProject(), x = await spectrum(p);
  const form = confirmed(p, { ...base(x), geo: 'stack', L: '2', A: String(A), T: '25', tauFrom: 'typed', taud: String(taud), Lion: '2', salt: '1:1', cs: '0.1', x: '1' }), no = await run(p, 'pz-eis', form); assert.equal(no.values.some(v => v.of === 'spectrum and transient'), false); assert.match(JSON.stringify(no.tables), /State that you take/);
  const r = await run(p, 'pz-eis', { ...form, bulk: true }), v = r.values.filter(q => q.of === 'spectrum and transient').map(q => q.value); assert.equal(r.errors, undefined, r.errors?.join()); near(v[0], 2e-9, 1e-5); near(v[1], 1.5e-9, 1e-4); near(v[2], 0.5e-9, 1e-4); near(v[3], 0.75, 1e-4); near(v[4], 0.25, 1e-4);
});
test('save and reopen; an edited fit, an edited result and a removed spectrum', async () => {
  const p = newProject(), x = await spectrum(p), r = await store(p, 'pz-eis', confirmed(p, { ...base(x), ...full })), text = saveProject(p), { project: q } = await openProject(text), s = q.results[0];
  assert.deepEqual(s, JSON.parse(JSON.stringify(r))); assert.equal(isStale(q, wf, s), false); assert.equal(await digestOf(s), s.digest);
  const c = resultCsv(s, false); for (const t of [PIEZO_EIS_COMMIT, p.files[0].sha256, x.id, x.fitResult.computedAt, 'S cm⁻¹']) assert.ok(c.includes(t), t); assert.equal(JSON.parse(resultRecord(s, false)).inputs.linked.fit.id, x.id);
  const o = JSON.parse(text); o.spectra[0].fitResult.params[0].value *= 2; const { project: e } = await openProject(JSON.stringify(o)); assert.equal(isStale(e, wf, e.results[0]), true); assert.match(prepareRun(e, wf).errors.join(' '), /confirm|not verified/); e.forms['pz-eis'] = confirmed(e, e.forms['pz-eis']); assert.match(prepareRun(e, wf).errors.join(' '), /not verified/);
  const b = JSON.parse(text); b.results[0].values[0].value *= 2; await assert.rejects(openProject(JSON.stringify(b)), /changed outside the app/);
  q.spectra = []; assert.equal(isStale(q, wf, s), true); assert.match(prepareRun(q, wf).errors.join(' '), /Choose: Fit|no longer/);
});
test('all other calculations keep their inputs: no link, no new field', async () => {
  const p = newProject(), t = await tauResult(p); assert.equal('linked' in t.inputs, false); assert.deepEqual(Object.keys(t.inputs), ['workflow', 'version', 'tool', 'library', 'params', 'use', 'datasets']); assert.deepEqual(workflows.filter(w => w.linked).map(w => w.id), ['pz-eis']);
  assert.equal(formKey(wf), 'pz-eis');
});
