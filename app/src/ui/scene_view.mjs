// Draws a scene (suite/scene.mjs): the gel from the side, step by step, over the voltage. The colours are the cells of the solver.
import { h, s, fill } from '../dom.mjs';
import { colour } from '../suite/fieldmap.mjs';
import { PHASES } from '../suite/scene.mjs';
const at = new Map(), W = 720, X0 = 60, GW = 600, TOP = 92, GH = 130, n3 = v => String(+v.toPrecision(3)).replace('-', '−');
export function sceneView(r) {
  const own = at.get(r.id) || { run: 0, k: -1 }; at.set(r.id, own); let timer = null;
  const pMax = Math.max(...r.scenes.flatMap(c => c.frames.flatMap(f => f.p.map(Math.abs)))) || 1, uMax = Math.max(...r.scenes.flatMap(c => c.frames.map(f => Math.abs(f.down)))) || 1, fMax = Math.max(...r.scenes.flatMap(c => c.frames.flatMap(f => f.flow.map(Math.abs)))) || 1, vAll = r.scenes.flatMap(c => c.V), vLo = Math.min(0, ...vAll), vHi = Math.max(0, ...vAll);
  const root = h('section', { class: 'scene', id: 'scene', 'aria-label': 'What happens in the gel' });
  const stop = () => { clearInterval(timer); timer = null; };
  const go = k => { own.k = k; draw(); };
  const scene = () => r.scenes[Math.min(own.run, r.scenes.length - 1)];
  function gel(c, f) {
    const R = c.r.at(-1), H = c.z.at(-1), px = x => X0 + GW / 2 + x / R * GW / 2, dent = 24 * f.down / uMax, near = x => { const u = (Math.abs(x) - c.a) / (0.5 * c.a); return u <= 0 ? 1 : u >= 1 ? 0 : (1 + Math.cos(Math.PI * u)) / 2; }, py = (x, z) => TOP + GH - z / H * (GH - dent * near(x)), out = [], nr = c.r.length - 1;
    for (let j = 0; j < c.z.length - 1; j++) for (let i = 0; i < nr; i++) { const fillC = colour('div', 0.5 + 0.5 * f.p[j * nr + i] / pMax); for (const g of [1, -1]) { const x0 = g * c.r[i], x1 = g * c.r[i + 1]; out.push(s('path', { d: `M${px(x0)} ${py(x0, c.z[j])}L${px(x1)} ${py(x1, c.z[j])}L${px(x1)} ${py(x1, c.z[j + 1])}L${px(x0)} ${py(x0, c.z[j + 1])}Z`, fill: fillC, stroke: fillC, 'stroke-width': 0.6 })); } }
    const arrows = [], every = Math.max(1, Math.round(nr / 7)); for (let i = Math.floor(every / 2); i < f.flow.length; i += every) { const q = f.flow[i], l = 34 * Math.sqrt(Math.abs(q) / fMax); if (l < 5) continue; const x = (c.r[i + 1]), y = TOP + GH * 0.55; for (const g of [1, -1]) { const w = g * Math.sign(q), a = px(g * x) - w * l / 2, b = px(g * x) + w * l / 2; arrows.push(s('path', { class: 'flow', d: `M${a} ${y}H${b}M${b - w * 6} ${y - 5}L${b} ${y}L${b - w * 6} ${y + 5}` })); } }
    const x0 = px(-c.a), x1 = px(c.a), y = py(0, H), on = f.phase === 'press' || f.phase === 'hold';
    return s('svg', { viewBox: `0 0 ${W} 262`, role: 'img', 'aria-label': `${PHASES[f.phase]}: ${f.says}` },
      s('rect', { class: 'metal', x: X0, y: TOP + GH, width: GW, height: 10, rx: 2 }), out, arrows, s('rect', { class: 'metal', x: x0, y: y - 34, width: x1 - x0, height: 34, rx: 4 }),
      s('text', { x: px(0), y: y - 12, class: 'on-metal', 'text-anchor': 'middle' }, 'press'), s('text', { x: px(0), y: TOP + GH + 28, 'text-anchor': 'middle' }, 'bottom electrode'), s('text', { x: X0 + 6, y: TOP - 8 }, 'gel'),
      on && s('path', { class: 'force', d: `M${px(0)} 6V${y - 40}M${px(0) - 7} ${y - 49}L${px(0)} ${y - 40}L${px(0) + 7} ${y - 49}` }), f.phase === 'release' && s('path', { class: 'force', d: `M${px(0)} ${y - 40}V6M${px(0) - 7} 15L${px(0)} 6L${px(0) + 7} 15` }));
  }
  function curve(c, f) {
    const m = c.marks, lo = Math.min(c.t[0], 0), hi = m.e, x = t => X0 + (t - lo) / (hi - lo) * GW, Y = v => 112 - (v - vLo) / (vHi - vLo || 1) * 88, band = (a, b, name, k) => [s('rect', { class: `band b${k}`, x: x(a), y: 14, width: Math.max(1, x(b) - x(a)), height: 106 }), x(b) - x(a) > 34 && s('text', { x: (x(a) + x(b)) / 2, y: 11, 'text-anchor': 'middle' }, name)];
    return s('svg', { viewBox: `0 0 ${W} 142`, role: 'img', 'aria-label': `Simulated voltage against time, now ${n3(f.V)} mV` }, band(m.a, m.c, 'Hold', 1), band(m.c, m.e, 'Rest', 2), s('path', { class: 'zero', d: `M${X0} ${Y(0)}H${X0 + GW}` }), s('path', { class: 'volt', d: c.t.map((t, i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)} ${Y(c.V[i]).toFixed(1)}`).join('') }),
      s('path', { class: 'now', d: `M${x(f.t)} 14V120` }), s('circle', { class: 'now-dot', cx: x(f.t), cy: Y(f.V), r: 5 }), s('text', { x: X0 - 6, y: Y(0) + 4, 'text-anchor': 'end' }, '0'), s('text', { x: X0 - 6, y: 24, 'text-anchor': 'end' }, `${n3(vHi)}`), s('text', { x: X0 - 6, y: 11, 'text-anchor': 'end' }, 'mV'), s('text', { x: X0, y: 136 }, '0 s'), s('text', { x: X0 + GW, y: 136, 'text-anchor': 'end' }, `${n3(hi)} s after pressing`));
  }
  function draw() {
    const c = scene(), last = c.frames.length - 1; if (own.k < 0) own.k = c.frames.findLastIndex(f => f.phase === 'press'); own.k = Math.min(own.k, last); const f = c.frames[own.k], steps = Object.keys(PHASES).filter(p => c.frames.some(q => q.phase === p));
    fill(root, r.scenes.length > 1 && h('p', { class: 'scene-runs' }, 'Show the gel with ', r.scenes.map((q, i) => h('button', { type: 'button', class: 'mini', id: `scene-run-${i}`, 'aria-pressed': String(i === own.run), onclick: () => { own.run = i; draw(); } }, q.name))),
      h('div', { class: 'scene-steps', role: 'group', 'aria-label': 'Step' }, steps.map((p, i) => h('button', { type: 'button', id: `scene-${p}`, 'aria-pressed': String(f.phase === p), onclick: () => { stop(); go(c.frames.findLastIndex(q => q.phase === p)); } }, h('b', {}, String(i + 1)), PHASES[p])), h('span', { class: 'gap' }), h('button', { type: 'button', id: 'scene-play', onclick: () => { if (timer) { stop(); return draw(); } if (own.k >= last) own.k = -1; timer = setInterval(() => { if (!root.isConnected) return stop(); if (own.k >= last) { stop(); return draw(); } go(own.k + 1); }, 450); go(Math.max(0, own.k + (own.k < 0 ? 1 : 0))); } }, timer ? 'Pause' : '▶ Play')),
      h('p', { class: 'scene-says', id: 'scene-says' }, f.says), gel(c, f),
      h('div', { class: 'scene-key' }, s('svg', { class: 'ramp', viewBox: '0 0 130 11', 'aria-hidden': 'true' }, Array.from({ length: 26 }, (_, i) => s('rect', { x: i * 5, y: 0, width: 5.5, height: 11, fill: colour('div', i / 25) }))), h('span', {}, `pressure of the liquid, −${n3(pMax)} to ${n3(pMax)} kPa`), h('span', {}, '→ where the liquid flows')),
      curve(c, f), h('input', { type: 'range', id: 'scene-time', min: 0, max: last, step: 1, value: own.k, 'aria-label': 'Moment', oninput: e => { stop(); own.k = +e.target.value; draw(); document.getElementById('scene-time')?.focus(); } }),
      h('p', { class: 'help' }, `Now: ${n3(f.t)} s after the press began, ${n3(f.V)} mV, pressed in by ${n3(f.down)} µm. The movement and the thickness are drawn larger than they are, and the shape beside the press is a sketch.`));
  }
  draw(); return root;
}
