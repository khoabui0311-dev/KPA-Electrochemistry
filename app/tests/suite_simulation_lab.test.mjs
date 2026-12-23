// Field maps, parts of the voltage, measurement against model, refinement: against the raw arrays of the engine and numbers calculated here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newProject, add, run, val, csv } from './suite_util.mjs';
import { formOfCase, toCase } from '../src/suite/simulation.mjs';
import { LAB } from '../src/suite/simulation_lab.mjs';
import { drawMap, isMap, showUnit, mapRows, describeCell, colour, limits } from '../src/suite/fieldmap.mjs';
import { resultCsv, figureSource } from '../src/suite/output.mjs';
import { prepareRun, storeResult, isStale } from '../src/suite/workflow.mjs';
import { workflow } from '../src/suite/registry.mjs';
import { saveProject, openProject } from '../src/project_file.mjs';
import { newOptions } from '../src/export_figure.mjs';
import { SIM_LIBRARY_COMMIT, LIBRARY_COMMIT } from '../src/version.mjs';
import { simulate, caseParams } from '../lib/kpa_pzsim.mjs';
import * as A from '../lib/kpa_pzsim_analysis.mjs';

const ok = r => { assert.equal(r.errors, undefined, String(r.errors)); return r; }, close = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ''} ${a} vs ${b}`), table = (r, re) => r.tables.find(t => re.test(t.title));
const DISC = { ...formOfCase('charged'), nr: '12', nz: '6', levels: '10', hold: '10', rest: '5' }, STRIP = { ...formOfCase('plane'), nx: '20', ny: '4', nzp: '3', levels: '10', hold: '5', rest: '2' }, LAYER = { ...formOfCase('charged'), geo: '1d', nz: '24', levels: '10', hold: '10', rest: '5', d_side: false, d_free: false, d_top: true };
const raw = (name, over) => simulate(caseParams(name, over)), disc = { nr: 12, nz: 6, levels: '10', hold: 10, rest: 5 }, strip = { nx: 20, ny: 4, nzp: 3, levels: '10', hold: 5, rest: 2 }, layer = { dim: '1d', nz: 24, levels: '10', hold: 10, rest: 5, drain: { side: false, free: false, top: true, bottom: false } };
const refused = async (id, form, re, p = newProject()) => { const r = await run(p, id, form); assert.ok(r.errors, `${id}: not refused (${re})`); assert.match(r.errors.join(' '), re); };

test('maps in 1D, 2D and 3D hold the raw arrays of the solver, cell for cell, on its mesh', async () => {
  for (const [form, name, over, more, pickCell] of [[LAYER, 'charged', layer, {}, (G, i, j) => G.cell(0, j)], [DISC, 'charged', disc, {}, (G, i, j) => G.cell(i, j)], [STRIP, 'plane', strip, { view: 'xz', mapY: '0.7' }, (G, i, k) => G.cell(i, 1, k)], [STRIP, 'plane', strip, { view: 'xy', mapZ: '0.9' }, (G, i, j) => G.cell(i, j, 2)]]) {
    const r = ok(await run(newProject(), 'sim-map', { ...form, ...more, mapT: '5.3 12', q_cp: true, q_cm: true })), T = raw(name, over), G = T.sim.G; assert.equal(r.maps.length, 8);
    for (const m of r.maps) {
      const f = T.sim.fields(m.step), nx = m.x.edges.length - 1; assert.ok(isMap(m)); assert.equal(m.time, T.t[m.step]);
      const a = { p: f.p, psi: f.psi, cp: f.cp, cm: f.cm }[m.field]; m.values.forEach((v, k) => { const c = pickCell(G, k % nx, Math.floor(k / nx)); assert.equal(m.cells[k], c); if (a instanceof Float32Array) assert.equal(Math.fround(v), a[c]); else close(v, a[c], 1e-8 * Math.abs(a[c]) + 1e-300); });
      const X = name === 'plane' ? G.x : G.r, Y = more.view === 'xy' ? G.y : G.z; m.x.edges.forEach((v, i) => close(v, X[i] * 1e3, 1e-8)); m.y.edges.forEach((v, i) => close(v, Y[i] * 1e3, 1e-8));
    }
  }
});
test('a drawing has one rectangle per cell, no picture and no blur; a signed scale is grey at zero and even to both sides', async () => {
  const r = ok(await run(newProject(), 'sim-map', { ...DISC, mapT: '5.3', kymo: true })), m = r.maps.find(q => q.field === 'psi' && q.view === 'rz'), d = drawMap(m), cells = d.svg.match(/<g class="cells"[\s\S]*?<\/g>/)[0];
  assert.equal(cells.match(/M/g).length, 72); assert.doesNotMatch(d.svg, /<image|filter|Gradient/); assert.match(d.svg, /mV/); assert.match(d.svg, /t = 5\.3 s/); assert.match(d.svg, /mesh 12 × 6/); assert.match(d.svg, /simulated, exploratory/);
  const [lo, hi] = limits(m, m.scale); assert.equal(lo, -hi); assert.equal(colour('div', 0.5), '#efefef'); assert.equal(limits({ kind: 'seq' }, { lo: 2, hi: 5 })[0], 2);
  // the cell under a point is the cell drawn there
  for (const k of [0, 11, 40, 71]) { const i = k % 12, j = Math.floor(k / 12), mid = (e, n) => (e[n] + e[n + 1]) / 2; const x = d.plot.x + mid(m.x.edges, i) / 5 * d.plot.w, y = d.plot.y + d.plot.h - mid(m.y.edges, j) / 1 * d.plot.h; assert.equal(d.at(x, y), k); assert.ok(describeCell(m, k).includes(String(+(m.values[k] * showUnit('psi')[1]).toPrecision(6)))); } assert.equal(d.at(1, 1), null);
  const y = r.maps.find(q => q.view === 'time' && q.field === 'p'), T = raw('charged', disc); assert.equal(y.x.edges.length, T.t.length); assert.equal(Math.fround(y.values[2 * (T.t.length - 1) + 30]), T.sim.fields(31).p[T.sim.G.cell(0, 2)]);
});
test('the colour scale is the one chosen, and says where it comes from', async () => {
  const p = newProject(), T = raw('charged', disc), g = async scale => ok(await run(p, 'sim-map', { ...DISC, mapT: '5.3 20', scale })).maps.filter(m => m.field === 'p').map(m => m.scale), own = await g('own'), shown = await g('shown'), all = await g('run'), rg = A.runRange(T.sim, 'p');
  assert.notEqual(own[0].hi, own[1].hi); assert.deepEqual(shown[0], shown[1]); assert.equal(shown[0].hi, Math.max(own[0].hi, own[1].hi)); assert.deepEqual([all[0].lo, all[0].hi], [rg.min, rg.max]); assert.match(all[0].from, /whole simulation/);
});
test('the new calculations run the same simulation as before', async () => {
  const T = raw('charged', disc), peak = T.V.reduce((b, v) => (Math.abs(v) > Math.abs(b) ? v : b), 0) * 1e3;
  for (const [id, more] of [['sim-run', {}], ['sim-map', { mapT: '5.3' }], ['sim-split', { x_baro: true }]]) assert.equal(val(ok(await run(newProject(), id, { ...DISC, ...more })), 'Largest voltage'), peak, id);
});
test('differences and remainder give the voltage; the terms along a path give it too', async () => {
  const r = ok(await run(newProject(), 'sim-split', { ...DISC, x_conv: true, x_baro: true, path: 'mean' })), t = table(r, /^Differences/), full = raw('charged', disc), noB = raw('charged', { ...disc, coup: { flow: true, baro: false, compact: true } });
  for (const x of t.rows) { close(x[3] + x[4] + x[5], x[2], 1e-12 * Math.abs(x[2])); close(x[6] + x[7], x[5], 1e-12); const i = full.t.indexOf(x[1]); assert.equal(x[2], full.V[i] * 1e3); close(x[4], (full.V[i] - noB.V[i]) * 1e3, 1e-15); }
  for (const x of table(r, /^Terms/).rows) { close(x.slice(3, 9).reduce((a, b) => a + b, 0), x[2], 1e-9 * Math.abs(x[2]) + 1e-12); } assert.ok(r.warnings.some(w => /not a share/.test(w)) && r.warnings.some(w => /contains more than the streaming/.test(w)));
  // one layer, small load, before the salt moves: streaming potential in closed form
  const s = ok(await run(newProject(), 'sim-split', { ...LAYER, levels: '0.001', path: 'line' })), y = table(s, /^Terms/).rows[0], F = 96485.33212, VT = 8.314462618 * 298.15 / F, e = raw('charged', { ...layer, levels: '0.001' }), f = e.sim.fields(e.t.indexOf(y[1])), dp = f.p[e.sim.G.cell(0, 23)] - f.p[0], io = e.sim.P.ions;
  close(y[3] / 1e3, -VT * 300 * e.sim.P.mech.k * dp / (io.phi0 * (io.Dp * 1300 + io.Dm * 1000)), 1e-4 * Math.abs(y[3]) / 1e3, 'streaming');
  const z = ok(await run(newProject(), 'sim-split', { ...STRIP, path: 'line', px0: '1.5', px1: '18.5', py: '0', pz: '0.5' })); assert.ok(z.warnings.some(w => /belong to the path/.test(w)));
});
test('residuals equal those calculated here; measured and simulated stay apart; the recording is not changed', async () => {
  const T = raw('charged', disc), t = Array.from({ length: 80 }, (_, i) => 0.05 + i * 0.2), sim = x => A.interpolate(T.t, T.V, x) * 1e3, V = t.map((x, i) => sim(x) * 1.2 + 0.05 + 0.01 * Math.sin(9 * i)), p = newProject(); await add(p, 'sim', 'timeE', 'rec.csv', csv(['time (s)', 'V (mV)'], t.map(x => +(x - 2 + 10).toFixed(6)), V));
  const before = JSON.stringify([p.files, p.datasets]), base = { ...DISC, s_shift: '-8', s_from: '1', s_to: '15', s_w: 'points', s_align: 'none', s_scale: 'no' }, r = ok(await run(p, 'sim-score', base)), i = t.map((x, k) => k).filter(k => t[k] >= 1 && t[k] <= 15), e = i.map(k => V[k] - sim(t[k])), rms = Math.sqrt(e.reduce((a, v) => a + v * v, 0) / e.length);
  close(val(r, 'Residual (rms)'), rms, 1e-7); close(val(r, 'Mean residual'), e.reduce((a, v) => a + v, 0) / e.length, 1e-7); assert.equal(val(r, 'Points compared'), i.length);
  const [m, s] = r.figures[0].panels[0].series; assert.deepEqual([m.kind, s.kind], ['measured', 'simulated']); assert.match(m.name, /measured/); const tab = table(r, /^Residuals/); for (const x of tab.rows) close(x[2] - x[3], x[4], 1e-12); close(tab.rows[0][2], V[i[0]], 1e-7);
  const f = ok(await run(p, 'sim-score', { ...base, s_align: 'fit', s_scale: 'yes' })); close(val(f, 'Factor on the simulation'), 1.2, 0.02); close(val(f, 'Taken off the recording'), 0.05, 0.01); assert.ok(f.warnings.some(w => /fitted to this recording/.test(w)) && f.warnings.some(w => /absolute size/.test(w)));
  const z = ok(await run(p, 'sim-score', { ...base, s_align: 'value', s_value: '0.05' })); close(val(z, 'Mean residual'), val(r, 'Mean residual') - 0.05, 1e-9); assert.equal(JSON.stringify([p.files, p.datasets]), before);
});
test('a comparison needs every choice; nothing is chosen for the user', async () => {
  const p = newProject(); await add(p, 'sim', 'timeE', 'r.csv', csv(['time (s)', 'V (mV)'], [0, 5, 10, 15, 20, 25], [0, 1, 2, 1, 0, 0])); const all = { s_shift: '0', s_from: '0', s_to: '20', s_w: 'time', s_align: 'at', s_at: '5', s_scale: 'no' };
  await refused('sim-score', DISC, /Enter Time added.*Enter Compare from.*Enter Compare to.*Choose: Weights.*Choose: Zero.*Choose: Factor/, p);
  for (const [over, re] of [[{ s_to: '0' }, /later/], [{ s_to: '900' }, /inside the simulation/], [{ s_from: '16' }, /at least 5/], [{ s_at: '-7' }, /no value/], [{ s_at: '' }, /Time of the zero/]]) await refused('sim-score', { ...DISC, ...all, ...over }, re, p);
});
test('refinement: the numbers are those of single simulations; no verdict from too little; impossible meshes are refused', async () => {
  const f = { ...DISC, nr: '10', nz: '4', v_mesh: true, factors: '1 1.5 2' }, r = ok(await run(newProject(), 'sim-conv', f)), t = table(r, /^Refining the mesh/), T = raw('charged', { ...disc, nr: 20, nz: 8 }), at = x => T.V[T.t.findIndex(q => q >= x - 1e-9)] * 1e3;
  assert.deepEqual(t.rows.map(x => x[1]), ['10 × 4', '15 × 6', '20 × 8']); close(t.rows[2][4], at(5.3), 1e-9); for (const x of table(r, /^What the study/).rows) assert.doesNotMatch(x[2], /steady order: consistent/); assert.ok(r.warnings.some(w => /finer mesh alone/.test(w)) && r.warnings.some(w => /does not prove/.test(w)));
  const all = ok(await run(newProject(), 'sim-conv', { ...f, v_mesh: false, v_all: true, factors: '1 2 3' })); assert.deepEqual(table(all, /^Refining mesh and/).rows.map(x => x[3]), [8, 16, 24]); assert.ok(all.tables.every(q => !/converged/i.test(JSON.stringify(q)))); assert.ok(!all.warnings.some(w => /finer mesh alone/.test(w)));
  for (const [over, re] of [[{ v_mesh: false }, /Tick what/], [{ factors: '1 2' }, /at least three/], [{ factors: '1 3 2' }, /increase/], [{ factors: '1 1.3 2' }, /not a whole number/], [{ factors: '1 1.5 2', v_mesh: false, v_ion: true }, /whole numbers/], [{ factors: '1 2 16', nr: '100', nz: '100' }, /memory/], [{ factors: '1 2 16', v_mesh: false, v_mech: true, msteps: '16' }, /too many/], [{ msteps: '12' }, /8, 16, 24/]]) await refused('sim-conv', { ...f, ...over }, re);
});
test('what a model does not have, or a place outside the cell, is refused by name', async () => {
  for (const [id, over, re] of [['sim-map', { mapT: '' }, /Enter At times/], ['sim-map', { mapT: '5 999' }, /ends at/], ['sim-map', { mapT: '5', q_p: false, q_psi: false }, /Tick at least one/], ['sim-map', { mapT: '5', q_rho: true }, /no space charge/], ['sim-map', { mapT: '5', msteps: '12' }, /8, 16, 24/], ['sim-map', { mapT: Array.from({ length: 13 }, (_, i) => i + 5).join(' ') }, /too many/], ['sim-map', { mapT: '5', nr: 'x' }, /not a number/],
    ['sim-split', {}, /Tick a mechanism/], ['sim-split', { x_elec: true }, /no electrode effect/], ['sim-split', { x_baro: true, c_baro: false }, /switched off/], ['sim-split', { path: 'line', pr: '6' }, /Path/], ['sim-split', { path: 'mean', ret: '3' }, /cover both faces/], ['sim-split', { path: 'mean', model: 'pnp' }, /thin double layers/]]) await refused(id, { ...DISC, ...over }, re);
  await refused('sim-map', { ...STRIP, mapT: '5', view: 'xz', mapY: '3' }, /outside the strip/); await refused('sim-split', { ...STRIP, path: 'line', px0: '9', px1: '18', py: '0', pz: '0' }, /left pad/);
});
test('stale, reopened, exported: a map keeps its numbers and its status', async () => {
  const p = newProject(), wf = workflow('sim-map'), r0 = ok(await run(p, 'sim-map', { ...DISC, mapT: '5.3' })), { prepared, ...res } = r0, r = await storeResult(p, wf, prepared, res); assert.equal(isStale(p, wf, r), false); assert.equal(r.inputs.library, SIM_LIBRARY_COMMIT);
  const q = (await openProject(saveProject(p))).project; assert.deepEqual(q.results[0].maps, JSON.parse(JSON.stringify(r.maps))); assert.equal(isStale(q, wf, q.results[0]), false); p.forms.sim.mapT = '6'; assert.equal(isStale(p, wf, r), true); p.forms.sim.mapT = '5.3'; p.forms.sim.E = '90'; assert.equal(isStale(p, wf, r), true);
  const text = JSON.parse(saveProject(q)), bad = async change => { const c = structuredClone(text); change(c.results[0].maps[0]); await assert.rejects(openProject(JSON.stringify(c)), /cannot be read|changed outside/); }; await bad(m => { m.values[3] += 1; }); await bad(m => { m.values.pop(); }); await bad(m => { m.x.edges[2] = m.x.edges[1]; }); await bad(m => { m.field = 'constructor'; }); await bad(m => { m.scale = null; });
  const c = resultCsv(r, true); assert.match(c, /OUT OF DATE/); assert.equal(c.split('\n').filter(l => /^\d[^,]*,[^,]+,[^,]+,[^,]+,[^,]+,\d+\s*$/.test(l)).length, 144, 'every cell of both maps'); assert.equal(mapRows(r.maps[0]).length, 72 + 10);
  const src = figureSource([{ name: 'map', map: r.maps[0], result: r, stale: true }]), o = { ...newOptions(), kind: 'r0' }, fig = src.build(o); assert.match(fig.svg, /width="\d+mm"/); assert.ok(fig.notes.some(n => /OUT OF DATE/.test(n)) && fig.notes.some(n => /model prediction/.test(n)) && fig.notes.some(n => /Not to scale/.test(n))); assert.equal(fig.metadata.map.time, r.maps[0].time); assert.match(fig.metadata.scienceTools, new RegExp(SIM_LIBRARY_COMMIT)); assert.ok(src.build({ ...o, widthMm: 21, heightMm: 21, fontPt: 20 }).errors);
});
test('only the new file comes from the new commit, so results of other techniques stay valid', () => {
  const lock = JSON.parse(readFileSync(new URL('../../library.lock.json', import.meta.url), 'utf8')); assert.deepEqual(lock.pins, { 'toolbox/kpa_pzsim_analysis.mjs': SIM_LIBRARY_COMMIT }); assert.equal(lock.commit, LIBRARY_COMMIT); assert.ok(LAB.every(w => w.simulated && w.library === SIM_LIBRARY_COMMIT));
  assert.equal(workflow('cv-kinetics').library, undefined); assert.equal(toCase({ geo: '3d', model: 'pnp', levels: [1] }).model, 'thin');
});
