/**
 * Poses: turns a finished figure about the origin, so one construction can come upright, on its
 * side, upside down or tilted, depending on the seed.
 */

import { sampleEllipse } from '../math.js';

/** Upright most often, then on its side, then tilted. Always draws the same number of randoms. */
export function drawPose(prng, { upright = 0.4, side = 0.25, flip = false } = {}) {
  const u = prng.range(0, 1);
  const tilt = prng.range(0.2, 0.75) * (prng.boolean(0.5) ? 1 : -1);
  const flipped = prng.boolean(0.5) && flip;
  const base = u < upright ? 0 : u < upright + side ? Math.PI / 2 : tilt;
  return base + (flipped ? Math.PI : 0);
}

/**
 * Rotates everything in the scene about the origin.
 * @param {boolean} keepBounds keep the scene's bounds (figures framed by a circle); otherwise the
 *   bounds are measured again from the rotated figure, annotations left out.
 */
export function rotateScene(scene, ang, { keepBounds = false } = {}) {
  if (Math.abs(ang) < 1e-6) return;
  const c = Math.cos(ang), s = Math.sin(ang);
  const turn = (p) => ({ ...p, x: p.x * c - p.y * s, y: p.x * s + p.y * c });

  for (const el of scene.paths) {
    if (el.points) {
      el.points = el.points.map(turn);
      continue;
    }
    const m = turn({ x: el.cx, y: el.cy });
    el.cx = m.x;
    el.cy = m.y;
    if (el.kind !== 'circle') el.rotation = (el.rotation || 0) + ang;
  }
  for (const list of [scene.dots, scene.stars, scene.arrows, scene.exclusionHalos]) {
    for (const item of list) {
      const m = turn(item);
      item.x = m.x;
      item.y = m.y;
      if (list === scene.arrows) item.angle += ang;
    }
  }
  for (const t of scene.ticks) {
    t.p1 = turn(t.p1);
    t.p2 = turn(t.p2);
  }
  if (!keepBounds) scene.setBounds(measureBounds(scene));
}

function measureBounds(scene) {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (x, y, rx = 0, ry = rx) => {
    b.minX = Math.min(b.minX, x - rx); b.maxX = Math.max(b.maxX, x + rx);
    b.minY = Math.min(b.minY, y - ry); b.maxY = Math.max(b.maxY, y + ry);
  };
  for (const el of scene.paths) {
    if (el.role === 'annotation') continue;
    if (el.points) {
      for (const p of el.points) add(p.x, p.y);
    } else if (el.kind === 'circle') {
      add(el.cx, el.cy, el.r);
    } else if (el.kind === 'ellipse') {
      const c = Math.cos(el.rotation || 0), s = Math.sin(el.rotation || 0);
      add(el.cx, el.cy, Math.hypot(el.rx * c, el.ry * s), Math.hypot(el.rx * s, el.ry * c));
    } else {
      for (const p of sampleEllipse(el.cx, el.cy, el.rx, el.ry, el.rotation || 0, el.startAngle, el.endAngle, 48)) add(p.x, p.y);
    }
  }
  for (const d of scene.dots) add(d.x, d.y);
  return b;
}
