/**
 * Generator 1: Rosettes and Circle Lattices (Phase 1 Analytic)
 * Sub-modes:
 * - tangent_rings: Exact non-overlapping tangent circle rings r = R_ring * sin(pi/N)
 *   with deterministic vertex nodes / concave stars at 100% or alternating 50% of cusps.
 * - seed_of_life: overlapping circle lattice. Square (3x3 grid or 2x2 quatrefoil, by seed) below
 *   Symmetry 0.5, hexagonal flower above. Outer ring solid or broken into arcs, one crescent accent.
 * Rings and circles added by Complexity fade in gradually instead of popping in.
 */

import { Scene } from '../scene.js';
import { Vec2 } from '../math.js';
import { smoothstep, lerp, growthOf, addGrowingCircle } from './smooth.js';

export function circleIntersections(c1, c2) {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  const eps = 1e-4;
  if (d < eps || d > c1.r + c2.r + eps || d < Math.abs(c1.r - c2.r) - eps) return [];
  const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, c1.r * c1.r - a * a));
  const px = c1.x + (a * dx) / d;
  const py = c1.y + (a * dy) / d;
  if (h < 1e-3) return [{ x: px, y: py }];
  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  return [{ x: px + rx, y: py + ry }, { x: px - rx, y: py - ry }];
}

export function normalizeRosetteSubMode(subMode) {
  if (subMode === 'seed_of_life') return 'seed_of_life';
  return 'tangent_rings';
}

