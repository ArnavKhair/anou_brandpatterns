/**
 * Helpers that let generators respond smoothly to the sliders.
 *
 * Rules every generator follows:
 * - Counts are fractional (e.g. 3 + complexity * 4 = 4.6 rings): the whole part is drawn
 *   in full and the fractional element grows in (arc sweep, partial path) or fades in.
 * - Thresholds are replaced by smoothstep blends over a band instead of a hard `>`.
 * - Random values for elements that may or may not exist are drawn up front for the
 *   maximum count, so moving a slider never reshuffles the rest of the pattern.
 */

export const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const lerp = (a, b, t) => a + (b - a) * t;

export function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Draws `n` values up front with `fn(prng, i)`. */
export function predraw(prng, n, fn) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(fn(prng, i));
  return out;
}

/** Splits a fractional count into whole elements and the growth of the next one. */
export function fractional(n) {
  const whole = Math.floor(n + 1e-9);
  return { whole, frac: Math.max(0, n - whole), total: n - whole > 0.01 ? whole + 1 : whole };
}

/** Growth (0..1) of element `i` for a fractional count `n`. */
export function growthOf(i, n) {
  return clamp01(n - i);
}

/**
 * Nested layers for a fractional count: scales 1, 1-1/n, 1-2/n ... down to ~0.
 * The innermost layer emerges from the centre at scale 0, so changing `n` never pops.
 */
export function nestedScales(n) {
  const out = [];
  for (let l = 0; l < Math.ceil(n - 1e-9); l++) {
    const s = 1 - l / n;
    if (s > 0.004) out.push(s);
  }
  return out;
}

/** Opacity each role draws at when an element doesn't set its own (see resolveTierStyle). */
const ROLE_OPACITY = { secondary: 0.85, guide: 0.42, annotation: 0.42 };

/**
 * A circle that fades in with t (0..1). It is always drawn whole: a part-swept circle reads as a
 * broken one, and the sliders rest on steps where several circles would be part-way at once.
 * `startAng` is unused and kept so callers don't change.
 */
export function addGrowingCircle(scene, cx, cy, r, t, startAng, opts = {}) {
  // Below 3% it can't be seen and would only add a stray vector to the canvas
  if (!(r > 0) || t <= 0.03) return;
  if (t >= 0.999) {
    scene.addCircle(cx, cy, r, opts);
  } else {
    scene.addCircle(cx, cy, r, { ...opts, allowOvershoot: false, opacity: t * (opts.opacity ?? ROLE_OPACITY[opts.role] ?? 1) });
  }
}

/** The first `t` share of a polyline by arc length (t in 0..1). */
export function partialPath(points, t) {
  if (t >= 0.999 || points.length < 2) return points;
  if (t <= 0) return [];
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const target = cum[cum.length - 1] * t;
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (cum[i] <= target) {
      out.push(points[i]);
    } else {
      const span = cum[i] - cum[i - 1] || 1;
      const f = (target - cum[i - 1]) / span;
      out.push({
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * f,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * f
      });
      break;
    }
  }
  return out;
}
