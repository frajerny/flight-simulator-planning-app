'use strict';
/** Edit distance where swapped neighbours count once; stops early above max. */
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1); c[j] = v; if (v < low) low = v; }
    if (low > max) return max + 1; p2 = p; p = c;
  }
  return p[b.length];
}
const allowed = n => n >= 8 ? 2 : n >= 5 ? 1 : 0;
/** Same word apart from a typing or spelling mistake. The first letter must match, apart from a few that sound alike. */
function near(a, b) { const m = allowed(Math.min(a.length, b.length)); return m > 0 && (a[0] === b[0] || /^(ck|kc|vw|wv|sz|zs|iy|yi)$/.test(a[0] + b[0])) && distance(a, b, m) <= m; }
module.exports = { distance, near };
