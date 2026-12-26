// Small line drawings for the techniques and a few buttons. Decoration only: every button also has its name as text.
import { s } from '../dom.mjs';

const PATHS = {
  home: ['M4 11l8-7 8 7', 'M6 10v10h12V10', 'M10 20v-6h4v6'],
  eis: ['M4 4v16h16', 'M7 20a5.5 5.5 0 0 1 11 0', 'M18 20l3-7'],
  cv: ['M4 15c4 0 5-10 8-10 2 0 2 5 8 4', 'M20 9c-4 0-5 10-8 10-2 0-2-5-8-4'],
  gcd: ['M3 19L9 6l5 13 5-13 2 5'],
  cat: ['M4 20h16', 'M4 18c9 0 12-4 14-14', 'M8 6a1.5 1.5 0 1 0 .01 0', 'M12 10a1 1 0 1 0 .01 0'],
  ely: ['M4 8v11h16V8', 'M8 4v11', 'M16 4v11', 'M12 17v-2', 'M12 12v-1', 'M12 8V7'],
  rfb: ['M3 6h5v12H3z', 'M16 6h5v12h-5z', 'M8 9h8', 'M16 15H8', 'M12 6v12'],
  film: ['M3 14h18v5H3z', 'M6 14V6', 'M10 14V9', 'M14 14V9', 'M18 14V6', 'M6 6h12'],
  piezo: ['M12 3v6', 'M9 6.5l3 3 3-3', 'M4 13h16v3H4z', 'M4 20h4l2-2 2 3 2-2h6'],
  sim: ['M4 4h16v16H4z', 'M4 9.3h16', 'M4 14.6h16', 'M9.3 4v16', 'M14.6 4v16'],
  sun: ['M12 8a4 4 0 1 0 .01 0', 'M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M5 5l1.4 1.4', 'M17.6 17.6L19 19', 'M5 19l1.4-1.4', 'M17.6 6.4L19 5'],
};
export const icon = (name, size = 22) => s('svg', { class: 'icon', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, (PATHS[name] || []).map(d => s('path', { d })));
