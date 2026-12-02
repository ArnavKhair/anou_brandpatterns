/**
 * Generator 15: Orbit Emblems
 * Sub-modes:
 * - radiant: a core of rays ending in dots inside two or three rings, crossed by a long thin
 *   tilted orbit carrying small planets and wrapped by a big open arc ending in a planet.
 * - ringed_planet: a planet with a double-line ring band. The ring's far side is hidden behind
 *   the body and the near side covers it. Fainter outer rings and filled satellite dots.
 * - satellite_orbit: a planet with a front equator, a wide orbit passing in front of and
 *   behind it, a tall tilted open orbit with an arrowhead, and big filled planets on both.
 *
 * complexity: how many orbits, lines and satellites. focus: how open the orbits are (tilt).
 * symmetry: evenly spaced, mirrored placement vs. skewed. Axes and the line of apsides are
 * annotation: drawn only when Annotations is on.
 */

import { Scene } from '../scene.js';
import { smoothstep, lerp, clamp01, predraw } from './smooth.js';

export function normalizeOrbitEmblemSubMode(subMode) {
  if (subMode === 'ringed_planet' || subMode === 'satellite_orbit') return subMode;
  return 'radiant';
}

/** Point on an ellipse (centre c, radii rx/ry, rotation rot) at parameter t. */
function ellPt(c, rx, ry, rot, t) {
  const x = rx * Math.cos(t), y = ry * Math.sin(t);
  const cr = Math.cos(rot), sr = Math.sin(rot);
  return { x: c.x + x * cr - y * sr, y: c.y + x * sr + y * cr };
}

/**
 * Draws a closed orbit as runs of polyline, leaving out the far half (sin t < 0) wherever it
 * passes behind a body disk. `hide(p)` says whether a far-side point is covered.
 */
function addOccludedOrbit(scene, c, rx, ry, rot, hide, opts, n = 72) {
  const runs = [];
  let run = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2;
    const p = ellPt(c, rx, ry, rot, t);
    const far = Math.sin(t) < 0;
    if (far && hide(p)) {
      if (run.length >= 2) runs.push(run);
      run = [];
    } else {
      run.push(p);
    }
  }
  if (run.length >= 2) runs.push(run);
  // Join the last run to the first when the orbit was never hidden across t = 0
  if (runs.length > 1) {
    const first = runs[0], last = runs[runs.length - 1];
    const a = last[last.length - 1], b = first[0];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) {
      runs[0] = last.concat(first.slice(1));
      runs.pop();
    }
  }
  if (runs.length === 1 && runs[0].length > n) {
    return scene.addEllipse(c.x, c.y, rx, ry, rot, opts);
  }
  for (const r of runs) scene.addPath(r, { reachEnds: 'none', ...opts });
  return -1;
}

function bump(b, x, y) {
  b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
  b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
}

