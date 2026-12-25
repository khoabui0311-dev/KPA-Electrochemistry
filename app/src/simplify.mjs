// Fewer points for the same line. Unlike the lowest and highest point of a stretch, this keeps the shape of a loop: no
// point that is left out lies farther than about `tol` from the line drawn. Kept points are points of the data.

/* one stretch of points without a gap; x and y in the units of tol -> indices kept */
function stretch(x, y, from, to, tol, keep) {
  let a = from, i = from + 1, th0 = 0, lo = -Infinity, hi = Infinity, far = 0;
  keep.push(from);
  while (i <= to) {
    const dx = x[i] - x[a], dy = y[i] - y[a], d = Math.hypot(dx, dy);
    if (far <= tol && d <= tol) { far = Math.max(far, d); i++; continue; }                       // still at the last kept point
    let th = Math.atan2(dy, dx), fits = d >= far - tol;
    if (lo === -Infinity) { th0 = th; th = 0; } else { th -= th0; th -= 2 * Math.PI * Math.round(th / (2 * Math.PI)); fits &&= th >= lo && th <= hi; }
    if (!fits) { a = i - 1; keep.push(a); lo = -Infinity; hi = Infinity; far = 0; continue; }      // the line up to here ends one point earlier
    const w = d > tol ? Math.asin(tol / d) : Math.PI; lo = Math.max(lo, th - w); hi = Math.min(hi, th + w); far = Math.max(far, d); i++;
  }
  if (keep.at(-1) !== to) keep.push(to);
}
/* breaks(i): the line is interrupted before point i */
export function simplify(x, y, tol, breaks = () => false) {
  const keep = []; let from = 0;
  for (let i = 1; i <= x.length; i++) if (i === x.length || breaks(i)) { stretch(x, y, from, i - 1, tol, keep); from = i; }
  return x.length ? keep : [];
}
