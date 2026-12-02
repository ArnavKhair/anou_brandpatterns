/**
 * Generator 6: Wireframes (Phase 1 Analytic)
 * Sub-modes:
 * - sphere: 3D latitude & longitude rings
 * - torus: 3D torus cross-section rings
 * - hyperboloid: 3D ruled / ring hyperboloid
 *
 * Features:
 * - Fractional ring counts: new rings emerge at a pole or on top of an existing ring
 * - Viewing angle, tube ratio, hyperboloid waist/height/twist vary by seed (edge-on views,
 *   pinched hourglasses)
 * - Rings sampled at 84 pts/ring -> Schneider Bézier fit
 * - Split at horizon tangency (z=0) into visibility: 'front' (1.0px) and 'back' (0.8px, 2 5)
 * - Single solid outer horizon silhouette (1.6px)
 * - Subtle front-hemisphere nodes (r <= 1.8px) that shrink away as the mesh gets dense
 * - Axes, ticks, and center dot strictly gated behind annotations === true
 */

import { Scene } from '../scene.js';
import { Matrix3D } from '../math.js';
import { smoothstep, clamp01 } from './smooth.js';

export function normalizeWireframeSubMode(subMode) {
  if (subMode === 'torus' || subMode === 'hyperboloid') return subMode;
  return 'sphere';
}

