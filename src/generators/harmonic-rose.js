/**
 * Generator 13: Harmonic Roses
 * Sub-modes:
 * - d_lobes: two lobes facing outward (left and right). Every layer passes through the centre,
 *   leaving it at an angle, so the inner curves cross in an X and nest into petal pairs.
 *   Dots mark the far tips on the horizontal axis.
 * - wave_train: several harmonics under one envelope that closes to a point at both ends,
 *   crossing each other along the horizontal axis.
 *
 * Axes and crosshairs are annotation: drawn only when Annotations is on.
 */

import { Scene } from '../scene.js';
import { drawPose } from './pose.js';
import { smoothstep, lerp, clamp01, nestedScales, predraw } from './smooth.js';

export function normalizeHarmonicRoseSubMode(subMode) {
  if (subMode === 'wave_train') return 'wave_train';
  return 'd_lobes';
}

function bump(b, x, y) {
  b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
  b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
}

export function generateHarmonicRose(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.8,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeHarmonicRoseSubMode(subMode);
  const asym = 1 - smoothstep(0.45, 0.9, symmetry);
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  if (mode === 'd_lobes') {
    // r(θ) = A · cos(θ·π/(2β))^m on |θ| < β: a lobe that leaves the centre at ±β.
    // Small m gives a boxy D, large m a pointed petal (Focus)
    const A = 250;
    const m = lerp(0.2, 1.1, focus);
    // By seed: two lobes (usually), three or four; how wide they open; the pose
    const lobes = prng.choice([2, 2, 2, 3, 4]);
    const open = Math.min(1, 2.05 / lobes);
    const betaOuter = prng.range(1.0, 1.52) * open;
    const betaInner = prng.range(0.35, 0.65) * open;
    const pose = drawPose(prng);
    const lopsided = 1 - asym * prng.range(0.2, 0.35);
    const lean = prng.range(-1, 1) * asym * 0.18;
    const layers = nestedScales(2 + complexity * 3);
    const steps = 44;

    for (let lobe = 0; lobe < lobes; lobe++) {
      const side = lobe % 2 === 0 ? 1 : -1;
      const dir = pose + (lobe / lobes) * Math.PI * 2 + lean * side;
      const sideScale = side === 1 ? 1 : lopsided;
      layers.forEach((s, l) => {
        // Outer layers are wide and long; inner ones narrow toward a thin petal
        const beta = lerp(betaInner, betaOuter, s);
        const len = A * sideScale * lerp(0.4, 1, s);
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const th = -beta + (i / steps) * 2 * beta;
          const r = len * Math.pow(Math.max(0, Math.cos((th * Math.PI) / (2 * beta))), m);
          const ang = th + dir;
          const x = r * Math.cos(ang), y = r * Math.sin(ang);
          pts.push({ x, y });
          bump(b, x, y);
        }
        const isAccent = l === 0;
        scene.addPath(pts, {
          role: isAccent ? 'accent' : 'primary',
          isClosed: true,
          zPriority: isAccent ? 8 : 5,
          allowOvershoot: isAccent,
          outer: isAccent,
          opacity: s < 0.2 ? clamp01(s / 0.2) : null
        });
      });
      const tipX = Math.cos(dir) * A * sideScale * 1.1;
      const tipY = Math.sin(dir) * A * sideScale * 1.1;
      scene.addDot(tipX, tipY, 4.5, { filled: true, role: 'node' });
      bump(b, tipX, tipY);
    }
    scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });

    if (annotations) {
      const L = A * 1.22;
      scene.addPath([{ x: -L, y: 0 }, { x: L, y: 0 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
      scene.addPath([{ x: 0, y: -26 }, { x: 0, y: 26 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  } else {
    // wave_train: several harmonics y = A·env(x)·sin(k·x + φ) under one envelope that closes
    // to a point at both ends, crossing each other along the axis
    const halfW = 300;
    const A = 110;
    const nWaves = 2 + complexity * 3;
    const baseK = lerp(1.5, 3.5, focus);
    const waves = predraw(prng, 5, (p, i) => ({ k: baseK * (1 + i * p.range(0.35, 0.6)), ph: p.range(0, Math.PI * 2), amp: p.range(0.6, 1) }));
    const lean = prng.range(-1, 1) * asym * 0.35;
    const n = 90;
    for (let w = 0; w < Math.ceil(nWaves - 1e-9); w++) {
      const g = clamp01(nWaves - w);
      const wv = waves[w];
      // High symmetry lines the phases up so the waves cross on the centre line
      const ph = lerp(w % 2 === 0 ? 0 : Math.PI, wv.ph, asym);
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * 2 - 1;
        const env = Math.sin(((u + 1) / 2) * Math.PI) * (1 + lean * u);
        const x = u * halfW;
        const y = A * wv.amp * env * Math.sin(wv.k * Math.PI * u + ph);
        pts.push({ x, y });
        bump(b, x, y);
      }
      scene.addPath(pts, { role: w === 0 ? 'accent' : 'primary', zPriority: w === 0 ? 8 : 5, reachEnds: 'both', opacity: g < 1 ? g : null });
    }
    bump(b, -halfW, -A); bump(b, halfW, A);
    scene.addDot(-halfW, 0, 3, { filled: true, role: 'node' });
    scene.addDot(halfW, 0, 3, { filled: true, role: 'node' });

    if (annotations) {
      const L = halfW * 1.08;
      scene.addPath([{ x: -L, y: 0 }, { x: L, y: 0 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
      scene.addPath([{ x: 0, y: -A * 1.25 }, { x: 0, y: A * 1.25 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
      scene.addArrow(L, 0, 0, 6, { role: 'annotation' });
    }
  }

  scene.setBounds(b);
  return scene;
}
