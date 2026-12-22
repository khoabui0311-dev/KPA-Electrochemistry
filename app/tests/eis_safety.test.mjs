// Findings of the independent review of the EIS candidate (#24): each with its reported input, its neighbours, and controls
// that must stay as they were. Expected values come from the closed forms below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newProject, addImport } from '../src/project.mjs';
import { suggest } from '../src/importer.mjs';
import { calculate } from '../src/analysis.mjs';

const W = f => 2 * Math.PI * f, near = (a, b, rel, m = '') => assert.ok(Math.abs(a / b - 1) <= rel, `${m} ${a} vs ${b}`);
/* arc R ‖ CPE with its top at f0 (n = 1: capacitor); CPE; inductance; series of parts */
const arc = (R, f0, n = 1) => f => { const u = (f / f0) ** n, a = 1 + u * Math.cos(n * Math.PI / 2), b = u * Math.sin(n * Math.PI / 2), d = a * a + b * b; return [R * a / d, -R * b / d]; };
const cpe = (Q, n) => f => { const m = 1 / (Q * W(f) ** n); return [m * Math.cos(n * Math.PI / 2), -m * Math.sin(n * Math.PI / 2)]; };
const ohm = R => () => [R, 0], coil = L => f => [0, W(f) * L], sum = (...z) => f => z.reduce((s, q) => { const [a, b] = q(f); return [s[0] + a, s[1] + b]; }, [0, 0]);
const random = seed => { const u = () => (seed = (seed * 16807) % 2147483647) / 2147483647; return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()); };
export async function put(p, name, z, { hi = 1e6, lo = 0.1, ppd = 10, noise = 0, seed = 11 } = {}) {
  const g = random(seed); let t = 'f/Hz,Re/Ohm,Im/Ohm\n';
  for (let k = 0; hi / 10 ** (k / ppd) > lo * 0.999; k++) { const f = hi / 10 ** (k / ppd), [a, b] = z(f), s = noise * Math.hypot(a, b); t += `${f},${a + s * g()},${b + s * g()}\n`; }
  return (await addImport(p, { name: `${name}.csv`, bytes: new TextEncoder().encode(t), source: 'file', settings: suggest(t) }))[0];
}
const through = x => Object.assign(x.analysis.geometry, { kind: 'through', thick: '100', area: '1' });
const read = async (z, o = {}, a = {}) => { const p = newProject(), x = await put(p, 't', z, o); through(x); Object.assign(x.analysis, a); return calculate(p, x); };

test('CP1-A: an inductive arc cut off at low frequency is never read as 5 Ω without a word', async () => {
  const z = sum(ohm(5), arc(100, 1e4), coil(1e-6));
  assert.match((await read(z, { lo: 5e3 })).errors.join(), /Two readings are possible.*top near 10000 Hz/);
  for (const L of [0, 2e-7, 5e-6]) for (const lo of [2e4, 1e4, 4e3]) for (const [n, noise] of [[1, 0], [0.85, 0.005]]) {
    const q = sum(ohm(5), arc(100, 1e4, n), coil(L)), tag = `L ${L} lo ${lo} n ${n}`;
    assert.ok((await read(q, { lo, noise })).errors, tag); assert.ok((await read(q, { lo, noise }, { method: 'arc' })).errors, tag);
    const h = (await read(q, { lo, noise }, { method: 'hf' })).result; assert.ok(h.flagged && h.warnings.some(w => /R_s/.test(w)), tag); near(h.R, 5, 0.15, tag);
  }
  // the same cut made with the frequency window; a small arc on a large series resistance
  assert.ok((await read(z, { lo: 1 }, { fmin: '5000' })).errors); assert.ok((await read(sum(ohm(5), arc(10, 1e4), coil(2e-7)), { lo: 5e4 })).errors);
  // what the user states is used as stated
  const m = (await read(z, { lo: 5e3 }, { method: 'manual', manualR: '105' })).result; assert.equal(m.R, 105); near(m.sigma, 0.01 / 105, 1e-12); assert.equal(m.used, 'manual');
});
test('CP1-A controls: complete arcs and blocking cells keep their answers', async () => {
  for (const L of [0, 1e-6]) { const r = (await read(sum(ohm(5), cpe(1e-5, 0.9), coil(L)), { lo: 1 })).result; near(r.R, 5, 1e-3); assert.equal(r.flagged, false); assert.deepEqual(r.warnings, []); }
  const full = (await read(sum(ohm(5), arc(100, 1e4), cpe(1e-4, 0.9)), { lo: 1 })).result; near(full.R, 105, 0.01); assert.equal(full.flagged, false);
  const a = (await read(sum(ohm(5), arc(100, 1e4), cpe(1e-4, 0.9)), { lo: 1 }, { method: 'arc' })).result; near(a.R, 105, 0.02);
  // two slopes of a real electrode are no arc; the misfit is said where the user asks for the intercept
  const two = await read(sum(ohm(5), cpe(1e-5, 0.9), cpe(3e-4, 0.5)), { lo: 1 }, { method: 'hf' }); assert.ok(two.result.warnings.every(w => !/cut off/.test(w)));
});
