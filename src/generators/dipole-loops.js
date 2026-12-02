/**
 * Generator 10: Dipole Loops (closed field loops)
 * Sub-modes:
 * - dipole: nested closed loops of a magnetic dipole, r = k·sin²θ, in two mirrored lobes
 *   meeting at the source, with a divider rule through the middle.
 * - split: the two lobe groups held apart from the divider, with a lens-shaped opening
 *   between them, like the reference plates (loops above and below a horizontal rule). Both
 *   still close onto the one shared source, so the figure keeps a single focal point.
 *
 * Loops are nested by k. The count is fractional: the smallest loop grows out of the source.
 */

import { Scene } from '../scene.js';
import { smoothstep, lerp, nestedScales } from './smooth.js';

export function normalizeDipoleSubMode(subMode) {
  if (subMode === 'split') return 'split';
  return 'dipole';
}

export function generateDipoleLoops(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.7,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeDipoleSubMode(subMode);
  const kMax = 240;
  const vertical = prng.boolean(0.5);
  const tilt = prng.boolean(0.6) ? 0 : prng.range(-0.25, 0.25);
  const lean = prng.range(-1, 1);
  const hasCore = prng.boolean(0.6);

  // 5 to 14 loops per lobe
  const loops = nestedScales(5 + complexity * 9);
  // Focus packs the loops toward the source
  const spacingPow = lerp(0.7, 1.8, focus);
  // Low symmetry: the second lobe shrinks and leans
  const asym = 1 - symmetry;
  const lobeScale = [1, 1 - asym * 0.35];
  const lobeLean = [0, lean * asym * 0.35];
  const gap = mode === 'split' ? kMax * 0.3 : 0;

  // Axis runs along local y; the divider along local x
  const axisRot = (vertical ? 0 : Math.PI / 2) + tilt;
  const cosR = Math.cos(axisRot), sinR = Math.sin(axisRot);
  const place = (p) => ({ x: p.x * cosR - p.y * sinR, y: p.x * sinR + p.y * cosR });

  let ext = 0;
  for (let lobe = 0; lobe < 2; lobe++) {
    const sign = lobe === 0 ? -1 : 1; // lobe 0 on -x side of the axis, lobe 1 on +x
    loops.forEach((s, l) => {
      const k = kMax * Math.pow(s, spacingPow) * lobeScale[lobe];
      if (k < 2) return;
      const pts = [];
      const steps = 120;
      // Small loops get a smaller opening, so a loop growing in from the source never pops
      const loopGap = gap * Math.min(1, k / (kMax * 0.3));
      for (let st = 0; st < steps; st++) {
        const th = (st / steps) * Math.PI;
        const r = k * Math.sin(th) * Math.sin(th);
        // field line in the half-plane x * sign > 0; the source sits at the origin.
        // Split pushes the lobe off the divider, fading to nothing at the source (sinθ → 0).
        // The root makes the push rise quickly, so the lobes leave the source at an angle
        // and leave a clear lens-shaped opening along the divider
        let x = sign * (r * Math.sin(th) + loopGap * Math.pow(Math.sin(th), 0.55));
        let y = r * Math.cos(th);
        const ln = lobeLean[lobe] * (Math.abs(x) / kMax);
        y += ln * kMax * 0.5;
        pts.push(place({ x, y }));
      }
      ext = Math.max(ext, k + gap); // x = k·sin³θ peaks at k
      const isAccent = l === 0;
      scene.addPath(pts, {
        role: isAccent ? 'accent' : 'primary',
        isClosed: true,
        strokeWidthOverride: isAccent ? null : 0.75,
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: isAccent,
        outer: isAccent && lobe === 0
      });
    });
  }

  // Divider rule across the axis, through the source (or the gap)
  // (in split mode it is part of the figure; otherwise it is an axis, drawn only with annotations)
  const span = kMax * 0.5;
  if (mode === 'split' || annotations) {
    scene.addPath([place({ x: 0, y: -span * 1.25 }), place({ x: 0, y: span * 1.25 })], {
      role: mode === 'split' ? 'primary' : 'annotation',
      isPolygonal: true,
      zPriority: mode === 'split' ? 5 : 2
    });
  }

  // The source: a short bar magnet along the axis, or a glowing node
  if (hasCore) {
    const barLen = lerp(26, 46, complexity);
    scene.addPath([place({ x: 0, y: -barLen }), place({ x: 0, y: barLen })], {
      role: 'accent',
      isPolygonal: true,
      strokeWidthOverride: 3.2,
      zPriority: 9,
      allowOvershoot: false
    });
  }
  scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });

  if (annotations) {
    for (let t = -4; t <= 4; t++) {
      if (t === 0) continue;
      const yy = (t / 4) * span;
      const a = place({ x: -5, y: yy }), b = place({ x: 5, y: yy });
      scene.addTick(a.x, a.y, b.x, b.y, { role: 'annotation' });
    }
    const L = ext * 1.15;
    scene.addPath([place({ x: -L, y: 0 }), place({ x: L, y: 0 })], { role: 'annotation', isPolygonal: true, zPriority: 1 });
  }

  // Bounds: loops reach |x| = k + gap across the axis; the divider rule sets the height
  const corners = [
    place({ x: -ext, y: -span * 1.25 }), place({ x: ext, y: -span * 1.25 }),
    place({ x: -ext, y: span * 1.25 }), place({ x: ext, y: span * 1.25 })
  ];
  scene.setBounds({
    minX: Math.min(...corners.map(c => c.x)),
    minY: Math.min(...corners.map(c => c.y)),
    maxX: Math.max(...corners.map(c => c.x)),
    maxY: Math.max(...corners.map(c => c.y))
  });
  return scene;
}
