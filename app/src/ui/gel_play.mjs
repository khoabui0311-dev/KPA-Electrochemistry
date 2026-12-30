// "Play": a gel to press with the mouse, a finger or the space bar, its voltage while it happens, and a mystery gel to solve.
// The curves come from suite/gel_model.mjs. Nothing here is saved, exported or used by a calculation.
import { h, s, fill } from '../dom.mjs';
import { MEMORY, START, STORIES, TESTS, WHY, fresh, voltage, advance, trial, possible } from '../suite/gel_model.mjs';
const n2 = v => (Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)).replace('-', '−'), W = 720, SPAN = 120, AFTER = 60;
const P = { ...START }, view = { mode: 'play', speed: 5, zero: false, paused: false }, game = { story: null, done: [], show: null, guess: null, won: 0, played: 0 };
let x, log, presses, down, script, started, raf = 0, last = 0;
const clear = () => { x = fresh(); log = [{ t: 0, V: 0 }]; presses = []; down = false; script = []; started = false; };
clear();
const SCRIPTS = { hold: ['Hold 5, 20 and 60 s', [[true, 5], [false, 60], [true, 20], [false, 60], [true, 60], [false, 60]]], rest: ['Rest 5, then 90 s', [[true, 15], [false, 5], [true, 15], [false, 90], [true, 15], [false, 60]]] };
function press(on) {
  if (on === down) return; down = on; started = true; view.paused = false;
  if (on) { presses.push({ t: x.t, V0: voltage(x, P), up: null, pts: [[0, voltage(x, P)]] }); presses = presses.slice(-4); } else { const q = presses.at(-1); if (q) q.up = x.t; }
}
function tick(sec) {
  let left = sec * view.speed;
  while (left > 1e-9) {
    if (script.length) { press(script[0][0]); const d = Math.min(left, script[0][1]); run(d); script[0][1] -= d; left -= d; if (script[0][1] <= 1e-9) script.shift(); } else { run(left); left = 0; }
  }
}
function run(time) {
  x = advance(x, down, time, P, q => { const V = voltage(q, P); if (q.t - log.at(-1).t >= 0.1 - 1e-9) { log.push({ t: q.t, V }); const c = presses.at(-1); if (c && q.t - c.t <= AFTER) c.pts.push([q.t - c.t, V]); } });
  if (log.length > 40 && log[0].t < x.t - SPAN - 20) log = log.filter(q => q.t > x.t - SPAN - 1);
}
/* what the last press shows, in one sentence */
export function lesson(list, u, p) {
  const a = list.at(-1), b = list.at(-2); if (!a) return 'Press the gel and hold it. Let go. Then press again before it has recovered.';
  if (a.up === null) return u < 0.99 ? 'The press makes the voltage jump.' : 'You are still holding, but the voltage falls, and can even go below its start.';
  const d = b ? a.V0 - b.V0 : 0; if (b && Math.abs(d) > 0.15) return `The last press started ${n2(Math.abs(d))} mV ${d < 0 ? 'lower' : 'higher'} than the one before: ${p.drift ? 'the gel had not recovered, or the voltage drifted. From this curve alone you cannot tell which.' : 'the gel had not recovered yet. That is its memory.'}`;
  return p.mirror === 1 ? 'You let go, and the voltage jumps down as far as it jumped up.' : 'You let go. There is almost no jump down: this release is not the reverse of the press.';
}
const DOTS = Array.from({ length: 26 }, (_, i) => [((0.5 + i * 0.754878) % 1) * 2 - 1, (0.5 + i * 0.569840) % 1, 0]).sort((a, b) => a[0] - b[0]).map(([u, v], i) => [u, v, i % 2 ? 1 : -1]);
function gel() {
  const cx = W / 2, top = 78, H = 104, dent = 30 * x.u, R = 300, a = 120, near = q => { const u = (Math.abs(q) - a) / 70; return u <= 0 ? 1 : u >= 1 ? 0 : (1 + Math.cos(Math.PI * u)) / 2; }, edge = Array.from({ length: 61 }, (_, i) => -R + i * R / 30), split = (x.f[0] + x.f[1] + x.s) * 5;
  return s('svg', { viewBox: `0 0 ${W} 212`, 'aria-hidden': 'true' }, s('path', { class: 'gel-body', d: `M${cx - R} ${top + H}${edge.map(q => `L${cx + q} ${top + dent * near(q)}`).join('')}L${cx + R} ${top + H}Z` }), s('rect', { class: 'metal', x: cx - R, y: top + H, width: 2 * R, height: 12, rx: 2 }),
    DOTS.map(([u, v, sign]) => { const q = u * 250, y0 = top + 14 + dent * near(q), y = y0 + v * (top + H - 14 - y0) + sign * split * near(q) * 0.7, yy = Math.min(top + H - 9, Math.max(y0 - 4, y)); return s('g', {}, s('circle', { class: sign > 0 ? 'plus' : 'minus', cx: cx + q, cy: yy, r: 8 }), s('path', { class: 'sign', d: `M${cx + q - 4} ${yy}h8${sign > 0 ? `m-4 -4v8` : ''}` })); }),
    s('rect', { class: 'metal', x: cx - a, y: top + dent - 40, width: 2 * a, height: 40, rx: 5 }), s('text', { x: cx, y: top + dent - 15, class: 'on-metal', 'text-anchor': 'middle' }, down ? 'let go' : 'press and hold'));
}
/* lines: [{x, y, cls, name}] */
function chart(lines, { x0, x1, lo = -4, hi = 6, xl, marks = [], label }) {
  const L = 52, B = 184, T = 24, dx = (x1 - x0) / 6, all = lines.flatMap(l => l.y), a = Math.min(lo, ...all) - 0.3, b = Math.max(hi, ...all) + 0.3, X = v => L + (v - x0) / (x1 - x0) * (W - L - 12), Y = v => B - (v - a) / (b - a) * (B - T), dy = b - a > 24 ? 10 : b - a > 12 ? 5 : 2, ys = []; for (let v = Math.ceil(a / dy) * dy; v <= b; v += dy) ys.push(v);
  return s('svg', { viewBox: `0 0 ${W} 214`, role: 'img', 'aria-label': label }, marks.map(([p, q]) => s('rect', { class: 'band', x: X(Math.max(x0, p)), y: T, width: Math.max(0, X(Math.min(x1, q)) - X(Math.max(x0, p))), height: B - T })),
    ys.map(v => [s('path', { class: v ? 'grid' : 'zero', d: `M${L} ${Y(v)}H${W - 12}` }), s('text', { x: L - 8, y: Y(v) + 4, 'text-anchor': 'end' }, String(v).replace('-', '−'))]), s('text', { x: L - 8, y: 11, 'text-anchor': 'end' }, 'mV'), Array.from({ length: 7 }, (_, i) => Math.ceil(x0 / dx) * dx + i * dx).filter(v => X(v) < W - 32 - 6.6 * xl.length).map(v => s('text', { x: X(v), y: 204, 'text-anchor': 'middle' }, String(Math.round(v)))),
    lines.map(l => l.x.length > 1 && s('path', { class: `line ${l.cls}`, d: l.x.map((v, i) => `${i ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(l.y[i]).toFixed(1)}`).join('') })), s('text', { x: W - 12, y: 204, 'text-anchor': 'end' }, xl));
}
const live = () => { const end = Math.max(SPAN, x.t), from = end - SPAN, l = log.filter(q => q.t >= from), y = l.map(q => q.V); return chart([{ x: l.map(q => q.t), y, cls: 'l0' }], { x0: from, x1: end, xl: `${Math.round(x.t)} s in the gel`, marks: presses.map(q => [q.t, q.up ?? x.t]).filter(q => q[1] > from), label: 'Voltage of the gel, live' }); };
const over = () => { const n = presses.length; return chart(presses.map((q, i) => ({ x: q.pts.map(v => v[0]), y: q.pts.map(v => v[1] - (view.zero ? q.V0 : 0)), cls: `p${n - 1 - i}` })), { x0: 0, x1: AFTER, xl: 'seconds after each press', label: 'The last presses on top of each other' }); };
const seg = (id, label, now, list, set) => h('div', { class: 'play-set' }, h('span', { id: `${id}-label` }, label), h('div', { class: 'segmented', role: 'group', 'aria-labelledby': `${id}-label` }, list.map(([k, t]) => h('button', { type: 'button', id: `${id}-${k}`, 'aria-pressed': String(now === k), onclick: () => set(k) }, t))));
const newGel = () => { const l = Object.keys(STORIES).filter(q => q !== game.story || Math.random() < 0.3); Object.assign(game, { story: l[Math.floor(Math.random() * l.length)], done: [], show: null, guess: null }); };

