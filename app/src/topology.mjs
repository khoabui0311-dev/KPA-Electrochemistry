// A drawing of a circuit: boxes for elements, left to right in series, one above the other in parallel.
const W = 58, H = 24, GAP = 16, VGAP = 10, RAIL = 12;
/* -> {w, h, boxes: [{name, kind, x, y, w, h}], wires: [[x1, y1, x2, y2]]}; x, y from the top left */
export function layout(tree, names) {
  const boxes = [], wires = [];
  const size = n => {
    if (n.t === 'e') return { w: W, h: H };
    const c = n.c.map(size);
    return n.t === 's' ? { w: c.reduce((a, b) => a + b.w, 0) + GAP * (c.length - 1), h: Math.max(...c.map(b => b.h)) } : { w: Math.max(...c.map(b => b.w)) + 2 * RAIL, h: c.reduce((a, b) => a + b.h, 0) + VGAP * (c.length - 1) };
  };
  // the terminals of every part lie on its middle line
  const put = (n, x, mid) => {
    const { w } = size(n);
    if (n.t === 'e') { boxes.push({ name: names.get(n.u), kind: n.k, x, y: mid - H / 2, w: W, h: H }); return; }
    if (n.t === 's') { let at = x; n.c.forEach((c, i) => { const cw = size(c).w; if (i) { wires.push([at, mid, at + GAP, mid]); at += GAP; } put(c, at, mid); at += cw; }); return; }
    const total = size(n).h;
    let y = mid - total / 2; const mids = [];
    for (const c of n.c) { const s = size(c), m = y + s.h / 2, left = x + (w - s.w) / 2; wires.push([x, m, left, m], [left + s.w, m, x + w, m]); put(c, left, m); mids.push(m); y += s.h + VGAP; }
    for (const side of [x, x + w]) wires.push([side, Math.min(...mids, mid), side, Math.max(...mids, mid)]);
  };
  const s = size(tree), mid = s.h / 2 + 4;
  put(tree, GAP, mid);
  wires.push([0, mid, GAP, mid], [GAP + s.w, mid, 2 * GAP + s.w, mid]);
  return { w: s.w + 2 * GAP, h: s.h + 8, boxes, wires };
}
