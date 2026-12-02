/**
 * Generator 3: Lobes and Envelopes (Phase 1 Analytic)
 * Sub-modes:
 * - bowtie_stack: 3D circle rotating around Y-axis with non-linear caustic density
 *   u_i = sin^2((pi * i) / (2 * N)), N in [32, 64]
 * - foreshortened_stack: Stack of flatter ellipses sharing one baseline with sin^2 caustic easing
 * - rose: Multi-harmonic rose contours r(theta) = R + a*cos(k1*theta) + b*cos(k2*theta + phi)
 * - lemniscate: two lobes side by side (nested Bernoulli lemniscates) on a shared axis
 * Layer counts are fractional: the innermost layer grows out of the centre.
 */

import { Scene } from '../scene.js';
import { smoothstep, lerp, nestedScales } from './smooth.js';

export function normalizeLobesSubMode(subMode) {
  if (subMode === 'rose' || subMode === 'foreshortened_stack' || subMode === 'lemniscate') return subMode;
  return 'bowtie_stack';
}

export function generateLobes(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.75,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeLobesSubMode(subMode);
  const maxR = 230;

  if (mode === 'bowtie_stack') {
    const N = Math.round(32 + complexity * 32); // N in [32, 64]: fine steps of ~1/32
    const R = maxR * 0.92;
    const rot2D = prng.range(-Math.PI * 0.25, Math.PI * 0.25);
    // Some envelopes run wider than tall (up to ~2.2:1), like the reference plates
    const widen = prng.boolean(0.5) ? prng.range(1.3, 2.2) : 1;
    const pruneStart = symmetry < 0.65 ? Math.floor(N * 0.18) : -1;
    const pruneEnd = symmetry < 0.65 ? Math.floor(N * (0.18 + (0.65 - symmetry) * 0.35)) : -1;
    const accentIdx = Math.floor(N * 0.25);
    const widestIdx = Math.round((N - 1) * 0.5);

    for (let i = 0; i < N; i++) {
      if (i >= pruneStart && i <= pruneEnd) continue;
      // Optical caustic density: u_i = sin^2((pi * i) / (2 * N))
      const u = Math.pow(Math.sin((Math.PI * i) / (2 * Math.max(1, N - 1))), 2);
      const phi = (u - 0.5) * Math.PI * 0.94;
      const rx = Math.max(2, R * widen * Math.abs(Math.cos(phi)));
      const ry = R;
      const isAccent = (i === accentIdx || i === N - 1 - accentIdx);
      const isWidest = i === widestIdx;

      scene.addEllipse(0, 0, rx, ry, rot2D, {
        role: isAccent ? 'accent' : 'primary',
        strokeWidthOverride: isAccent ? null : 0.65,
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: isAccent || isWidest,
        outer: isWidest
      });
    }

    const sinR = Math.sin(rot2D), cosR = Math.cos(rot2D);
    const topPole = { x: R * sinR, y: -R * cosR };
    const botPole = { x: -R * sinR, y: R * cosR };
    scene.addStarNode(topPole.x, topPole.y, 5.0, 4, { role: 'node' });
    scene.addStarNode(botPole.x, botPole.y, 5.0, 4, { role: 'node' });
    // Bounds of the rotated envelope
    const hw = Math.hypot(R * widen * cosR, R * sinR);
    const hh = Math.hypot(R * widen * sinR, R * cosR);
    scene.setBounds({ minX: -hw, minY: -hh, maxX: hw, maxY: hh });
  } else if (mode === 'foreshortened_stack') {
    const N = Math.round(32 + complexity * 16); // N in [32, 48]
    const rxBase = maxR * 0.88;
    const baselineY = maxR * 0.52;
    const accentIdx = Math.floor(N * 0.65);
    const hasBase = prng.boolean(0.45);
    const baseCount = prng.rangeInt(4, 8);
    const baseGap = prng.range(9, 15);
    // Low symmetry fades out every fifth ellipse (blended, not switched)
    const thin = smoothstep(0.42, 0.62, symmetry);

    for (let i = 1; i <= N; i++) {
      const fade = i % 5 === 2 ? thin : 1;
      if (fade < 0.03) continue;
      const u = Math.pow(Math.sin((Math.PI * i) / (2 * N)), 2);
      const currentRy = Math.max(3, maxR * 0.64 * u);
      const currentRx = rxBase * (0.30 + 0.70 * u);
      const currentCy = baselineY - currentRy;
      const isAccent = (i === accentIdx);

      scene.addEllipse(0, currentCy, currentRx, currentRy, 0, {
        role: isAccent ? 'accent' : 'primary',
        strokeWidthOverride: isAccent ? null : 0.65,
        allowKnockout: false,
        zPriority: isAccent ? 8 : 5,
        opacity: fade < 1 ? fade : null,
        allowOvershoot: isAccent || i === N,
        outer: i === N
      });
    }

    // Optional stack of thin flat ellipses under the baseline
    let bottom = baselineY;
    if (hasBase) {
      for (let k = 1; k <= baseCount; k++) {
        const t = k / baseCount;
        const ry = 4 + 3 * (1 - t);
        const cy = baselineY + k * baseGap;
        scene.addEllipse(0, cy, rxBase * (1 - 0.55 * t), ry, 0, {
          role: 'secondary',
          strokeWidthOverride: 0.6,
          zPriority: 3,
          allowKnockout: false
        });
        bottom = cy + ry;
      }
    }

    scene.addDot(0, baselineY, 3.2, { filled: true, role: 'node', isGlow: true });
    scene.setBounds({ minX: -rxBase, minY: baselineY - maxR * 1.28, maxX: rxBase, maxY: bottom });
  } else if (mode === 'lemniscate') {
    // Two lobes side by side: nested Bernoulli lemniscates on a shared axis
    const stretch = prng.range(0.55, 1.25);
    const rot = prng.boolean(0.6) ? 0 : prng.range(-0.3, 0.3);
    const twist = prng.boolean(0.5) ? prng.range(-0.06, 0.06) : 0;
    const a = maxR * 1.05;
    // Low symmetry shrinks one lobe
    const lopsided = 1 - (1 - symmetry) * 0.4;
    // Focus pulls the inner layers toward the crossing point
    const layers = nestedScales(3 + complexity * 7);
    const cosR = Math.cos(rot), sinR = Math.sin(rot);
    const place = (p) => ({ x: p.x * cosR - p.y * sinR, y: p.x * sinR + p.y * cosR });

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    layers.forEach((scale0, l) => {
      const scale = Math.pow(scale0, 0.6 + focus * 0.9);
      const pts = [];
      const steps = 180;
      for (let s = 0; s < steps; s++) {
        const t = (s / steps) * Math.PI * 2;
        const den = 1 + Math.sin(t) * Math.sin(t);
        let x = (a * scale * Math.cos(t)) / den;
        let y = (a * scale * stretch * Math.sin(t) * Math.cos(t)) / den;
        if (x > 0) { x *= lopsided; y *= lopsided; }
        const tw = twist * l;
        const p = place({ x: x * Math.cos(tw) - y * Math.sin(tw), y: x * Math.sin(tw) + y * Math.cos(tw) });
        pts.push(p);
        if (l === 0) {
          minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
        }
      }
      const isAccent = l === 0;
      scene.addPath(pts, {
        role: isAccent ? 'accent' : 'primary',
        isClosed: true,
        strokeWidthOverride: isAccent ? null : 0.75,
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: isAccent,
        outer: isAccent
      });
    });

    // Shared axis through both lobes, with a short cross tick at the crossing point
    const axisLen = (maxX - minX) * 0.62;
    if (annotations) {
      scene.addPath([place({ x: -axisLen, y: 0 }), place({ x: axisLen, y: 0 })], { role: 'annotation', isPolygonal: true, zPriority: 2 });
    }
    scene.addPath([place({ x: 0, y: -22 }), place({ x: 0, y: 22 })], { role: 'primary', isPolygonal: true, zPriority: 5 });
    const tipL = place({ x: -a, y: 0 });
    const tipR = place({ x: a * lopsided, y: 0 });
    scene.addDot(tipL.x, tipL.y, 2.6, { filled: true, role: 'node' });
    scene.addDot(tipR.x, tipR.y, 2.6, { filled: true, role: 'node' });
    scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });
    if (annotations) {
      for (let k = -4; k <= 4; k++) {
        if (k === 0) continue;
        const x = (k / 4) * axisLen * 0.9;
        const p1 = place({ x, y: -5 }), p2 = place({ x, y: 5 });
        scene.addTick(p1.x, p1.y, p2.x, p2.y, { role: 'annotation' });
      }
    }
    scene.setBounds({ minX, minY, maxX, maxY });
  } else {
    // rose
    const k1 = prng.choice([2, 3, 4, 5]);
    const k2 = prng.choice([k1 * 2, k1 + 1, k1 + 2]);
    const phiRandom = prng.range(0.25, Math.PI * 0.75);
    const baseRot = prng.range(0, Math.PI * 2);
    const arcStart = prng.range(0, Math.PI * 0.5);
    // Layers turn slightly against each other, so they aren't plain scaled copies
    const layerTwist = prng.boolean(0.55) ? prng.range(-0.12, 0.12) : 0;

    // Symmetry blends the harmonic phase, the second harmonic and the open/closed curve
    const asym = 1 - smoothstep(0.55, 0.9, symmetry);
    const phi = phiRandom * asym;
    const RBase = maxR * 0.42;
    const aBase = maxR * (0.36 + 0.14 * focus);
    const bBase = maxR * lerp(0.10, 0.15, asym);
    const arcSpan = Math.PI * (1.2 + 0.8 * smoothstep(0, 0.6, symmetry));
    const partialArc = arcSpan < Math.PI * 2 - 0.01;

    // 3 to 7 layers; the innermost grows out of the centre
    const layers = nestedScales(3 + complexity * 4);

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    layers.forEach((scale, l) => {
      const points = [];
      const steps = 160;
      const tw = layerTwist * l;
      for (let s = 0; s <= steps; s++) {
        if (!partialArc && s === steps) break;
        const theta = arcStart + (s / steps) * arcSpan;
        const r = scale * (RBase + aBase * Math.cos(k1 * theta) + bBase * Math.cos(k2 * theta + phi));
        const ang = theta + baseRot + tw;
        const pt = { x: r * Math.cos(ang), y: r * Math.sin(ang) };
        points.push(pt);
        if (l === 0) {
          minX = Math.min(minX, pt.x); minY = Math.min(minY, pt.y);
          maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y);
        }
      }
      const isAccent = (l === 0);
      scene.addPath(points, {
        role: isAccent ? 'accent' : 'primary',
        isClosed: !partialArc,
        strokeWidthOverride: isAccent ? null : 0.8,
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: partialArc || isAccent,
        outer: isAccent && !partialArc
      });
    });

    for (let t = 0; t < k1; t++) {
      const theta = (t / k1) * Math.PI * 2;
      if (partialArc && (theta < arcStart || theta > arcStart + arcSpan)) continue;
      const r = RBase + aBase * Math.cos(k1 * theta) + bBase * Math.cos(k2 * theta + phi);
      const pt = { x: r * Math.cos(theta + baseRot), y: r * Math.sin(theta + baseRot) };
      scene.addDot(pt.x, pt.y, 2.6, { filled: true, role: 'node' });
    }

    scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });
    scene.setBounds({ minX, minY, maxX, maxY });
  }

  if (annotations) {
    const b = scene.coreBounds;
    scene.addPath([{ x: b.minX, y: 0 }, { x: b.maxX, y: 0 }], {
      role: 'annotation',
      isPolygonal: true,
      zPriority: 1
    });
  }

  return scene;
}