/* -> {main, side}: the middle and the right column of the screen */
export function gelPlay(toModel) {
  const main = h('section', { class: 'gel-play', id: 'gel-play' }), side = h('div', { id: 'play-side' }); let parts = null;
  const draw = () => { (view.mode === 'play' ? playing : mystery)(); };
  const moving = () => { if (!parts) return; fill(parts.pad, gel()); fill(parts.volt, `${n2(voltage(x, P))} mV`); fill(parts.live, live()); fill(parts.over, over()); fill(parts.says, lesson(presses, x.u, P)); parts.key.hidden = presses.length < 2; };
  const loop = now => { raf = 0; if (!main.isConnected || view.mode !== 'play') return; const sec = Math.min(0.1, (now - last) / 1000); last = now; if (started && !view.paused) { tick(sec); moving(); } raf = requestAnimationFrame(loop); };
  const wake = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(loop); };
  const head = () => h('div', { class: 'play-head' }, seg('play-mode', '', view.mode, [['play', 'Free play'], ['mystery', 'Mystery gel']], k => { if (down) press(false); script = []; view.mode = k; if (k === 'mystery' && !game.story) newGel(); draw(); }), h('span', { class: 'pill' }, 'a toy, not a calculation'));
  function playing() {
    const hold = on => { script = []; press(on); moving(); }, key = on => e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) hold(on); } };
    const pad = h('button', { type: 'button', id: 'play-pad', 'aria-label': 'Press the gel: hold the mouse button or the space bar', onpointerdown: e => { if (e.button) return; pad.setPointerCapture(e.pointerId); hold(true); }, onpointerup: () => hold(false), onpointercancel: () => hold(false), onkeydown: key(true), onkeyup: key(false), onblur: () => { if (down && !script.length) hold(false); } });
    parts = { pad, volt: h('strong', { id: 'play-volt' }), live: h('div', { id: 'play-live' }), over: h('div', { id: 'play-over' }), says: h('p', { class: 'scene-says', id: 'play-says', 'aria-live': 'polite' }), key: h('p', { class: 'help' }, 'The strong line is the last press, the pale ones came before.') };
    fill(main, head(), h('div', { class: 'play-top' }, parts.says, parts.volt), pad, h('h3', {}, 'Voltage, live'), parts.live,
      h('div', { class: 'play-row' }, h('h3', {}, 'Your last presses on top of each other'), seg('play-view', '', view.zero ? 'zero' : 'raw', [['raw', 'As recorded'], ['zero', 'All start at 0']], k => { view.zero = k === 'zero'; playing(); })), parts.over, parts.key,
      h('p', { class: 'help' }, view.zero ? 'Starting every press at 0 hides drift and memory. Switch back to see what you lost.' : 'As recorded: a press that starts lower or higher still carries something from before.'));
    fill(side, h('h2', {}, 'Your gel'), seg('play-memory', 'It remembers', P.memory, Object.keys(MEMORY).map(k => [k, k]), k => { P.memory = k; draw(); }),
      seg('play-mirror', 'Letting go is', P.mirror === 1 ? 'same' : 'weak', [['weak', 'weaker'], ['same', 'as strong as pressing']], k => { P.mirror = k === 'same' ? 1 : START.mirror; draw(); }),
      seg('play-drift', 'The voltage drifts by itself', P.drift ? 'on' : 'off', [['off', 'no'], ['on', 'yes']], k => { P.drift = k === 'on' ? 1 : 0; clear(); draw(); }), seg('play-speed', 'Speed', view.speed, [[1, '1×'], [5, '5×'], [20, '20×']], k => { view.speed = k; draw(); }),
      h('h3', {}, 'Let the app press'), h('div', { class: 'play-buttons' }, Object.entries(SCRIPTS).map(([k, [t, l]]) => h('button', { type: 'button', id: `play-script-${k}`, onclick: () => { clear(); script = l.map(q => [...q]); started = true; view.paused = false; view.speed = 20; draw(); } }, t)), h('button', { type: 'button', id: 'play-pause', onclick: () => { view.paused = !view.paused; draw(); } }, view.paused ? 'Go on' : 'Pause'), h('button', { type: 'button', id: 'play-clear', onclick: () => { clear(); draw(); } }, 'Start again')), about());
    moving(); wake();
  }
  const about = () => [h('p', { class: 'help' }, 'A toy with round numbers: it shows how such curves behave, not what your gel will do. It uses no recording and no physics engine. For a calculation from the properties of a gel:'), h('button', { type: 'button', id: 'play-model', onclick: toModel }, 'Open the model')];
  function mystery() {
    parts = null; const base = trial(game.story), t = game.show, now = t && trial(game.story, t), open = possible(game.story, game.done), right = game.guess === game.story;
    fill(main, head(), h('p', { class: 'scene-says', id: 'mystery-says' }, game.guess ? (right ? `Yes, ${STORIES[game.story][0].toLowerCase()}! ${WHY[game.story]}` : `No, it was ${STORIES[game.story][0].toLowerCase()}. ${WHY[game.story]}`) : t ? (TESTS[t][1][game.story] === 1 ? `${TESTS[t][0]}: the curve stays the same. That is an answer too.` : `${TESTS[t][0]}: the slow part is now ${TESTS[t][1][game.story] > 1 ? 'slower' : 'faster'}.`) : 'Something in this gel makes the voltage fade slowly. The liquid, the ions and the electrodes would all give exactly this curve. Which one is it?'),
      chart([{ x: base.t, y: base.V, cls: t ? 'p1' : 'l0' }, ...(now ? [{ x: now.t, y: now.V, cls: 'l0' }] : [])], { x0: 0, x1: 120, xl: 'seconds', marks: [[5, 45]], label: 'Voltage of the mystery gel' }), t && h('p', { class: 'help' }, `Strong line: ${TESTS[t][0].toLowerCase()}. Pale line: the gel before.`),
      h('h3', {}, '1. Do a test'), h('div', { class: 'play-buttons' }, Object.entries(TESTS).map(([k, [name]]) => h('button', { type: 'button', id: `test-${k}`, 'aria-pressed': String(t === k), onclick: () => { if (!game.done.includes(k) && !game.guess) game.done.push(k); game.show = k; draw(); } }, name, game.done.includes(k) && ' ✓'))),
      h('h3', {}, '2. Who did it?'), h('div', { class: 'stories' }, Object.entries(STORIES).map(([k, [name, text]]) => h('button', { type: 'button', id: `story-${k}`, disabled: !!game.guess, class: game.guess && k === game.story ? 'right' : game.guess === k ? 'wrong' : '', onclick: () => { game.guess = k; game.played++; if (k === game.story) game.won++; game.lucky = open.length > 1; draw(); } }, h('b', {}, name), h('span', {}, text)))),
      game.guess && h('p', { id: 'mystery-end' }, right && game.lucky ? 'But that was luck: your tests still allowed another answer. ' : right ? `By the rules of this toy, ${game.done.length} test${game.done.length > 1 ? 's leave' : ' leaves'} no other answer. ` : '', h('button', { type: 'button', class: 'primary', id: 'mystery-new', onclick: () => { newGel(); draw(); } }, 'Next gel')));
    fill(side, h('h2', {}, 'Mystery gel'), h('p', {}, 'A voltage curve alone does not say what caused it. A good test changes one thing and looks at what follows.'), h('p', { id: 'mystery-score' }, game.played ? `Found ${game.won} of ${game.played}.` : 'Try to find it with as few tests as you can.'), h('p', { class: 'help' }, 'The rules are made up for this game. In a real gel a change seldom touches one thing only, several causes act together, and such a test does not name one of them.'), about());
  }
  draw(); return { main, side };
}
