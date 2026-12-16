/**
 * Generator 16: Field Plates (analytic field-line constructions)
 * Sub-modes:
 * - framed_fan: inside a rectangular frame, field lines fan out of a pole on the top edge
 *   and bend outward as they fall, crossed by equipotential arcs centred on the pole.
 * - pole_globe: a disk crossed by the bipolar construction: field circles through a pole
 *   near the top and a pole on the bottom rim (longitudes), and the Apollonian circles
 *   around the upper pole (latitudes), all clipped to the disk.
 * - tangent_dipole: two mirrored halves across a bold rule. Each is a family of circles all
 *   tangent at one pole, bunching toward it, with open field arcs rising out to the sides.
 * - bipolar: two poles with both circle families: field circles through both poles and the
 *   Apollonian (equipotential) circles nested around each pole.
 *
 * Bipolar maths, poles at (0, ±a): field circles are centred (k, 0) with radius √(a² + k²);
 * Apollonian circles are centred (0, ±a·coth τ) with radius a / sinh τ.
 *
 * complexity: lines and circles. focus: pole spacing / how tightly lines bunch.
 * symmetry: even and mirrored vs. skewed. Axes are annotation (Annotations on only).
 */

import { Scene } from '../scene.js';
import { drawPose, rotateScene } from './pose.js';
import { smoothstep, lerp, clamp01, predraw } from './smooth.js';

export function normalizeFieldPlatesSubMode(subMode) {
  if (subMode === 'pole_globe' || subMode === 'tangent_dipole' || subMode === 'bipolar') return subMode;
  return 'framed_fan';
}

function bump(b, x, y) {
  b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
  b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
}

/** Splits points into the runs that satisfy `inside` (a closed loop joins across its seam). */
function clipRuns(points, inside, closed) {
  const runs = [];
  let run = [];
  for (const p of points) {
    if (inside(p)) run.push(p);
    else { if (run.length >= 2) runs.push(run); run = []; }
  }
  if (run.length >= 2) runs.push(run);
  if (closed && runs.length > 1 && inside(points[0]) && inside(points[points.length - 1])) {
    const last = runs.pop();
    runs[0] = last.concat(runs[0]);
  }
  return runs;
}

/** A circle clipped by `inside`: whole circles stay analytic, cut ones become open runs. */
function addClippedCircle(scene, cx, cy, r, inside, opts, n = 96) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  if (pts.every(inside)) { scene.addCircle(cx, cy, r, opts); return pts; }
  const runs = clipRuns(pts.concat([pts[0]]), inside, true);
  for (const run of runs) scene.addPath(thin(run, 2), { reachEnds: 'none', ...opts });
  return runs.flat();
}

function thin(pts, k) {
  if (pts.length < 8) return pts;
  const out = [];
  for (let i = 0; i < pts.length; i += k) out.push(pts[i]);
  if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
  return out;
}

