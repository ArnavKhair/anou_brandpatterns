/**
 * Generator 14: Stacked Ellipses
 * Sub-modes:
 * - tangent_stack: an outer circle and a few bold ellipses all tangent to its lowest point.
 *   Every ellipse spans the full diameter while the heights fall off, so the flattest ones
 *   bunch into a band along the bottom and cross the circle at the lower corners.
 * - crown: the same stack mirrored, tangent at both the bottom and the top.
 *
 * complexity: how many ellipses (the newest grows out of the tangent point).
 * focus: how fast the heights fall off. symmetry: low values tilt the stack about the
 * tangent point. The vertical axis is annotation: drawn only when Annotations is on.
 */

import { Scene } from '../scene.js';
import { drawPose, rotateScene } from './pose.js';
import { smoothstep, lerp, clamp01, predraw } from './smooth.js';

export function normalizeStackedSubMode(subMode) {
  if (subMode === 'crown') return 'crown';
  return 'tangent_stack';
}

export function generateStackedEllipses(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.8,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeStackedSubMode(subMode);
  const R = 240;
  const asym = 1 - smoothstep(0.45, 0.9, symmetry);
  const tiltDir = prng.boolean(0.5) ? 1 : -1;
  const jitters = predraw(prng, 12, (p) => p.range(-1, 1));
  // By seed: tallest ellipse, how the heights fall off, how wide the flat ones run, and the pose
  const topH = prng.range(0.5, 0.88);
  const decayVar = prng.range(0.7, 1.35);
  const flare = prng.boolean(0.4) ? 1 : prng.range(0.6, 1.14);
  const pose = drawPose(prng, { upright: 0.5, side: 0.3, flip: true });

  scene.addCircle(0, 0, R, { role: 'accent', zPriority: 8, allowOvershoot: true, outer: true });

  const n = 3 + complexity * 5;
  const decay = lerp(0.9, 2.2, focus) * decayVar;
  const sides = mode === 'crown' ? [1, -1] : [1];

  for (const side of sides) {
    // The tangent point sits on the circle: (0, R) at the bottom, (0, −R) at the top
    const ty = side * R;
    for (let l = 0; l < Math.ceil(n - 1e-9); l++) {
      const g = clamp01(n - l);
      if (g <= 0.02) continue;
      // Heights fall from topH·R toward the tangent point; the newest one grows in from it
      const h = topH * Math.pow(1 - l / n, decay) * (g < 1 ? 0.4 + 0.6 * g : 1);
      // The smallest ellipses fade out rather than vanish at a cut-off
      const fadeSmall = smoothstep(0.004, 0.06, h);
      if (fadeSmall <= 0.01) continue;
      const ry = R * (mode === 'crown' ? h * 0.92 : h);
      // Ellipses span the full diameter, as in the reference plate, or narrow / flare as they flatten
      const rx = R * lerp(1, flare, l / n);
      // Low symmetry tilts each ellipse about the tangent point, more for the flatter ones
      const rot = tiltDir * asym * (0.03 + 0.12 * (l / n)) * (1 + 0.3 * jitters[l]) * side;
      const cx = side * Math.sin(rot) * ry;
      const cy = ty - side * Math.cos(rot) * ry;
      scene.addEllipse(cx, cy, rx, ry, rot, {
        role: 'primary',
        zPriority: 5,
        opacity: g * fadeSmall < 1 ? g * fadeSmall : null
      });
    }
    scene.addDot(0, ty, 3.2, { filled: true, role: 'node', isGlow: true });
  }

  if (annotations) {
    scene.addPath([{ x: 0, y: -R * 1.1 }, { x: 0, y: R * 1.1 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const y = (k / 4) * R;
      scene.addTick(-5, y, 5, y, { role: 'annotation' });
    }
  }

  const spill = R * Math.max(1.02, flare);
  scene.setBounds({ minX: -spill, minY: -R, maxX: spill, maxY: R });
  rotateScene(scene, pose);
  return scene;
}
