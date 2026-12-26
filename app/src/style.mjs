// One look per spectrum: colour, marker and line together, so samples can be told apart without colour.
// The colours are in a fixed order checked for colour-blind separation of neighbours.
const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const MARKERS = ['circle', 'square', 'triangle', 'diamond', 'down', 'pentagon', 'plus', 'bar'];
const DASHES = [null, '6 3', '2 3', '8 3 2 3'];

export function styleOf(slot) {
  const lap = Math.floor(slot / COLORS.length);
  return { color: COLORS[slot % COLORS.length], marker: MARKERS[(slot + lap) % MARKERS.length], dash: DASHES[(slot + lap) % DASHES.length], open: lap % 2 === 1 };
}
const poly = pts => `M${pts.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L')}Z`;
export function markerPath(kind, x, y, r) {
  const at = list => poly(list.map(([a, b]) => [x + a * r, y + b * r]));
  if (kind === 'circle') return `M${+(x - r).toFixed(2)} ${+y.toFixed(2)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  if (kind === 'square') return at([[-.9, -.9], [.9, -.9], [.9, .9], [-.9, .9]]);
  if (kind === 'triangle') return at([[0, -1.15], [1.1, .8], [-1.1, .8]]);
  if (kind === 'down') return at([[0, 1.15], [1.1, -.8], [-1.1, -.8]]);
  if (kind === 'diamond') return at([[0, -1.3], [1, 0], [0, 1.3], [-1, 0]]);
  if (kind === 'pentagon') return at([0, 1, 2, 3, 4].map(k => [1.15 * Math.sin(k * 1.2566), -1.15 * Math.cos(k * 1.2566)]));
  if (kind === 'plus') return at([[-.4, -1.2], [.4, -1.2], [.4, -.4], [1.2, -.4], [1.2, .4], [.4, .4], [.4, 1.2], [-.4, 1.2], [-.4, .4], [-1.2, .4], [-1.2, -.4], [-.4, -.4]]);
  return at([[-1.3, -.55], [1.3, -.55], [1.3, .55], [-1.3, .55]]);
}
