// A gel to play with: the voltage of a pressed gel as a few simple parts that react at once. It is a drawing aid, not the physics of
// KPA-PZSIM-01 and not fitted to any sample: round numbers that give the shape that many recordings have. Voltages in mV, times in s.
//   fast parts  f' = A·u' − f/τ     jump with the press and fade; at a release times `mirror` (1: the reverse of a press)
//   slow part   s' = (−S·u − s)/τs  moves the other way while the gel is held; what is left of it is the memory of the gel
//   V = f1 + f2 + s + drift·t       u: 0 free, 1 pressed
export const MEMORY = { short: 8, medium: 40, long: 200 };
export const START = { mirror: 0.15, memory: 'medium', drift: 0 };
const A = [3, 2], TAU = [1.5, 8], S = 3, RAMP = 0.3, STEP = 0.05;
export const fresh = () => ({ t: 0, u: 0, f: [0, 0], s: 0 });
export const voltage = (x, p) => x.f[0] + x.f[1] + x.s + (p.drift || 0) * x.t / 60;
/* one step of the state; down: is the gel pressed; slow: factor on the times of all but the first part */
export function step(x, down, dt, p) {
  const k = p.slow || 1, u = Math.min(1, Math.max(0, x.u + (down ? dt : -dt) / RAMP)), du = u - x.u, g = du < 0 ? p.mirror : 1, ts = MEMORY[p.memory] * k;
  const f = x.f.map((v, i) => { const e = Math.exp(-dt / (TAU[i] * (i ? k : 1))); return v * e + A[i] * g * du * Math.sqrt(e); }), e = Math.exp(-dt / ts);
  return { t: x.t + dt, u, f, s: x.s * e - S * (u + x.u) / 2 * (1 - e) };
}
export function advance(x, down, time, p, each) { const n = Math.max(1, Math.ceil(time / STEP - 1e-9)); for (let i = 0; i < n; i++) { x = step(x, down, time / n, p); each?.(x); } return x; }
/* a program [[down, seconds], ...] from rest -> {t, V} */
export function play(program, p) { let x = fresh(); const t = [0], V = [voltage(x, p)]; for (const [down, time] of program) x = advance(x, down, time, p, q => { t.push(q.t); V.push(voltage(q, p)); }); return { t, V }; }

/* the mystery gel: three stories with the same curve, and what one change does to the time of the slow parts in each of them.
   Liquid: τ ~ L²/(κ·M). Ions: τ ~ L²/D. Electrodes: τ = R·C of the surface. Idealised: each change touches one thing only */
export const STORIES = { liquid: ['The liquid', 'It is squeezed out from under the press and flows back.'], ions: ['The ions', 'They were pushed apart and spread out again.'], electrodes: ['The electrodes', 'Charge gathers on their surface and leaks away.'] };
export const TESTS = { thick: ['A gel twice as thick', { liquid: 4, ions: 4, electrodes: 1 }], stiff: ['A stiffer gel', { liquid: 0.4, ions: 1, electrodes: 1 }], metal: ['Other electrodes', { liquid: 1, ions: 1, electrodes: 3 }] };
export const TRIAL = [[false, 5], [true, 40], [false, 75]];
export const trial = (story, test) => play(TRIAL, { ...START, slow: test ? TESTS[test][1][story] : 1 });
export const WHY = { liquid: 'Liquid needs four times as long through twice the thickness, and a stiffer gel pushes it out faster.', ions: 'Ions need four times as long through twice the thickness, but the stiffness does not matter to them.', electrodes: 'Only the electrodes changed the curve. The size of the gel did not matter.' };
/* the stories that the tests done so far still allow */
export const possible = (story, done) => Object.keys(STORIES).filter(q => done.every(t => TESTS[t][1][q] === TESTS[t][1][story]));
