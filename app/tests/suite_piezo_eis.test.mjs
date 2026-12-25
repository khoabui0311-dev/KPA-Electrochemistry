// Impedance transport under Piezoionic: hand-written formulas, the original code, and every way a link can become invalid.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
import { resultCsv, resultRecord, figureSource } from '../src/suite/output.mjs';
import { labelOf } from '../src/suite/piezo_eis.mjs';
import { LIBRARY_COMMIT, LIBRARY_PINS, PIEZO_COMMIT } from '../src/version.mjs';
import { Piezo } from '../lib/kpa_piezo.mjs';
import * as Tool from '../lib/kpa_piezo_eis.mjs';

const near = (a, b, tol, m = '') => assert.ok(Math.abs(a / b - 1) <= tol, `${m} ${a} vs ${b}`), wf = workflow('pz-eis'), F = 96485.33212, Rg = 8.314462618;
const Rb = 50, Rp = 1000, Q = 1e-5, n = 0.9, FILE = 'toolbox/kpa_piezo_eis.mjs', PIEZO_EIS_COMMIT = LIBRARY_PINS[FILE].commit, C = 'R1-p(R2,CPE1)', w = f => 2 * Math.PI * f;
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

test('the pin: lock file, version file and the bytes of the copy agree', () => {
  const lock = JSON.parse(readFileSync(new URL('../../library.lock.json', import.meta.url), 'utf8')), bytes = readFileSync(new URL('../lib/kpa_piezo_eis.mjs', import.meta.url)), blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  assert.deepEqual(Object.fromEntries(Object.entries(LIBRARY_PINS).map(([k, v]) => [k, v.commit])), lock.pins); assert.equal(LIBRARY_PINS[FILE].blob, blob); assert.equal(lock.blobs[FILE], blob); assert.notEqual(lock.commit, PIEZO_EIS_COMMIT);
});
test('every value against formulas written out here, and against the original code', async () => {
  const p = newProject(), x = await spectrum(p), r = await run(p, 'pz-eis', confirmed(p, { ...base(x), ...full })); assert.equal(r.errors, undefined, r.errors?.join());
  const T = 298.15, k = 0.2 / 4, par = 1 / (1 / Rb + 1 / Rp), cap = R => Q ** (1 / n) * R ** ((1 - n) / n), rct = Rp / 2 * 4, j0 = Rg * T / (F * rct), all = r.tables.find(t => t.title === 'How each value was obtained').rows, by = id => all.find(q => q[0] === id);
  const items = Tool.impedanceTransport({ circuit: C, params: Object.fromEntries(x.fitResult.params.map(q => [q.key, q])), model: 'interface', roles: { Rb: 'R1', Rp: 'R2', Q: 'CPE1' }, fit: { matches: true }, fmin: 0.1, fmax: 1e6, cell: 'symmetric', k, Rin: 1e7, Ae: 4, n: 1, T, c: 1e-5, couple: 'redox', spacing: 0.2 }).items, label = id => labelOf(items.find(q => q.id === id).label)[0]; assert.equal(new Set(items.map(q => labelOf(q.label)[0])).size, items.length, 'no two values share a name');
  const hand = { sigma: k / Rb, Cint: cap(Rp), Cdl: cap(par), tauInt: (Rp * Q) ** (1 / n), tauCell: Rb * cap(par), CdlA: 2 * cap(Rp) / 4, rct, j0, k0: j0 / (F * 1e-5) };
  const P = { R1: Rb, R2: Rp, 'CPE1.Q': Q, 'CPE1.n': n }, o = Piezo.interfaceOf(P, { Rb: 'R1', Rp: 'R2', Q: 'CPE1' }, [], { Ae: 4, k, n: 1, c: 1e-5, T, couple: 'redox', half: 0.1, fmin: 0.1, Rin: 1e7 });
  for (const [id, v] of Object.entries(hand)) { near(items.find(q => q.id === id).value, val(r, label(id)), 1e-12, id); near(val(r, label(id)), v, 1e-5, `${id} by hand`); near(val(r, label(id)), o[id], 1e-5, `${id} original`); assert.ok(['derived', 'exploratory'].includes(by(label(id))[2])); }
  assert.deepEqual(col(r, 'Taken from the fit', 'Parameter'), ['R1', 'R2', 'CPE1.Q', 'CPE1.n']); assert.deepEqual(col(r, 'Taken from the fit', 'Stated as'), ['gel', 'interface', 'double layers', 'double layers']);
  const measured = new Set(col(r, 'Taken from the fit', 'Value')); for (const q of all) assert.ok(!measured.has(q[3]), 'inputs and derived values are separate');
  assert.equal(r.tables.find(t => t.title === 'Not offered by this method').rows.length, Tool.LIMITS.length); assert.equal(r.tables.find(t => t.title === 'Sources').rows[0][7], p.files[0].sha256);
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
/* ---------- independent review of 807cebe ---------- */
const rc = (R, Cd) => f => { const x = w(f) * R * Cd; return [R / (1 + x * x), -R * x / (1 + x * x)]; }, plus = (R, ...z) => f => z.map(q => q(f)).reduce((a, b) => [a[0] + b[0], a[1] + b[1]], [R, 0]);
const k0 = R => 0.05 / R, FIG = { widthMm: 80, heightMm: 60, dpi: 300, fontPt: 8, linePt: 1, markerPt: 2, font: 'Arial', xLabel: '', yLabel: '', y2Label: '', xMin: '', xMax: '', yMin: '', yMax: '' }, twoArcs = plus(50, rc(200, 1e-6), rc(5000, 2e-5)), WIDE = freqs(1e6, 0.01, 10), geo = { geo: 'stack', L: '2', A: '4', T: '25', n: '1', c: '10', couple: 'redox' };
test('review 1: two arcs fitted with one give no value; the fit stays as it is', async () => {
  const p = newProject(), x = await spectrum(p, twoArcs, C, {}, WIDE, 'two.csv'), was = JSON.stringify([x.fit, x.fitResult]), P = Object.fromEntries(x.fitResult.params.map(q => [q.key, q.value]));
  near(k0(P.R1), 1.018e-3, 1e-3, 'the wrong value of the review'); assert.equal(x.fitResult.search.ok, true); assert.equal(x.fitResult.quality.ok, false);
  const form = confirmed(p, { ...base(x), ...geo }), r = await run(p, 'pz-eis', form); assert.equal(r.values, undefined); assert.match(r.errors.join(' '), /does not match its points.*20\.3 %.*Nothing is derived.*your choice/); assert.equal(JSON.stringify([x.fit, x.fitResult]), was, 'nothing is changed or chosen for the user');
  const typed = await run(p, 'pz-eis', { ...form, tauFrom: 'typed', taud: '5', Lion: '2', salt: '1:1', cs: '0.1', x: '1', bulk: true }); assert.match(typed.errors.join(' '), /does not match/, 'nothing downstream either'); assert.match(wf.fields[1].options(form, p)[0][1], /cannot be used: the curve misses/);
});
test('review 1: a wrong circuit with every value fixed gets no remark from EIS and is refused by the same limit', async () => {
  const p = newProject(), pars = Object.fromEntries([['R1', '10'], ['R2', '50'], ['CPE1.Q', '1e-5'], ['CPE1.n', '0.9']].map(([k, init]) => [k, { init, fix: true }])), x = await spectrum(p, twoArcs, C, { pars }, WIDE); assert.equal(x.fitResult.quality.ok, true); assert.match((await run(p, 'pz-eis', confirmed(p, base(x)))).errors.join(' '), /does not match its points.*limit/);
});
test('review 1, controls: good fits pass, exact and with noise, dense and sparse', async () => {
  const one = plus(200, rc(5000, 2e-5)); let p = newProject(), x = await spectrum(p, one, C, {}, WIDE), r = await run(p, 'pz-eis', confirmed(p, { ...base(x), ...geo })); near(val(r, 'Ionic conductivity σ'), 2.5e-4, 1e-9); near(val(r, 'Resistance of one interface times its area'), 1e4, 1e-9);
  for (const per of [5, 10]) for (const e of [0.002, 0.01, 0.03]) for (const seed of [11, 222, 3333, 44444]) { p = newProject(); x = await spectrum(p, noisy(one, e, seed), 'R1-p(R2,C1)', {}, freqs(1e6, 0.01, per)); r = await run(p, 'pz-eis', confirmed(p, { ...base(x), ...geo, Q: 'C1' })); assert.equal(r.errors, undefined, `${per} ${e} ${seed}: ${r.errors}`); const v = r.values.find(q => /σ/.test(q.name)); assert.ok(Math.abs(v.value - 2.5e-4) < 5 * v.se, `${per} ${e} ${seed}`); }
});
test('review 2: CSV, record, figure and project name the commit and hash of the tool that ran; other tools keep theirs', async () => {
  const p = newProject(), x = await spectrum(p), t = await tauResult(p), r = await store(p, 'pz-eis', confirmed(p, { ...base(x), ...full, tauFrom: 'result', tau: t.id, Lion: '2' })), blob = LIBRARY_PINS[FILE].blob;
  assert.equal(r.inputs.library, PIEZO_EIS_COMMIT); assert.deepEqual(r.inputs.libraryFile, { file: FILE, blob }); assert.equal(t.inputs.library, PIEZO_COMMIT); assert.equal('libraryFile' in t.inputs, false);
  const head = resultCsv(r, false).split('Setting,Value')[0]; assert.match(head, new RegExp(`KPA Library commit,${PIEZO_EIS_COMMIT}`)); assert.ok(head.includes(blob)); assert.ok(!head.includes(LIBRARY_COMMIT)); assert.match(resultCsv(t, false), new RegExp(`KPA Library commit,${PIEZO_COMMIT}`)); assert.equal(JSON.parse(resultRecord(r, false)).inputs.library, PIEZO_EIS_COMMIT);
  const S = r.tables.find(q => q.title === 'Sources'), k = S.columns.indexOf('KPA Library commit'); assert.deepEqual(S.rows.map(q => q[k]), [LIBRARY_COMMIT, PIEZO_COMMIT], 'the fit and the recording were calculated by the other tools');
  const o = JSON.parse(saveProject(p)); assert.equal(o.library, LIBRARY_COMMIT); assert.deepEqual(o.libraryPins, LIBRARY_PINS); const q = await openProject(JSON.stringify(o)); assert.deepEqual(q.notes.filter(z => /another version/.test(z)), []); for (const z of q.project.results) assert.equal(isStale(q.project, workflow(z.workflow), z), false, z.workflow);
  const fig = figureSource([{ name: 'a', figure: t.figures[0], result: { ...t, inputs: { ...t.inputs, library: 'f'.repeat(40) } } }]).build({ ...FIG, kind: 'r0' }); assert.equal(fig.metadata.scienceTools, `KPA Library ${'f'.repeat(40)}`, 'a figure of an old result names the commit of that result');
});
test('review 2: a project of 1.1.0-rc.8+piezo-eis.1 opens unchanged, out of date; its exports say which commit is meant', async () => {
  const text = readFileSync(new URL('../../fixtures/synthetic/project/saved_by_pz_eis_1.kpa.json', import.meta.url), 'utf8'), { project: p, notes } = await openProject(text), old = JSON.parse(text).results; assert.deepEqual(p.results, old); assert.match(notes.join(' '), /another version/); assert.equal(p.results.length, 2);
  for (const r of p.results) { assert.equal(isStale(p, wf, r), true); assert.equal(await digestOf(r), r.digest); const c = resultCsv(r, true); assert.match(c, /OUT OF DATE/); assert.match(c, /Remark,.*is in 2f13b9f \(see Tool\), not in 499e6c1/); const j = JSON.parse(resultRecord(r, true)); assert.match(j.remark, /2f13b9f/); assert.equal(j.inputs.library, LIBRARY_COMMIT, 'as saved'); }
  assert.deepEqual(JSON.parse(saveProject(p)).results, old, 'saved again without a change'); const kept = p.results.find(r => r.kept); near(kept.values[0].value, 1.018e-3, 1e-3);
  p.forms['pz-eis'] = confirmed(p, { ...kept.inputs.params }); assert.match(prepareRun(p, wf).errors.join(' '), /does not match its points/);
});
test('review 3 and 4: the other reading and a corner outside of the window are said', async () => {
  const p = newProject(), x = await spectrum(p), r = await run(p, 'pz-eis', confirmed(p, { ...base(x), ...full })); assert.ok(r.warnings.some(q => /is your statement/.test(q) && /5\.00e-5 S cm/.test(q) && !/permittivity/.test(q)), 'no permittivity from a CPE'); assert.match(r.values.find(q => /Hsu/.test(q.name)).note, /^exploratory/);
  const y = await spectrum(p, f => [100, -1 / (w(f) * 1e-6)], 'R1-C1', {}, freqs(100, 0.01, 10), 'low.csv'), s = await run(p, 'pz-eis', confirmed(p, { ...geo, fit: y.id, model: 'blocking', Rb: 'R1', Q: 'C1', cell: 'symmetric' })); assert.equal(s.errors, undefined, s.errors?.join()); assert.ok(s.warnings.some(q => /corner.*above the highest/.test(q))); assert.match(s.values.find(q => /σ/.test(q.name)).note, /^exploratory/);
});
