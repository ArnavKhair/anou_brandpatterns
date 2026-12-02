/**
 * Generator 9: Nested Circles (circles inside circles)
 * Sub-modes:
 * - pappus: an arbelos (two circles inside a parent, touching it and each other) with a
 *   Pappus chain of ever-smaller circles packed between them, every circle exactly tangent.
 *   Higher complexity nests a second arbelos inside the larger inner circle.
 * - cropped: the same construction framed on its inner circle, so the parent circle runs
 *   past the canvas edge and is cropped.
 *
 * Chain circles n = 1..K (fractional K) sweep in one by one as Complexity rises.
 * Pappus chain in an arbelos with outer diameter 1 and inner diameters r and 1 - r:
 *   centre ( r(1+r) / 2D , n r(1-r) / D ), radius r(1-r) / 2D, where D = n²(1-r)² + r.
 */

import { Scene } from '../scene.js';
import { smoothstep, lerp, growthOf, addGrowingCircle } from './smooth.js';

export function normalizeNestedSubMode(subMode) {
  if (subMode === 'cropped') return 'cropped';
  return 'pappus';
}

export function generateNestedPacking(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.7,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeNestedSubMode(subMode);
  const R = 230;
  const rot = prng.range(0, Math.PI * 2);
  const ratioSeed = prng.range(0.3, 0.62);
  const innerRatio = prng.range(0.3, 0.6);
  const innerRot = prng.range(-0.6, 0.6);
  const dotEvery = prng.choice([1, 1, 2]);

  // Focus shifts where the inner circles split the parent's diameter
  const ratio = Math.max(0.2, Math.min(0.8, ratioSeed + (focus - 0.5) * 0.3));
  // 1 to 7 chain circles per side
  const chainK = 1 + complexity * 6;
  // Low symmetry fades out the chain on the second side
  const secondSide = smoothstep(0.2, 0.65, symmetry);
  // The nested arbelos inside the larger inner circle grows in at high complexity
  const nested = smoothstep(0.5, 0.95, complexity);

  /**
   * Draws one arbelos inside the circle (cx, cy, radius) along direction `ang`.
   * Returns its inner circles so a second level can nest inside one of them.
   */
  const drawArbelos = (cx, cy, radius, ang, r, level, g) => {
    const cosA = Math.cos(ang), sinA = Math.sin(ang);
    // unit coords: A at x=0, B at x=1 on the parent's diameter
    const toWorld = (ux, uy) => {
      const lx = (ux - 0.5) * 2 * radius;
      const ly = uy * 2 * radius;
      return { x: cx + lx * cosA - ly * sinA, y: cy + lx * sinA + ly * cosA };
    };
    const ac = { ...toWorld(r / 2, 0), r: r * radius };
    const cb = { ...toWorld((1 + r) / 2, 0), r: (1 - r) * radius };
    // Tangent circles never get knockout gaps: they would open at every point of contact
    const strokeLevel = level === 0 ? { allowKnockout: false } : { strokeWidthOverride: 0.75, allowKnockout: false };

    addGrowingCircle(scene, ac.x, ac.y, ac.r, g, ang, { role: 'primary', zPriority: 5, ...strokeLevel });
    addGrowingCircle(scene, cb.x, cb.y, cb.r, g, ang + Math.PI, { role: level === 0 ? 'accent' : 'primary', zPriority: level === 0 ? 8 : 5, ...strokeLevel });

    const kLimit = Math.ceil(chainK);
    for (const side of [1, -1]) {
      const sideG = side === 1 ? 1 : secondSide;
      for (let n = 1; n <= kLimit; n++) {
        const growth = growthOf(n - 1, chainK) * sideG * g;
        if (growth <= 0.01) continue;
        const D = n * n * (1 - r) * (1 - r) + r;
        const ux = (r * (1 + r)) / (2 * D);
        const uy = (side * n * r * (1 - r)) / D;
        const cr = ((r * (1 - r)) / (2 * D)) * 2 * radius;
        if (cr < 1.5) continue;
        const c = toWorld(ux, uy);
        addGrowingCircle(scene, c.x, c.y, cr, growth, Math.atan2(cy - c.y, cx - c.x), {
          role: 'primary',
          zPriority: 5,
          strokeWidthOverride: level === 0 && n <= 2 ? null : 0.75,
          allowKnockout: false
        });

        // Tangency with the parent: a dot on the parent's rim
        if (level === 0 && n % dotEvery === 0 && growth > 0.6) {
          const dx = c.x - cx, dy = c.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          scene.addDot(cx + (dx / d) * radius, cy + (dy / d) * radius, 2.2 * smoothstep(0.6, 1, growth), { filled: true, role: 'node' });
        }
      }
    }
    return { ac, cb };
  };

  // Parent circle: the figure's outer shape
  scene.addCircle(0, 0, R, { role: 'secondary', zPriority: 3, allowOvershoot: true, outer: true, allowKnockout: false });
  const { ac, cb } = drawArbelos(0, 0, R, rot, ratio, 0, 1);

  // Second level nests inside whichever inner circle is larger
  const host = ac.r >= cb.r ? ac : cb;
  if (nested > 0.01) {
    drawArbelos(host.x, host.y, host.r, rot + Math.PI / 2 + innerRot, innerRatio, 1, nested);
  }

  // Tangency point of the two inner circles and the arbelos ends
  const contact = {
    x: ac.x + ((cb.x - ac.x) * ac.r) / (ac.r + cb.r),
    y: ac.y + ((cb.y - ac.y) * ac.r) / (ac.r + cb.r)
  };
  scene.addDot(contact.x, contact.y, 3.2, { filled: true, role: 'node', isGlow: true });

  if (annotations) {
    const cosA = Math.cos(rot), sinA = Math.sin(rot);
    const L = R * 1.12;
    scene.addPath([{ x: -L * cosA, y: -L * sinA }, { x: L * cosA, y: L * sinA }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    for (const t of [-1, 1]) {
      const px = t * R * cosA, py = t * R * sinA;
      scene.addTick(px - 6 * sinA, py + 6 * cosA, px + 6 * sinA, py - 6 * cosA, { role: 'annotation' });
    }
  }

  if (mode === 'cropped') {
    // Frame on the larger inner circle; the parent sweeps off the canvas
    const half = host.r * lerp(1.25, 1.05, complexity);
    scene.setBounds(
      { minX: host.x - half, minY: host.y - half, maxX: host.x + half, maxY: host.y + half },
      { minX: -R, minY: -R, maxX: R, maxY: R }
    );
  } else {
    scene.setBounds({ minX: -R, minY: -R, maxX: R, maxY: R });
  }

  return scene;
}
