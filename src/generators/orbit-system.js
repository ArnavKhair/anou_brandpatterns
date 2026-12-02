/**
 * Generator 7: Orbit Systems (Phase 1 Analytic — 3 Sub-Archetypes)
 * Sub-modes:
 * - keplerian: 8–14 ultra-fine (0.7px) closed ellipses via polar conic equations
 *   r(θ) = a(1-e^2) / (1 + e*cos(θ - ω)) sharing one exact focus dot, nested inside
 *   a circular boundary with 3–4 concentric inner rings.
 * - emblem: Central sphere (solid outer + solid front equator + dotted back equator)
 *   orbited by 2–5 tilted open arcs (by seed) with taper metadata + minimal open chevrons,
 *   and an optional dotted trail.
 * Counts are fractional: the newest orbit, ring, sweep or marker fades or draws itself in.
 * - trajectory: 2–3 opposing sweeping S-curved/elliptical arcs with open chevrons,
 *   2–3 parallel motion-trail hairlines around a tight tilted inner core, and
 *   4–6 hollow marker rings (r=4px) placed via Poisson-disc sampling.
 */

import { Scene } from '../scene.js';
import { Vec2 } from '../math.js';
import { smoothstep, lerp, growthOf, predraw, partialPath } from './smooth.js';

export function normalizeOrbitSubMode(subMode) {
  if (subMode === 'emblem' || subMode === 'trajectory') return subMode;
  return 'keplerian';
}