export function generateFieldPlates(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.6,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeFieldPlatesSubMode(subMode);
  const asym = 1 - smoothstep(0.45, 0.9, symmetry);
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  // Every plate can come upright, on its side, upside down or (circular and open ones) tilted
  const pose = drawPose(prng, { flip: true });

  if (mode === 'framed_fan') {
    const W = 300, H = prng.range(120, 230);
    scene.addPath([{ x: -W, y: -H }, { x: W, y: -H }, { x: W, y: H }, { x: -W, y: H }], {
      role: 'accent', isClosed: true, isPolygonal: true, zPriority: 9, allowOvershoot: true, outer: true
    });
    bump(b, -W, -H); bump(b, W, H);
    const inside = (p) => Math.abs(p.x) <= W + 0.01 && Math.abs(p.y) <= H + 0.01;
    const P = { x: prng.range(-1, 1) * asym * W * 0.25, y: -H };
    const reachR = Math.hypot(W + Math.abs(P.x), 2 * H) * 1.05;
    // Field lines: rays out of the pole that bend away from the vertical as they fall
    const bend = lerp(0.15, 0.6, focus);
    const nRays = 9 + complexity * 14;
    const skew = prng.range(-1, 1) * asym * 0.25;
    for (let i = 0; i < Math.ceil(nRays - 1e-9); i++) {
      const g = clamp01(nRays - i);
      const th0 = ((i + 0.5) / nRays) * Math.PI;
      const pts = [];
      for (let s = 0; s <= 40; s++) {
        const r = (s / 40) * reachR;
        const th = th0 + bend * (th0 - Math.PI / 2 + skew) * (r / reachR);
        pts.push({ x: P.x + r * Math.cos(th), y: P.y + r * Math.sin(th) });
      }
      const run = clipRuns(pts, inside, false)[0];
      if (!run) continue;
      scene.addPath(thin(run, 2), { role: 'primary', zPriority: 5, reachEnds: 'none', allowOvershoot: false, opacity: g < 1 ? g : null });
    }
    // Equipotential arcs around the pole
    const nArcs = 3 + complexity * 4;
    for (let k = 0; k < Math.ceil(nArcs - 1e-9); k++) {
      const g = clamp01(nArcs - k);
      const r = reachR * Math.pow((k + 1) / (nArcs + 1), lerp(1.0, 1.5, focus));
      addClippedCircle(scene, P.x, P.y, r, inside, { role: 'primary', zPriority: 4, allowOvershoot: false, opacity: g < 1 ? g : null }, 72);
    }
    // A cluster of sinks along the top edge at the pole
    const sinks = predraw(prng, 5, (p) => p.range(-1, 1));
    sinks.forEach((u, i) => scene.addDot(P.x + u * 26, -H + 6 + (i % 2) * 7, i === 0 ? 5 : 3, { filled: true, role: 'node', isGlow: i === 0 }));
    if (annotations) {
      scene.addPath([{ x: P.x, y: -H }, { x: P.x, y: H }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  } else if (mode === 'pole_globe') {
    const Rd = 240;
    scene.addCircle(0, 0, Rd, { role: 'accent', zPriority: 9, allowOvershoot: true, outer: true });
    bump(b, -Rd, -Rd); bump(b, Rd, Rd);
    const inside = (p) => p.x * p.x + p.y * p.y <= Rd * Rd + 0.01;
    // Poles: P near the top, Q on the bottom rim; the construction runs along their axis
    const yP = -Rd * Math.min(0.82, Math.max(0.1, lerp(0.3, 0.7, focus) + prng.range(-0.2, 0.15)));
    const latSpread = prng.range(1.3, 2.4);
    const yQ = Rd;
    const a = (yQ - yP) / 2, m = (yP + yQ) / 2;
    const lean = prng.range(-1, 1) * asym * 0.25;
    // Field circles through both poles (centres on the perpendicular bisector)
    const nField = 6 + complexity * 10;
    for (let i = 0; i < Math.ceil(nField - 1e-9); i++) {
      const g = clamp01(nField - i);
      const phi = ((i + 0.5) / nField) * Math.PI + lean;
      const k = a / Math.tan(phi);
      const r = Math.hypot(a, k);
      // Near-straight circles (huge r) fade out instead of vanishing at a cut-off
      const op = g * (1 - smoothstep(Rd * 4, Rd * 12, r));
      if (op <= 0.01) continue;
      addClippedCircle(scene, k, m, r, inside, { role: 'primary', zPriority: 5, allowOvershoot: false, opacity: op < 1 ? op : null }, 120);
    }
    // Apollonian circles around the upper pole
    const nLat = 3 + complexity * 4;
    for (let j = 0; j < Math.ceil(nLat - 1e-9); j++) {
      const g = clamp01(nLat - j);
      const tau = 0.35 + (j / nLat) * latSpread;
      const cy = m - a / Math.tanh(tau);
      const r = a / Math.sinh(tau);
      addClippedCircle(scene, 0, cy, r, inside, { role: 'secondary', zPriority: 4, allowOvershoot: false, opacity: g < 1 ? g : null }, 96);
    }
    scene.addDot(0, yP, 5, { filled: true, role: 'node', isGlow: true });
    scene.addDot(0, yQ, 3, { filled: true, role: 'node' });
    if (annotations) {
      scene.addPath([{ x: 0, y: -Rd }, { x: 0, y: Rd }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  } else if (mode === 'tangent_dipole') {
    const gap = 8;
    const lift = prng.range(10, 58);
    // Rings squash or stretch along the dipole axis and still all touch at the pole
    const squash = prng.range(0.68, 1.15);
    const Rmax = 140;
    const bunch = lerp(1.0, 2.6, focus) * prng.range(0.7, 1.25);
    const lower = 1 - asym * prng.range(0.18, 0.32);
    const nRings = 4 + complexity * 6;
    const nArcs = 1 + complexity * 2;
    const arcR = predraw(prng, 3, (p) => p.range(0.9, 1.1));
    for (const side of [-1, 1]) { // −1 = top half, +1 = bottom half
      const sc = side === -1 ? 1 : lower;
      const P = { x: 0, y: side * (gap + lift) };
      // Rings tangent at P, growing away from the rule, bunched toward the pole
      for (let l = 0; l < Math.ceil(nRings - 1e-9); l++) {
        const g = clamp01(nRings - l);
        const s = Math.pow(1 - l / nRings, bunch);
        const r = Rmax * sc * s;
        if (r < 1) continue;
        scene.addEllipse(0, P.y + side * r * squash, r, r * squash, 0, {
          role: l === 0 ? 'accent' : 'primary', zPriority: l === 0 ? 8 : 5,
          allowOvershoot: l === 0, outer: l === 0, opacity: g < 1 ? g : null
        });
      }
      // Open field arcs: bigger circles tangent at P, drawn only out at the sides
      for (let k = 0; k < Math.ceil(nArcs - 1e-9); k++) {
        const g = clamp01(nArcs - k);
        const R = Rmax * sc * (1.8 + k * 0.9) * arcR[k];
        const cy = P.y + side * R;
        const span = Math.asin(Math.min(1, (Rmax * sc * 1.5) / R));
        const gapA = Math.asin(Math.min(1, (Rmax * sc * 0.7) / R));
        const base = side === -1 ? Math.PI / 2 : -Math.PI / 2; // the point of the circle at P
        for (const dir of [-1, 1]) {
          const a0 = base + dir * gapA, a1 = base + dir * span;
          scene.addArc(0, cy, R, R, Math.min(a0, a1), Math.max(a0, a1), 0, {
            role: 'primary', zPriority: 5, reachEnds: dir === 1 ? (side === -1 ? 'start' : 'end') : (side === -1 ? 'end' : 'start'),
            opacity: g < 1 ? g : null
          });
          const ex = R * Math.cos(a1), ey = cy + R * Math.sin(a1);
          bump(b, ex, ey);
        }
      }
      scene.addDot(0, P.y, 4.5, { filled: true, role: 'node', isGlow: true });
      bump(b, -Rmax * sc, P.y + side * 2 * Rmax * sc * squash);
      bump(b, Rmax * sc, P.y);
    }
    // The bold rule between the halves, with a fine second line (part of the figure)
    const ruleW = Rmax * 1.55;
    scene.addPath([{ x: -ruleW, y: -gap * 0.4 }, { x: ruleW, y: -gap * 0.4 }], { role: 'accent', isPolygonal: true, zPriority: 7, allowOvershoot: false });
    scene.addPath([{ x: -ruleW, y: gap * 0.6 }, { x: ruleW, y: gap * 0.6 }], { role: 'secondary', isPolygonal: true, zPriority: 5, allowOvershoot: false });
    bump(b, -ruleW, 0); bump(b, ruleW, 0);
    if (annotations) {
      scene.addPath([{ x: 0, y: b.minY }, { x: 0, y: b.maxY }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  } else {
    // bipolar: poles at (±a, 0); everything clipped to a disk
    const a = lerp(110, 60, focus) * prng.range(0.75, 1.4);
    const rimmed = prng.boolean(0.4);
    const tau0 = prng.range(0.32, 0.7);
    const Rc = 260;
    const inside = (p) => p.x * p.x + p.y * p.y <= Rc * Rc + 0.01;
    const skew = prng.range(-1, 1) * asym * 0.3;
    // The clip disk is the frame, so adding circles never reframes the figure
    bump(b, -Rc, -Rc); bump(b, Rc, Rc);
    if (rimmed) scene.addCircle(0, 0, Rc, { role: 'primary', zPriority: 6, allowOvershoot: true, outer: true });
    // Field circles through both poles: centres (0, k) on the perpendicular bisector
    const nField = 4 + complexity * 8;
    for (let i = 0; i < Math.ceil(nField - 1e-9); i++) {
      const g = clamp01(nField - i);
      const phi = ((i + 0.5) / nField) * Math.PI + skew;
      const k = a / Math.tan(phi);
      const r = Math.hypot(a, k);
      const op = g * (1 - smoothstep(Rc * 4, Rc * 12, r));
      if (op <= 0.01) continue;
      addClippedCircle(scene, 0, k, r, inside, { role: 'primary', zPriority: 5, allowOvershoot: true, opacity: op < 1 ? op : null }, 120);
    }
    // Apollonian circles nested around each pole
    const nEq = 3 + complexity * 4;
    const tilt = 1 - asym * prng.range(0.2, 0.4);
    for (const side of [-1, 1]) {
      for (let j = 0; j < Math.ceil(nEq - 1e-9); j++) {
        const g = clamp01(nEq - j);
        const tau = tau0 + (j / nEq) * 1.8 * (side === 1 ? 1 : tilt);
        const cx = side * a / Math.tanh(tau);
        const r = a / Math.sinh(tau);
        addClippedCircle(scene, cx, 0, r, inside, { role: j === 0 ? 'accent' : 'secondary', zPriority: j === 0 ? 8 : 4, allowOvershoot: j === 0, opacity: g < 1 ? g : null }, 72);
      }
      scene.addDot(side * a, 0, 4.5, { filled: true, role: 'node', isGlow: true });
    }
    if (annotations) {
      scene.addPath([{ x: -Rc, y: 0 }, { x: Rc, y: 0 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
      scene.addPath([{ x: 0, y: -Rc }, { x: 0, y: Rc }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  }

  scene.setBounds(b);
  if (mode === 'framed_fan') rotateScene(scene, Math.round(pose / (Math.PI / 2)) * (Math.PI / 2));
  else rotateScene(scene, pose, { keepBounds: mode !== 'tangent_dipole' });
  return scene;
}
