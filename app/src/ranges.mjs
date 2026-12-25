// Lists of whole numbers as text: "2 5-7".
export const ranges = l => { const out = []; for (let i = 0; i < l.length; i++) { let j = i; while (l[j + 1] === l[j] + 1) j++; out.push(j > i ? `${l[i]}-${l[j]}` : `${l[i]}`); i = j; } return out.join(' '); };
export function parseRanges(text, lines, what = 'data line') {
  const out = new Set();
  for (const part of String(text).split(/[\s,;]+/).filter(Boolean)) { const m = part.match(/^(\d+)(?:[-–](\d+))?$/); if (!m || (m[2] && +m[2] < +m[1])) return { bad: `"${part}" is not a ${what === 'data line' ? 'line' : what} number or a range like 40-55.` }; let hit = false; for (const l of lines) if (l >= +m[1] && l <= +(m[2] ?? m[1])) { out.add(l); hit = true; } if (!hit) return { bad: `There is no ${what} ${part}.` }; }
  return { v: [...out].sort((a, b) => a - b) };
}