export function generateRosette(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.75,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeRosetteSubMode(subMode);
  const maxR = 240;

  const emitCircle = (cx, cy, r, opts = {}) => {
    if (r < 2) return;
    scene.addCircle(cx, cy, r, opts);
  };

  if (mode === 'seed_of_life') {
    // Structural choices are drawn up front so the sliders never reshuffle them
    const crescentStart = prng.range(0, Math.PI * 2);
    const crescentSpan = Math.PI * prng.range(0.45, 0.9);
    const squareStyle = prng.boolean(0.5) ? 'quatrefoil' : 'grid';
    const brokenRing = prng.boolean(0.45);
    const brokenCount = prng.rangeInt(3, 6);
    const brokenGap = prng.range(0.12, 0.3);
    const ringStart = prng.range(0, Math.PI * 2);
    // By seed: lattice turn, how far the circles overlap, whether a ring encloses the figure,
    // and which circle carries the accent when no ring does
    const turn = prng.boolean(0.4) ? 0 : prng.range(0, Math.PI / 2);
    const overlap = prng.boolean(0.4) ? 1 : prng.range(0.72, 1.4);
    const ringed = prng.boolean(0.55);
    const accentPick = prng.range(0, 1);

    // Square <-> hex is the one switch that can't blend: it's declared in STEP_POINTS
    const useHex = symmetry >= 0.5;
    const cellR = maxR * (0.42 - 0.08 * complexity);
    const spacing = cellR * (useHex ? 1.0 : 1.05) * overlap;
    const circles = []; // { x, y, r, g }  g = growth 0..1

    let outerR;
    if (useHex) {
      // 6-fold flower: center + ring 1; ring 2 grows in with complexity
      const ring2 = smoothstep(0.2, 0.6, complexity);
      circles.push({ x: 0, y: 0, r: cellR, g: 1 });
      for (let ring = 1; ring <= 2; ring++) {
        const g = ring === 1 ? 1 : ring2;
        if (g <= 0.01) continue;
        const count = 6 * ring;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const dist = ring === 1 ? spacing : (i % 2 === 0 ? spacing * 2 : spacing * Math.sqrt(3));
          circles.push({ x: dist * Math.cos(ang), y: dist * Math.sin(ang), r: cellR, g });
        }
      }
      outerR = lerp(spacing + cellR, spacing * 2 + cellR, ring2);
    } else if (squareStyle === 'grid') {
      // 3x3 lattice: the centre cross is always there, the corners grow in
      const corners = smoothstep(0.05, 0.6, complexity);
      for (let gx = -1; gx <= 1; gx++) {
        for (let gy = -1; gy <= 1; gy++) {
          const isCorner = gx !== 0 && gy !== 0;
          const g = isCorner ? corners : 1;
          if (g > 0.01) circles.push({ x: gx * spacing, y: gy * spacing, r: cellR, g });
        }
      }
      outerR = lerp(spacing + cellR, spacing * Math.SQRT2 + cellR * 0.65, corners);
    } else {
      // 2x2 quatrefoil: four circles through the centre; a diagonal set grows in to make eight petals
      const petals = smoothstep(0.35, 0.9, complexity);
      const d = cellR * 0.95;
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        circles.push({ x: d * Math.cos(ang), y: d * Math.sin(ang), r: d, g: 1 });
      }
      if (petals > 0.01) {
        for (let i = 0; i < 4; i++) {
          const ang = Math.PI / 4 + (i / 4) * Math.PI * 2;
          circles.push({ x: d * Math.cos(ang), y: d * Math.sin(ang), r: d, g: petals });
        }
      }
      outerR = d * 2 * 1.12;
      // Concentric guide rings tighten in as complexity rises
      const inner = smoothstep(0.15, 0.7, complexity);
      addGrowingCircle(scene, 0, 0, d * 0.55, inner, ringStart, { role: 'secondary', zPriority: 3 });
      addGrowingCircle(scene, 0, 0, d * 2 * 1.04, inner, ringStart + 1, { role: 'secondary', strokeWidthOverride: 0.7, zPriority: 3 });
    }

    const ct = Math.cos(turn), st = Math.sin(turn);
    for (const c of circles) Object.assign(c, { x: c.x * ct - c.y * st, y: c.x * st + c.y * ct });
    const settled = circles.filter((c) => c.g >= 0.999);
    const accentCircle = ringed ? null : circles[Math.floor(accentPick * Math.min(4, settled.length))];
    for (const c of circles) {
      const isAccent = c === accentCircle;
      addGrowingCircle(scene, c.x, c.y, c.r, c.g, 0, {
        role: isAccent ? 'accent' : 'primary',
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: !ringed
      });
    }

    // Outer ring: solid, or broken into arcs with gaps
    if (!ringed) {
      // The circles stand alone, as in the lattice plates
    } else if (brokenRing) {
      const step = (Math.PI * 2) / brokenCount;
      for (let i = 0; i < brokenCount; i++) {
        const a0 = ringStart + i * step;
        scene.addArc(0, 0, outerR, outerR, a0, a0 + step * (1 - brokenGap), 0, { role: 'secondary', zPriority: 3 });
      }
    } else {
      emitCircle(0, 0, outerR, { role: 'secondary', zPriority: 3, allowOvershoot: true, outer: true });
    }

    if (ringed) {
      scene.addArc(0, 0, outerR, outerR, crescentStart, crescentStart + crescentSpan, 0, {
        role: 'accent',
        zPriority: 8
      });
    }

    // Intersection dots fade in as the circles that make them finish growing
    const intersections = [];
    for (let i = 0; i < circles.length; i++) {
      for (let j = i + 1; j < circles.length; j++) {
        const g = Math.min(circles[i].g, circles[j].g);
        for (const h of circleIntersections(circles[i], circles[j])) {
          const existing = intersections.find(u => Vec2.dist(u, h) < 4);
          if (existing) existing.g = Math.max(existing.g, g);
          else intersections.push({ x: h.x, y: h.y, g });
        }
      }
    }
    for (const tp of intersections) {
      const r = 2.2 * smoothstep(0.55, 1, tp.g);
      if (r > 0.3 && Math.hypot(tp.x, tp.y) > 3) scene.addDot(tp.x, tp.y, r, { filled: true, role: 'node' });
    }

    scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });

    const bound = outerR * 1.04;
    scene.setBounds({ minX: -bound, minY: -bound, maxX: bound, maxY: bound });
  } else {
    // tangent_rings: exact mutual tangency r = R * sin(pi/N) / (1 + sin(pi/N))
    const rotOffset = prng.range(0, Math.PI * 2);
    const useStars = prng.boolean(0.5);
    const baseN = prng.choice([4, 5, 6, 6, 7, 8, 8, 10, 12, 16]);
    const twistDir = prng.boolean(0.5) ? 1 : -1;

    // 1 to 3 rings; the next ring fades in as complexity rises
    const rings = 1 + complexity * 2;
    // Low symmetry twists each inner ring and thins out every other cusp node
    const twist = (1 - symmetry) * twistDir;
    const oddCusp = smoothstep(0.45, 0.8, symmetry);

    emitCircle(0, 0, maxR, { role: 'accent', zPriority: 8, allowOvershoot: true, outer: true });

    let currentR = maxR;
    for (let ringIdx = 0; ringIdx < Math.ceil(rings); ringIdx++) {
      const g = growthOf(ringIdx, rings);
      if (g <= 0.01 || currentR < 32) break;
      const N = Math.max(4, baseN - ringIdx * 2);
      const sinHalf = Math.sin(Math.PI / N);
      const r = (currentR * sinHalf) / (1 + sinHalf);
      const R_ring = currentR - r;
      const ringRot = rotOffset + ringIdx * twist * (Math.PI / N);

      for (let i = 0; i < N; i++) {
        const ang = ringRot + (i / N) * Math.PI * 2;
        const cx = R_ring * Math.cos(ang);
        const cy = R_ring * Math.sin(ang);
        addGrowingCircle(scene, cx, cy, r, g, ang + Math.PI, { role: 'primary', zPriority: 5 });

        const cuspAng = ang + Math.PI / N;
        const cuspW = (i % 2 === 0 ? 1 : oddCusp) * smoothstep(0.6, 1, g);
        if (cuspW > 0.05) {
          const cuspDist = Math.sqrt(Math.max(0, R_ring * R_ring - r * r));
          const cuspPt = { x: cuspDist * Math.cos(cuspAng), y: cuspDist * Math.sin(cuspAng) };
          if (useStars && i % 2 === 0) {
            scene.addStarNode(cuspPt.x, cuspPt.y, 4.5 * cuspW, 4, { role: 'node' });
          } else {
            scene.addDot(cuspPt.x, cuspPt.y, 2.2 * cuspW, { filled: true, role: 'node' });
          }
        }
      }

      const innerBoundary = currentR - 2 * r;
      if (innerBoundary > 18) {
        addGrowingCircle(scene, 0, 0, innerBoundary, g, ringRot, { role: 'secondary', zPriority: 3 });
      }
      currentR = innerBoundary * (0.94 - 0.08 * focus);
    }

    scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });
    scene.setBounds({ minX: -maxR, minY: -maxR, maxX: maxR, maxY: maxR });
  }

  if (annotations) {
    const guideR = maxR * 1.08;
    emitCircle(0, 0, guideR, { role: 'annotation', zPriority: 1 });
    scene.addPath([{ x: -guideR, y: 0 }, { x: guideR, y: 0 }], {
      role: 'annotation',
      isPolygonal: true,
      zPriority: 1
    });
    scene.addPath([{ x: 0, y: -guideR }, { x: 0, y: guideR }], {
      role: 'annotation',
      isPolygonal: true,
      zPriority: 1
    });
  }

  return scene;
}