export function generateOrbitSystem(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.5,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeOrbitSubMode(subMode);

  const emitCircle = (cx, cy, r, opts = {}) => {
    scene.addCircle(cx, cy, r, opts);
  };

  if (mode === 'keplerian') {
    const boundaryR = 240;
    // 3 inner rings, a 4th fades in; 8 to 14 orbits, the newest fades in
    const innerF = 3 + smoothstep(0.5, 0.85, complexity);
    const orbitF = 8 + complexity * 6;
    const MAX_ORBITS = 14;
    // Every orbit's random shape is drawn up front, so adding orbits never reshuffles the rest
    const orbits = predraw(prng, MAX_ORBITS, (p) => ({
      e: p.range(0.28, 0.72),
      omega: p.range(0, Math.PI * 2),
      rMax: p.range(0.55, 0.94),
      node: p.range(0.5, 2.2)
    }));
    const focusAng = prng.range(0, Math.PI * 2);
    // High symmetry spaces the orbits evenly, blended from their random angles
    const even = smoothstep(0.55, 0.85, symmetry);

    emitCircle(0, 0, boundaryR, { role: 'accent', strokeWidthOverride: 1.5, zPriority: 8, allowOvershoot: true, outer: true });
    for (let rIdx = 1; rIdx <= Math.ceil(innerF); rIdx++) {
      const g = growthOf(rIdx - 1, innerF);
      if (g <= 0.02) continue;
      const rr = boundaryR * (0.24 + (rIdx / (innerF + 1)) * 0.58);
      emitCircle(0, 0, rr, { role: 'secondary', strokeWidthOverride: 0.6, zPriority: 2, opacity: g < 1 ? 0.85 * g : null });
    }

    const focusOffset = (1 - focus) * 45;
    const sharedFocus = {
      x: focusOffset * Math.cos(focusAng),
      y: focusOffset * Math.sin(focusAng)
    };

    for (let i = 0; i < Math.ceil(orbitF); i++) {
      const g = growthOf(i, orbitF);
      if (g <= 0.02) continue;
      const o = orbits[i];
      const e = o.e;
      const evenAng = (i / orbitF) * Math.PI * 2;
      let dAng = evenAng - o.omega;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      const omega = o.omega + dAng * even;
      const rMax = boundaryR * o.rMax;
      const a = rMax / (1 + e);
      const b = a * Math.sqrt(1 - e * e);
      const cDist = a * e;
      const cx = sharedFocus.x - cDist * Math.cos(omega);
      const cy = sharedFocus.y - cDist * Math.sin(omega);

      scene.addEllipse(cx, cy, a, b, omega, {
        role: 'primary',
        strokeWidthOverride: 0.7,
        zPriority: 5,
        opacity: g < 1 ? g : null
      });

      if (i % 3 === 0) {
        const thetaNode = omega + o.node;
        const rNode = (a * (1 - e * e)) / (1 + e * Math.cos(thetaNode - omega));
        const rr = 2.2 * smoothstep(0.3, 1, g);
        if (rr > 0.3) {
          scene.addDot(sharedFocus.x + rNode * Math.cos(thetaNode), sharedFocus.y + rNode * Math.sin(thetaNode), rr, { filled: true, role: 'node' });
        }
      }
    }

    scene.addDot(sharedFocus.x, sharedFocus.y, 3.6, { filled: true, role: 'node', isGlow: true });
    scene.setBounds({ minX: -boundaryR, minY: -boundaryR, maxX: boundaryR, maxY: boundaryR });
  } else if (mode === 'emblem') {
    const sphereR = 68;
    // Structure by seed: 2 to 5 orbit arcs, an optional dotted trail rising from the sphere
    const arcCount = prng.rangeInt(2, 5);
    const baseTilt = prng.range(-0.35, 0.35);
    const arcs = predraw(prng, 5, (p) => ({ start: p.range(0.15, 0.75), span: p.range(0, 1), jitter: p.range(-0.5, 0.5) }));
    const hasTrail = prng.boolean(0.45);
    const trailAng = -Math.PI / 2 + prng.range(-0.35, 0.35);

    emitCircle(0, 0, sphereR, { role: 'accent', strokeWidthOverride: 1.6, zPriority: 8, allowOvershoot: true });
    const eqRy = sphereR * 0.34;
    scene.addArc(0, 0, sphereR, eqRy, 0, Math.PI, 0, {
      role: 'primary',
      visibility: 'front',
      strokeWidthOverride: 1.0,
      zPriority: 6,
      allowOvershoot: false
    });
    scene.addArc(0, 0, sphereR, eqRy, Math.PI, Math.PI * 2, 0, {
      role: 'primary',
      visibility: 'back',
      strokeWidthOverride: 0.8,
      zPriority: 1,
      allowOvershoot: false
    });

    // Tapered open orbit arcs: complexity lengthens them, symmetry evens out their spacing
    const orbitRx = 220;
    const orbitRy = 78 + (1 - focus) * 24;

    for (let i = 0; i < arcCount; i++) {
      const arc = arcs[i];
      const rot = baseTilt + (i / arcCount) * Math.PI + arc.jitter * (1 - symmetry) * (Math.PI / arcCount);
      const startAng = arc.start;
      const span = Math.PI * lerp(0.95, 1.6, complexity) * (0.9 + 0.2 * arc.span);
      const endAng = startAng + span;
      const taperCfg = { startSolidRatio: 0.65, endDotSpacing: 6, terminalNodeRadius: 4.5 };

      scene.addArc(0, 0, orbitRx, orbitRy, startAng, endAng, rot, {
        role: 'primary',
        zPriority: 7,
        taper: taperCfg,
        reachEnds: 'end',
        outer: i === 0
      });

      const chevAng = startAng + span * 0.45;
      const cosR = Math.cos(rot), sinR = Math.sin(rot);
      const ex = orbitRx * Math.cos(chevAng), ey = orbitRy * Math.sin(chevAng);
      const tx = -orbitRx * Math.sin(chevAng), ty = orbitRy * Math.cos(chevAng);
      const pChev = { x: ex * cosR - ey * sinR, y: ex * sinR + ey * cosR };
      const pNext = {
        x: (ex + tx * 0.02) * cosR - (ey + ty * 0.02) * sinR,
        y: (ex + tx * 0.02) * sinR + (ey + ty * 0.02) * cosR
      };
      scene.addArrow(pChev.x, pChev.y, Math.atan2(pNext.y - pChev.y, pNext.x - pChev.x), 7, {
        filled: false,
        role: 'node'
      });
    }

    // Dotted trail rising off the sphere; complexity lengthens it
    if (hasTrail) {
      const len = lerp(70, 190, complexity);
      const p0 = { x: Math.cos(trailAng) * (sphereR + 14), y: Math.sin(trailAng) * (sphereR + 14) };
      const p1 = { x: p0.x + Math.cos(trailAng) * len, y: p0.y + Math.sin(trailAng) * len };
      scene.addPath([p0, p1], { role: 'primary', isPolygonal: true, dotted: true, dotSpacing: 9, zPriority: 6, reachEnds: 'end' });
    }

    const bound = orbitRx * 1.04;
    scene.setBounds({ minX: -bound, minY: -bound, maxX: bound, maxY: bound });
  } else {
    // trajectory: Sweeping Trajectory Study
    const coreR = 44;
    const coreTilt = prng.range(-0.5, 0.5);
    const sweepJitter = predraw(prng, 3, (p) => p.range(-0.2, 0.2));
    const candidates = predraw(prng, 60, (p) => ({ r: p.range(115, 215), a: p.range(0, Math.PI * 2) }));
    emitCircle(0, 0, coreR, { role: 'primary', zPriority: 5, allowOvershoot: true });
    scene.addDot(0, 0, 3.2, { filled: true, role: 'node', isGlow: true });

    // 2 motion-trail hairlines, a 3rd fades in
    const trailF = 2 + smoothstep(0.35, 0.7, complexity);
    for (let t = 0; t < Math.ceil(trailF); t++) {
      const g = growthOf(t, trailF);
      if (g <= 0.02) continue;
      const rx = coreR * (1.45 + t * 0.35);
      const ry = coreR * (0.75 + t * 0.22);
      const sA = -Math.PI * 0.45 + t * 0.15;
      const eA = sA + Math.PI * 1.25 * g;
      scene.addArc(0, 0, rx, ry, sA, eA, coreTilt, {
        role: 'secondary',
        strokeWidthOverride: 0.65,
        zPriority: 3
      });
    }

    // 2 sweeping S-curves with chevrons, a 3rd draws itself in; spacing opens up to fit it
    const sweepF = 2 + smoothstep(0.4, 0.75, complexity);
    const sweepR = 240;
    for (let si = 0; si < Math.ceil(sweepF); si++) {
      const g = growthOf(si, sweepF);
      if (g <= 0.02) continue;
      const ang = (si / sweepF) * Math.PI + sweepJitter[si];
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      const pts = [];
      const steps = 64;
      for (let k = 0; k <= steps; k++) {
        const u = (k / steps) * 2 - 1;
        const lx = u * sweepR * 1.15;
        const ly = Math.sin(u * Math.PI * 0.85) * 95 * (si % 2 === 0 ? 1 : -1) + (si - 0.5) * 28;
        pts.push({ x: lx * cosA - ly * sinA, y: lx * sinA + ly * cosA });
      }
      const drawn = partialPath(pts, g);
      if (drawn.length < 2) continue;
      const idx = scene.addPath(drawn, {
        role: si === 0 ? 'accent' : 'primary',
        zPriority: si === 0 ? 8 : 7
      });

      const tip = drawn[drawn.length - 1];
      const prev = drawn[drawn.length - 2];
      scene.addArrow(tip.x, tip.y, Math.atan2(tip.y - prev.y, tip.x - prev.x), 7.5, {
        filled: false,
        role: 'node',
        anchor: { path: idx, end: 'end' }
      });
    }

    // 4 to 6 hollow marker rings (Poisson-disc); the newest one grows in
    const targetMarkers = 4 + complexity * 2;
    const markers = [];
    for (const cand0 of candidates) {
      if (markers.length >= Math.ceil(targetMarkers)) break;
      const cand = { x: cand0.r * Math.cos(cand0.a), y: cand0.r * Math.sin(cand0.a) };
      if (markers.every(m => Vec2.dist(m, cand) >= 65)) {
        const g = growthOf(markers.length, targetMarkers);
        markers.push(cand);
        if (g > 0.05) scene.addDot(cand.x, cand.y, 4.0 * g, { filled: false, role: 'node' });
      }
    }

    scene.setBounds(
      { minX: -245, minY: -245, maxX: 245, maxY: 245 },
      { minX: -285, minY: -285, maxX: 285, maxY: 285 }
    );
  }

  if (annotations) {
    scene.addPath([{ x: -260, y: 0 }, { x: 260, y: 0 }], {
      role: 'annotation',
      isPolygonal: true,
      zPriority: 1
    });
  }

  return scene;
}