export function generateOrbitEmblem(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.7,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeOrbitEmblemSubMode(subMode);
  const asym = 1 - smoothstep(0.45, 0.9, symmetry);
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  if (mode === 'radiant') {
    // A radiant core: rays of varying length out of the centre, each ending in a dot, inside
    // two or three rings (the inner one dashed), crossed by a long thin tilted orbit and
    // wrapped by a big open arc ending in a small planet
    const R = 120;
    const nRays = 12 + complexity * 14;
    const rays = predraw(prng, 26, (p) => ({ len: p.range(0.35, 1.0), dot: p.boolean(0.6), jit: p.range(-0.5, 0.5) }));
    const rot0 = prng.range(0, Math.PI * 2);
    for (let i = 0; i < Math.ceil(nRays - 1e-9); i++) {
      const g = clamp01(nRays - i);
      const r = rays[i];
      const ang = rot0 + ((i + r.jit * asym) / nRays) * Math.PI * 2;
      const L = R * 1.45 * lerp(1, r.len, lerp(0.35, 1, 1 - focus)) * g;
      const tip = { x: L * Math.cos(ang), y: L * Math.sin(ang) };
      scene.addPath([{ x: 0, y: 0 }, tip], { role: 'secondary', isPolygonal: true, zPriority: 4, reachEnds: 'end' });
      if (r.dot && g > 0.3) scene.addDot(tip.x, tip.y, 2.2, { filled: true, role: 'node' });
    }
    scene.addCircle(0, 0, R * 0.55, { role: 'primary', visibility: 'back', zPriority: 3 });
    scene.addCircle(0, 0, R, { role: 'primary', zPriority: 5 });
    if (complexity > 0.02) scene.addCircle(0, 0, R * 1.55, { role: 'secondary', zPriority: 3, opacity: complexity < 0.3 ? complexity / 0.3 : null });
    bump(b, -R * 1.6, -R * 1.6); bump(b, R * 1.6, R * 1.6);

    // The long thin orbit through the core, hidden where it passes behind the inner ring
    const oRot = prng.range(-0.45, -0.2) * (prng.boolean(0.5) ? 1 : -1);
    const oRx = R * 2.35, oRy = oRx * lerp(0.08, 0.2, focus);
    addOccludedOrbit(scene, { x: 0, y: 0 }, oRx, oRy, oRot, (p) => p.x * p.x + p.y * p.y < (R * 0.55) ** 2, { role: 'accent', zPriority: 8, allowOvershoot: true, outer: true });
    for (let t = 0; t < 4; t++) { const p = ellPt({ x: 0, y: 0 }, oRx, oRy, oRot, (t / 4) * Math.PI * 2); bump(b, p.x, p.y); }
    const planets = predraw(prng, 2, (p) => p.range(0, Math.PI * 2));
    for (const t of planets) {
      const p = ellPt({ x: 0, y: 0 }, oRx, oRy, oRot, t);
      scene.addCircle(p.x, p.y, 7, { role: 'primary', zPriority: 9 });
    }
    // The big open arc with a planet at its end
    const arcR = R * 1.9;
    const a0 = prng.range(-2.4, -1.6), sweep = lerp(1.6, 3.4, complexity);
    scene.addArc(0, 0, arcR, arcR, a0, a0 + sweep, 0, { role: 'primary', zPriority: 5, reachEnds: 'start' });
    const end = { x: arcR * Math.cos(a0 + sweep), y: arcR * Math.sin(a0 + sweep) };
    scene.addCircle(end.x, end.y, 7, { role: 'primary', zPriority: 9 });
    bump(b, -arcR, -arcR); bump(b, arcR, arcR);
    if (annotations) {
      scene.addPath([{ x: -oRx, y: 0 }, { x: oRx, y: 0 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  } else if (mode === 'ringed_planet') {
    const Rb = 82;
    const tilt = prng.range(-0.3, 0.3) * (0.4 + asym);
    const ringRx = Rb * prng.range(1.95, 2.15);
    const ringRy = ringRx * lerp(0.2, 0.5, focus);
    const band = prng.range(0.9, 0.94);
    const cr = Math.cos(-tilt), sr = Math.sin(-tilt);
    // Inside the ring band's near half (in the ring's own frame)?
    const inNearBand = (p) => {
      const x = p.x * cr - p.y * sr, y = p.x * sr + p.y * cr;
      if (y < 0) return false;
      const outer = (x * x) / (ringRx * ringRx) + (y * y) / (ringRy * ringRy);
      const inner = (x * x) / (ringRx * band * ringRx * band) + (y * y) / (ringRy * band * ringRy * band);
      return outer <= 1 && inner >= 1;
    };
    // The body: drawn except where the near side of the ring band crosses in front of it
    {
      const runs = [];
      let run = [];
      const n = 72;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const p = { x: Rb * Math.cos(a), y: Rb * Math.sin(a) };
        if (inNearBand(p)) { if (run.length >= 2) runs.push(run); run = []; } else run.push(p);
      }
      if (run.length >= 2) runs.push(run);
      if (runs.length > 1) {
        const first = runs[0], last = runs[runs.length - 1];
        if (Math.hypot(last[last.length - 1].x - first[0].x, last[last.length - 1].y - first[0].y) < 1e-6) { runs[0] = last.concat(first.slice(1)); runs.pop(); }
      }
      for (const r of runs) scene.addPath(r, { role: 'accent', zPriority: 8, reachEnds: 'none', allowOvershoot: false });
    }
    // Ring band (two lines); the far half hides behind the body
    const hide = (p) => p.x * p.x + p.y * p.y < Rb * Rb;
    addOccludedOrbit(scene, { x: 0, y: 0 }, ringRx, ringRy, tilt, hide, { role: 'primary', zPriority: 7, allowOvershoot: true, outer: true });
    addOccludedOrbit(scene, { x: 0, y: 0 }, ringRx * band, ringRy * band, tilt, hide, { role: 'primary', zPriority: 7 });
    // Fainter outer rings
    const nOuter = complexity * 3;
    for (let k = 0; k < Math.ceil(nOuter - 1e-9); k++) {
      const g = clamp01(nOuter - k);
      if (g <= 0.02) continue;
      const s = 1.12 + k * 0.14;
      addOccludedOrbit(scene, { x: 0, y: 0 }, ringRx * s, ringRy * s, tilt, hide, { role: 'secondary', zPriority: 3, opacity: g < 1 ? 0.85 * g : null });
    }
    // Grows smoothly with the outer rings, so the framing never jumps
    const reachRx = ringRx * (1 + 0.14 * nOuter);
    bump(b, -reachRx, -Rb * 1.5); bump(b, reachRx, Rb * 1.1);
    // Satellites: one above on the axis, others left and right (mirrored when symmetric)
    const sats = predraw(prng, 4, (p) => ({ dx: p.range(1.0, 1.25), dy: p.range(-0.6, 0.2) }));
    const nSat = 1 + complexity * 3;
    for (let i = 0; i < 4; i++) {
      const g = clamp01(nSat - i);
      let x, y;
      if (i === 0) { x = 0; y = -Rb * 1.45; }
      else {
        const side = i % 2 === 1 ? -1 : 1;
        const sObj = sats[i];
        const mirror = sats[i % 2 === 1 ? i : i - 1];
        const dx = lerp(mirror.dx, sObj.dx, asym), dy = lerp(mirror.dy, sObj.dy, asym);
        x = side * reachRx * dx * (i > 2 ? 0.72 : 1);
        y = Rb * dy;
      }
      // Every satellite slot counts toward the bounds, so adding one never reframes the figure
      bump(b, x - 4, y - 4); bump(b, x + 4, y + 4);
      if (g > 0.02) scene.addDot(x, y, 4 * smoothstep(0, 1, g), { filled: true, role: 'node' });
    }
    if (annotations) {
      scene.addPath([{ x: 0, y: -Rb * 1.7 }, { x: 0, y: Rb * 1.3 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  } else {
    // satellite_orbit: a planet with a front equator, a wide orbit that passes in front of
    // it and behind it, and a tall tilted orbit left open with arrowheads at both ends;
    // big filled planets ride the orbits
    const Rp = 70;
    scene.addCircle(0, 0, Rp, { role: 'accent', zPriority: 8 });
    const eqRy = Rp * lerp(0.15, 0.4, focus);
    scene.addArc(0, 0, Rp, eqRy, 0, Math.PI, 0, { role: 'primary', visibility: 'front', zPriority: 6, allowOvershoot: false });
    bump(b, -Rp, -Rp); bump(b, Rp, Rp);
    const hide = (p) => p.x * p.x + p.y * p.y < Rp * Rp;
    // Wide orbit
    const w = { c: { x: 0, y: Rp * 0.55 }, rx: Rp * 3.1, ry: Rp * lerp(0.55, 1.0, focus), rot: prng.range(-1, 1) * (0.04 + 0.12 * asym) };
    addOccludedOrbit(scene, w.c, w.rx, w.ry, w.rot, hide, { role: 'primary', zPriority: 7 });
    for (let t = 0; t < 8; t++) { const p = ellPt(w.c, w.rx, w.ry, w.rot, (t / 8) * Math.PI * 2); bump(b, p.x, p.y); }
    // Tall tilted open orbit with arrowheads
    const tRot = prng.range(0.25, 0.5) * (prng.boolean(0.5) ? 1 : -1);
    const tl = { rx: Rp * 1.6, ry: Rp * 3.4, rot: tRot };
    const tStart = prng.range(-0.3, 0.3), tSpan = lerp(4.6, 5.6, complexity);
    const idx = scene.addArc(0, Rp * 0.2, tl.rx, tl.ry, tStart, tStart + tSpan, tl.rot, { role: 'accent', zPriority: 8, reachEnds: 'both' });
    const tipA = ellPt({ x: 0, y: Rp * 0.2 }, tl.rx, tl.ry, tl.rot, tStart + tSpan);
    const tipB = ellPt({ x: 0, y: Rp * 0.2 }, tl.rx, tl.ry, tl.rot, tStart + tSpan - 0.02);
    scene.addArrow(tipA.x, tipA.y, Math.atan2(tipA.y - tipB.y, tipA.x - tipB.x), 9, { role: 'node', anchor: { path: idx, end: 'end' } });
    for (let t = 0; t < 8; t++) { const p = ellPt({ x: 0, y: Rp * 0.2 }, tl.rx, tl.ry, tl.rot, (t / 8) * Math.PI * 2); bump(b, p.x, p.y); }
    // Planets on the orbits; every slot counts toward the bounds so none reframes the figure
    const nDots = 2 + complexity * 3;
    const slots = predraw(prng, 5, (p, i) => ({ t: p.range(0, Math.PI * 2), onWide: i % 2 === 0 }));
    for (let i = 0; i < 5; i++) {
      const g = clamp01(nDots - i);
      const sl = slots[i];
      const t = lerp((i / 5) * Math.PI * 2 + 0.4, sl.t, asym);
      const p = sl.onWide ? ellPt(w.c, w.rx, w.ry, w.rot, t) : ellPt({ x: 0, y: Rp * 0.2 }, tl.rx, tl.ry, tl.rot, tStart + (t / (Math.PI * 2)) * tSpan);
      bump(b, p.x - 8, p.y - 8); bump(b, p.x + 8, p.y + 8);
      if (g > 0.02 && !(hide(p))) scene.addDot(p.x, p.y, 7 * smoothstep(0, 1, g), { filled: true, role: 'node' });
    }
    if (annotations) {
      scene.addPath([{ x: 0, y: -Rp * 1.6 }, { x: 0, y: Rp * 1.6 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    }
  }

  scene.setBounds(b);
  return scene;
}