export function generateWireframe(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.5,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const form = normalizeWireframeSubMode(subMode);
  const baseRadius = 220;
  const perspDist = 1600 - focus * 350;

  // Wide viewing range: from nearly edge-on to steeply tilted
  const pitch = prng.range(0.05, 0.6);
  const yaw = prng.range(0.1, 0.5);
  const roll = prng.range(-0.12, 0.12);
  const rotMatrix = Matrix3D.createRotation(pitch, yaw, roll);
  // Form proportions vary by seed
  const wedgeCut = prng.range(Math.PI * 0.85, Math.PI * 1.35);
  const wedgeStart = prng.range(0, Math.PI * 2);
  const tubeRatio = prng.range(0.22, 0.42);
  const vMax = prng.range(0.8, 1.5);
  const waistShare = prng.range(0.12, 0.45);
  const twistRate = prng.range(0.3, 1.3);

  const projectPt = (pt3D) => {
    const rot = Matrix3D.transformPoint(pt3D, rotMatrix, { x: 0, y: 0, z: 0 });
    const scale = perspDist / Math.max(400, perspDist - rot.z * 0.32);
    return {
      x: rot.x * scale,
      y: rot.y * scale,
      z: rot.z
    };
  };

  const all3DRings = []; // { pts, open }
  const frontNodes = [];
  let silhouetteR = baseRadius;
  // Node dots shrink away as the mesh gets dense
  const nodeR = 1.6 * (1 - smoothstep(0.55, 0.85, complexity));

  if (form === 'sphere') {
    scene.addCircle(0, 0, baseRadius, {
      role: 'accent',
      strokeWidthOverride: 1.6,
      zPriority: 8,
      allowOvershoot: true,
      outer: true
    });

    // 3 to 9 latitudes and 3 to 8 longitudes. New latitudes emerge at the pole (radius 0) and new
    // longitudes emerge on top of the first one, so the mesh densifies without popping.
    const latF = 3 + complexity * 6;
    const lonF = 3 + complexity * 5;
    // Low symmetry cuts a wedge out of the latitudes, opening gradually
    const wedgeAmt = 1 - smoothstep(0.25, 0.6, symmetry);
    const wedgeSpan = Math.PI * 2 - wedgeAmt * (Math.PI * 2 - wedgeCut);
    const lonSpan = wedgeSpan / 2;

    const latVs = [];
    for (let i = 1; i <= Math.floor(latF + 1); i++) {
      const v = (i / (latF + 1)) * Math.PI - Math.PI / 2;
      if (v < Math.PI / 2 - 1e-3) latVs.push(v);
    }
    const lonPhis = [];
    for (let j = 0; j <= Math.floor(lonF); j++) {
      if (j / lonF > 1 - 1e-6 && wedgeAmt < 1e-3) continue; // same great circle as j = 0
      // The newest longitude fades in as it separates from the first one
      lonPhis.push({ phi: wedgeStart + (j / lonF) * lonSpan, fade: clamp01(lonF - j) });
    }

    for (const v of latVs) {
      const ry = baseRadius * Math.sin(v);
      const rr = baseRadius * Math.cos(v);
      const pts = [];
      const steps = 84;
      for (let st = 0; st <= steps; st++) {
        const theta = wedgeStart + (st / steps) * wedgeSpan;
        pts.push({ x: rr * Math.cos(theta), y: ry, z: rr * Math.sin(theta) });
      }
      all3DRings.push({ pts, open: false });
    }

    for (const { phi, fade } of lonPhis) {
      const pts = [];
      const steps = 84;
      for (let st = 0; st <= steps; st++) {
        const theta = (st / steps) * Math.PI * 2;
        const mx = baseRadius * Math.cos(theta);
        const my = baseRadius * Math.sin(theta);
        pts.push({ x: mx * Math.cos(phi), y: my, z: mx * Math.sin(phi) });
      }
      all3DRings.push({ pts, open: false, fade });
    }

    if (nodeR > 0.3) {
      for (const v of latVs) {
        for (const { phi } of lonPhis) {
          const proj = projectPt({
            x: baseRadius * Math.cos(v) * Math.cos(phi),
            y: baseRadius * Math.sin(v),
            z: baseRadius * Math.cos(v) * Math.sin(phi)
          });
          if (proj.z >= 10) frontNodes.push(proj);
        }
      }
    }
  } else if (form === 'torus') {
    const r = baseRadius * tubeRatio;
    const R = baseRadius - r;
    silhouetteR = R + r;

    scene.addCircle(0, 0, silhouetteR, {
      role: 'accent',
      strokeWidthOverride: 1.6,
      zPriority: 8,
      allowOvershoot: true,
      outer: true
    });

    // Equator rings (outer, inner, top) hold the torus together, even edge-on
    for (const v of [0, Math.PI, Math.PI / 2]) {
      const rr = R + r * Math.cos(v);
      const yy = r * Math.sin(v);
      const pts = [];
      for (let st = 0; st <= 96; st++) {
        const u = (st / 96) * Math.PI * 2;
        pts.push({ x: rr * Math.cos(u), y: yy, z: rr * Math.sin(u) });
      }
      all3DRings.push({ pts, open: false });
    }

    // 8 to 22 cross-section rings; a new ring emerges on top of the first one
    const ringF = 8 + complexity * 14;
    for (let c = 0; c < Math.ceil(ringF); c++) {
      const u = (c / ringF) * Math.PI * 2;
      if (c > 0 && u > Math.PI * 2 - 1e-3) continue;
      const pts = [];
      const steps = 84;
      for (let st = 0; st <= steps; st++) {
        const v = (st / steps) * Math.PI * 2;
        pts.push({
          x: (R + r * Math.cos(v)) * Math.cos(u),
          y: r * Math.sin(v),
          z: (R + r * Math.cos(v)) * Math.sin(u)
        });
      }
      all3DRings.push({ pts, open: false, fade: clamp01(ringF - c) });

      if (nodeR > 0.3 && c % 2 === 0) {
        for (let k = 0; k < 4; k++) {
          const v = (k / 4) * Math.PI * 2;
          const proj = projectPt({
            x: (R + r * Math.cos(v)) * Math.cos(u),
            y: r * Math.sin(v),
            z: (R + r * Math.cos(v)) * Math.sin(u)
          });
          if (proj.z >= 10) frontNodes.push(proj);
        }
      }
    }
  } else {
    // hyperboloid: x = a*cosh(v)*cos(u), y = c*sinh(v), z = a*cosh(v)*sin(u)
    // A narrow waist with a tall vMax pinches into an hourglass
    const waistR = baseRadius * waistShare;
    const maxH = baseRadius * 0.85;
    silhouetteR = Math.max(waistR * Math.cosh(vMax), maxH) * 1.08;

    // 4 to 12 latitude rings between fixed end rings; a new ring emerges from the top one
    const latF = 4 + complexity * 8;
    const latRings = [];
    for (let i = 0; i < latF - 1e-6; i++) latRings.push({ f: i / latF, fade: clamp01(latF - i) });
    latRings.push({ f: 1, fade: 1 });
    for (const { f, fade } of latRings) {
      const v = -vMax + f * (2 * vMax);
      const rr = waistR * Math.cosh(v);
      const yy = maxH * (v / vMax);
      const pts = [];
      const steps = 84;
      for (let st = 0; st <= steps; st++) {
        const theta = (st / steps) * Math.PI * 2;
        pts.push({ x: rr * Math.cos(theta), y: yy, z: rr * Math.sin(theta) });
      }
      all3DRings.push({ pts, open: false, fade });
    }

    // 5 to 14 twisted rulings; a new one emerges on top of the first
    const merF = 5 + complexity * 9;
    for (let j = 0; j < Math.ceil(merF); j++) {
      const u = (j / merF) * Math.PI * 2;
      if (j > 0 && u > Math.PI * 2 - 1e-3) continue;
      const pts = [];
      const steps = 72;
      for (let st = 0; st <= steps; st++) {
        const v = -vMax + (st / steps) * (2 * vMax);
        const rr = waistR * Math.cosh(v);
        const yy = maxH * (v / vMax);
        const twist = v * twistRate;
        pts.push({ x: rr * Math.cos(u + twist), y: yy, z: rr * Math.sin(u + twist) });
      }
      all3DRings.push({ pts, open: true, fade: clamp01(merF - j) });
    }

    scene.addCircle(0, 0, silhouetteR, {
      role: 'accent',
      strokeWidthOverride: 1.6,
      zPriority: 8,
      allowOvershoot: true,
      outer: true
    });
  }

  // Partition each 3D ring at z=0 into front (solid 1.0px) and back (dotted 2 5, 0.8px).
  // Only an open curve's true ends may Reach; cuts at the horizon never do.
  for (const ring of all3DRings) {
    const projected = ring.pts.map(projectPt);
    const pieces = [];
    let current = [];
    let currentIsFront = projected[0].z >= 0;

    for (let i = 0; i < projected.length; i++) {
      const pt = projected[i];
      const isFront = pt.z >= 0;
      if (isFront === currentIsFront) {
        current.push(pt);
      } else {
        const prev = projected[i - 1];
        const denom = pt.z - prev.z;
        const t = Math.abs(denom) < 1e-6 ? 0.5 : -prev.z / denom;
        const cross = {
          x: prev.x + (pt.x - prev.x) * t,
          y: prev.y + (pt.y - prev.y) * t,
          z: 0
        };
        current.push(cross);
        pieces.push({ pts: current, front: currentIsFront });
        current = [cross, pt];
        currentIsFront = isFront;
      }
    }
    if (current.length >= 2) pieces.push({ pts: current, front: currentIsFront });

    pieces.forEach((piece, k) => {
      let reachEnds = 'none';
      if (ring.open) {
        const first = k === 0, last = k === pieces.length - 1;
        reachEnds = first && last ? 'both' : first ? 'start' : last ? 'end' : 'none';
      }
      emitProjectedSegment(scene, piece.pts, piece.front, reachEnds, ring.fade ?? 1);
    });
  }

  // Subtle front-hemisphere nodes (r <= 1.8px)
  if (frontNodes.length > 0) {
    const maxNodes = 16;
    const stride = Math.max(1, Math.floor(frontNodes.length / maxNodes));
    for (let i = 0; i < frontNodes.length; i += stride) {
      scene.addDot(frontNodes[i].x, frontNodes[i].y, nodeR, { filled: true, role: 'node' });
    }
  }

  // Axes, ticks, and center dot strictly gated behind annotations === true
  if (annotations) {
    const axisLen = silhouetteR * 1.15;
    const a1 = projectPt({ x: 0, y: -axisLen, z: 0 });
    const a2 = projectPt({ x: 0, y: axisLen, z: 0 });
    scene.addPath([{ x: a1.x, y: a1.y }, { x: a2.x, y: a2.y }], {
      role: 'annotation',
      isPolygonal: true,
      zPriority: 1
    });

    for (let t = -3; t <= 3; t++) {
      if (t === 0) continue;
      const yPos = (t / 4) * silhouetteR;
      const t1 = projectPt({ x: -5, y: yPos, z: 0 });
      const t2 = projectPt({ x: 5, y: yPos, z: 0 });
      scene.addTick(t1.x, t1.y, t2.x, t2.y, { role: 'annotation' });
    }

    scene.addDot(0, 0, 3.0, { filled: true, role: 'node', isGlow: true });
  }

  const bound = silhouetteR * 1.05;
  scene.setBounds({ minX: -bound, minY: -bound, maxX: bound, maxY: bound });
  return scene;
}

function emitProjectedSegment(scene, points, isFront, reachEnds = 'none', fade = 1) {
  if (points.length < 2 || fade <= 0.02) return;
  const pts2D = points.map(p => ({ x: p.x, y: p.y }));
  if (isFront) {
    scene.addPath(pts2D, {
      role: 'primary',
      visibility: 'front',
      strokeWidthOverride: 1.0,
      allowKnockout: false,
      zPriority: 5,
      reachEnds,
      opacity: fade < 1 ? fade : null
    });
  } else {
    scene.addPath(pts2D, {
      role: 'primary',
      visibility: 'back',
      strokeWidthOverride: 0.8,
      allowKnockout: false,
      zPriority: 1,
      reachEnds,
      opacity: fade < 1 ? 0.55 * fade : null
    });
  }
}
