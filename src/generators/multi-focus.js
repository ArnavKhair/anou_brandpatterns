/**
 * Native multi-focus figures (Focal points > 1).
 *
 * The generic route (foci.js) draws extra copies of a figure and joins them afterwards, which
 * reads as separate specimens. Here a family draws ONE structure that has several focal points
 * in it, the way the Keplerian 2 reference has one orbit system with two foci:
 * - lemniscate: a polynomial lemniscate Σ wᵢ·log|z − fᵢ| = c. Small loops ring each focus,
 *   grow, and merge into one pinched outline through the saddle points.
 * - dipole / split: superposed dipoles on a shared axis; loops close on each source and the
 *   larger ones wrap several sources at once.
 * - multipole: one sink per focus, fed by sources between them, so lines divide between sinks.
 * - parallel ribbon: one bundle running through every focus, pinching at each in turn.
 * - keplerian: one boundary; orbits round each focus plus confocal orbits round pairs of foci.
 * - wave band / wave frame: one stripe field that swells and parts around every focus.
 *
 * One focus is always the main one (largest weight, glowing node); the rest are smaller.
 * Every random value is drawn up front for 4 foci, so changing the count keeps the others put.
 */

import { Scene } from '../scene.js';
import { smoothstep, lerp, clamp01, predraw, nestedScales, growthOf } from './smooth.js';

export const MAX_NATIVE_FOCI = 4;

// ---------------------------------------------------------------------------------------------
// Shared helpers

/**
 * Focus positions in unit space: the main focus at the origin, the others along a gentle arc
 * (not a rigid ring). Weights fall off so one focus always leads.
 */
function focusLayout(prng, n, symmetry = 0.5) {
  const axis = prng.range(0, Math.PI * 2);
  const sats = predraw(prng, MAX_NATIVE_FOCI - 1, (p) => ({
    turn: p.range(1.2, 2.2) * (p.boolean(0.5) ? 1 : -1),
    dist: p.range(0.85, 1.15),
    w: p.range(0.5, 0.78)
  }));
  const even = smoothstep(0.55, 0.9, symmetry);
  const pts = [{ x: 0, y: 0, w: 1 }];
  for (let i = 1; i < n; i++) {
    const s = sats[i - 1];
    // High symmetry spreads the satellites evenly round the main focus
    const evenAng = axis + ((i - 1) / Math.max(1, n - 1)) * Math.PI * 2;
    const freeAng = axis + (i - 1) * s.turn;
    const ang = lerp(freeAng, evenAng, even);
    const d = lerp(s.dist, 1, even);
    pts.push({ x: d * Math.cos(ang), y: d * Math.sin(ang), w: lerp(s.w, 0.72, even) });
  }
  return pts;
}

/** Points along a line through the main focus, for families with one shared axis. */
function axialLayout(prng, n, symmetry = 0.5) {
  const sats = predraw(prng, MAX_NATIVE_FOCI - 1, (p) => ({
    gap: p.range(0.85, 1.15),
    side: p.range(-1, 1),
    w: p.range(0.52, 0.8)
  }));
  const jitter = 1 - smoothstep(0.5, 0.9, symmetry);
  const pts = [{ x: 0, y: 0, w: 1 }];
  let up = 0, down = 0;
  for (let i = 1; i < n; i++) {
    const s = sats[i - 1];
    // Alternate sides of the main focus, so it stays central
    const dir = i % 2 === 1 ? 1 : -1;
    const step = s.gap * (i <= 2 ? 1 : 0.8);
    if (dir > 0) up += step; else down += step;
    pts.push({ x: s.side * 0.22 * jitter, y: dir > 0 ? up : -down, w: s.w });
  }
  return pts;
}

/**
 * Closed and open iso-lines of a scalar field (marching squares, saddles resolved by the
 * cell centre). Returns [{ pts, closed }].
 */
function isoLines(values, nx, ny, box, res, level) {
  const at = (i, j) => values[j * (nx + 1) + i] - level;
  const hEdges = nx * (ny + 1);
  const edgeId = { h: (i, j) => j * nx + i, v: (i, j) => hEdges + j * (nx + 1) + i };
  const point = new Map();
  const edgePoint = (id, ax, ay, bx, by, va, vb) => {
    if (!point.has(id)) {
      const t = va / (va - vb);
      point.set(id, { x: box.minX + (ax + (bx - ax) * t) * res, y: box.minY + (ay + (by - ay) * t) * res });
    }
    return id;
  };
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
    adj.get(b).push(a);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const v0 = at(i, j), v1 = at(i + 1, j), v2 = at(i + 1, j + 1), v3 = at(i, j + 1);
      const s0 = v0 < 0, s1 = v1 < 0, s2 = v2 < 0, s3 = v3 < 0;
      const e = [];
      if (s0 !== s1) e[0] = edgePoint(edgeId.h(i, j), i, j, i + 1, j, v0, v1);
      if (s1 !== s2) e[1] = edgePoint(edgeId.v(i + 1, j), i + 1, j, i + 1, j + 1, v1, v2);
      if (s3 !== s2) e[2] = edgePoint(edgeId.h(i, j + 1), i, j + 1, i + 1, j + 1, v3, v2);
      if (s0 !== s3) e[3] = edgePoint(edgeId.v(i, j), i, j, i, j + 1, v0, v3);
      const found = e.map((x, k) => (x === undefined ? -1 : k)).filter((k) => k >= 0);
      if (found.length === 2) link(e[found[0]], e[found[1]]);
      else if (found.length === 4) {
        const centre = (v0 + v1 + v2 + v3) / 4 < 0;
        if (centre === s0) { link(e[0], e[1]); link(e[2], e[3]); } else { link(e[3], e[0]); link(e[1], e[2]); }
      }
    }
  }
  const used = new Set();
  const lines = [];
  for (const start of adj.keys()) {
    if (used.has(start)) continue;
    // Start open lines at an end, so they come out whole
    let first = start;
    if (adj.get(start).length === 2) {
      let prev = null, cur = start;
      for (;;) {
        const nb = adj.get(cur).filter((x) => x !== prev);
        if (adj.get(cur).length < 2 || nb.length === 0) break;
        prev = cur; cur = nb[0];
        if (cur === start) break;
      }
      if (adj.get(cur).length < 2) first = cur;
    }
    const ids = [first];
    used.add(first);
    let prev = null, cur = first, closed = false;
    for (;;) {
      const nb = adj.get(cur).filter((x) => x !== prev);
      const nxt = nb.find((x) => !used.has(x));
      if (nxt === undefined) { closed = nb.includes(first) && ids.length > 2; break; }
      used.add(nxt); ids.push(nxt); prev = cur; cur = nxt;
    }
    if (ids.length >= 4) lines.push({ pts: ids.map((id) => point.get(id)), closed });
  }
  return lines;
}

/** Samples a field on a grid once, so many levels can be traced from it. */
function sampleField(f, box, cells = 190) {
  const res = Math.max(box.maxX - box.minX, box.maxY - box.minY) / cells;
  const nx = Math.ceil((box.maxX - box.minX) / res), ny = Math.ceil((box.maxY - box.minY) / res);
  const values = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) values[j * (nx + 1) + i] = f(box.minX + i * res, box.minY + j * res);
  }
  return { values, nx, ny, box, res, trace: (level) => isoLines(values, nx, ny, box, res, level) };
}

/** One pass of Chaikin smoothing, to take the grid steps out of a traced line. */
function smoothLine(raw, closed) {
  // Drop near-duplicates first (a contour through a grid corner repeats a point)
  const pts = raw.filter((p, i) => i === 0 || Math.hypot(p.x - raw[i - 1].x, p.y - raw[i - 1].y) > 0.5);
  if (pts.length < 4) return pts;
  const out = [];
  const n = pts.length;
  const last = closed ? n : n - 1;
  if (!closed) out.push(pts[0]);
  for (let i = 0; i < last; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
    out.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/**
 * The lowest level at which every focus sits in one connected region {f < level}: the level
 * of the saddle where the last lobes merge. Above it the outline is one piece.
 */
function mergeLevel(grid, foci, lo, hi) {
  const { values, nx, ny, box, res } = grid;
  const cellOf = (p) => ({
    i: Math.max(0, Math.min(nx, Math.round((p.x - box.minX) / res))),
    j: Math.max(0, Math.min(ny, Math.round((p.y - box.minY) / res)))
  });
  const seeds = foci.map(cellOf);
  const connected = (level) => {
    const seen = new Uint8Array((nx + 1) * (ny + 1));
    const stack = [seeds[0].j * (nx + 1) + seeds[0].i];
    seen[stack[0]] = 1;
    while (stack.length) {
      const k = stack.pop();
      const i = k % (nx + 1), j = (k - i) / (nx + 1);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a > nx || b > ny) continue;
        const kk = b * (nx + 1) + a;
        if (seen[kk] || values[kk] >= level) continue;
        seen[kk] = 1;
        stack.push(kk);
      }
    }
    return seeds.every((s) => seen[s.j * (nx + 1) + s.i]);
  };
  for (let it = 0; it < 22; it++) {
    const mid = (lo + hi) / 2;
    if (connected(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

function boundsOf(pointsList, pad = 0) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pts of pointsList) {
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

const rotator = (ang) => {
  const c = Math.cos(ang), s = Math.sin(ang);
  return (p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
};

/** Glowing main focus, smaller nodes for the rest. */
function focusNodes(scene, foci, opts = {}) {
  foci.forEach((f, i) => {
    scene.addDot(f.x, f.y, i === 0 ? (opts.main ?? 3.4) : (opts.other ?? 2.6), {
      filled: true,
      role: 'node',
      isGlow: i === 0
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Lobes · Lemniscate

function lemniscate(prng, controls, n) {
  const { complexity = 0.5, symmetry = 0.75, focus = 0.5, annotations = false } = controls;
  const scene = new Scene();
  const stretch = prng.range(0.7, 1.15);
  const rot = prng.range(0, Math.PI * 2);
  const spread = 200;
  const F = focusLayout(prng, n, symmetry).map((f) => ({ x: f.x * spread, y: f.y * spread / stretch, w: f.w }));
  // Low symmetry lets the satellites' weights differ; high symmetry evens them out
  const even = smoothstep(0.4, 0.95, symmetry);
  F.forEach((f, i) => { if (i > 0) f.w = lerp(f.w, 1, even * 0.6); });
  const W = F.reduce((s, f) => s + f.w, 0);
  const field = (x, y) => F.reduce((s, f) => s + f.w * Math.log(Math.hypot(x - f.x, y - f.y) + 1e-3), 0) / W;

  const ext = spread * 1.9;
  const box = { minX: -ext, minY: -ext / stretch, maxX: ext, maxY: ext / stretch };
  const grid = sampleField(field, box, 210);
  // The figure-eight level: where the lobes of every focus first join up
  const crit = mergeLevel(grid, F, Math.log(2), Math.log(ext * 2));
  const rhoCrit = Math.exp(crit);

  const place = (p) => rotator(rot)({ x: p.x, y: p.y * stretch });
  // Same nesting rules as the single lemniscate: 3 to 10 layers, the innermost grows from the foci
  const layers = nestedScales(4 + complexity * 8);
  const outline = [];
  layers.forEach((scale0, l) => {
    const scale = Math.pow(scale0, 0.6 + focus * 0.9);
    // Layer 0 sits just past the merge, so the outline is one pinched curve through the saddles
    const rho = l === 0 ? rhoCrit * 1.012 : rhoCrit * scale;
    if (rho < 3) return;
    const isAccent = l === 0;
    for (const line of grid.trace(Math.log(rho))) {
      if (!line.closed) continue;
      const pts = smoothLine(line.pts, true).map(place);
      if (isAccent) outline.push(pts);
      scene.addPath(pts, {
        role: isAccent ? 'accent' : 'primary',
        isClosed: true,
        strokeWidthOverride: isAccent ? null : 0.75,
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: isAccent,
        outer: isAccent
      });
    }
  });

  // The shared axis: a guide running through the foci in turn
  const placed = F.map((f) => place(f));
  for (let i = 1; i < placed.length; i++) {
    scene.addPath([placed[0], placed[i]], { role: 'guide', isPolygonal: true, zPriority: 2, allowOvershoot: false });
  }
  focusNodes(scene, placed, { main: 3.2, other: 2.6 });
  const b = boundsOf(outline.length ? outline : [placed]);
  if (annotations) {
    scene.addPath([{ x: b.minX, y: (b.minY + b.maxY) / 2 }, { x: b.maxX, y: (b.minY + b.maxY) / 2 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
  }
  scene.setBounds(b);
  return scene;
}

// ---------------------------------------------------------------------------------------------
// Dipole Loops · Dipole and Split

function dipole(prng, controls, n, split) {
  const { complexity = 0.5, symmetry = 0.7, focus = 0.5, annotations = false } = controls;
  const scene = new Scene();
  const vertical = prng.boolean(0.5);
  const tilt = prng.boolean(0.6) ? 0 : prng.range(-0.25, 0.25);
  const hasCore = prng.boolean(0.6);
  const kMax = 240;
  // The chain of sources stays inside the outer loop, whatever the count
  const spacing = kMax * lerp(0.5, 0.34, (n - 2) / 2);
  // Sources stacked on one shared axis (local y), so a single rule runs through all of them
  const F = axialLayout(prng, n, symmetry).map((f) => ({ x: f.x * spacing, y: f.y * spacing, w: f.w }));
  const cy = (Math.min(...F.map((f) => f.y)) + Math.max(...F.map((f) => f.y))) / 2;
  F.forEach((f) => { f.y -= cy; });
  const W = F.reduce((s, f) => s + f.w, 0);

  const asym = 1 - symmetry;
  const sideScale = 1 - asym * 0.35; // low symmetry shrinks the +x lobes
  const gap = split ? kMax * 0.3 : 0;
  // Flux of superposed dipoles: ψ = Σ w·x²/r³. A single dipole's loops are r = k·sin²θ = 1/ψ
  const psi = (x, y) => {
    let s = 0;
    for (const f of F) {
      let dx = x - f.x;
      const dy = y - f.y;
      if (gap > 0) {
        // Split: each source's lobes are pushed off the axis by up to the gap (more away from
        // the source, none at it), leaving a lens-shaped opening along the rule
        const r0 = Math.hypot(dx, dy) + 1e-6;
        const g = gap * Math.sqrt(f.w) * Math.pow(Math.abs(dx) / r0, 0.55) * Math.min(1, r0 / (kMax * 0.3));
        // Soft clamp, so the levels don't all bunch up along the edge of the opening
        const m = Math.abs(dx) - g, soft = gap * 0.18;
        dx = Math.sign(dx) * (m + Math.sqrt(m * m + soft * soft)) / 2;
      }
      const r = Math.hypot(dx, dy) + 1e-6;
      s += (f.w * dx * dx) / (r * r * r);
    }
    return x > 0 ? s / sideScale : s;
  };

  const yExt = Math.max(...F.map((f) => Math.abs(f.y))) + kMax * 0.9;
  const xExt = kMax * 1.15 + gap;
  const box = { minX: -xExt, minY: -yExt, maxX: xExt, maxY: yExt };
  const grid = sampleField((x, y) => -psi(x, y), box, 240);

  const axisRot = (vertical ? 0 : Math.PI / 2) + tilt;
  const place = rotator(axisRot);
  // 5 to 14 loops per lobe, packed toward the sources by Focus; the outer ones wrap every source
  const loops = nestedScales(5 + complexity * 9);
  const spacingPow = lerp(0.7, 1.8, focus);
  const outline = [];
  loops.forEach((s, l) => {
    const k = kMax * Math.pow(s, spacingPow);
    if (k < 3) return;
    const isAccent = l === 0;
    for (const line of grid.trace(-W / k)) {
      if (!line.closed || line.pts.length < 6) continue;
      const pts = smoothLine(line.pts, line.closed).map(place);
      if (isAccent) outline.push(pts);
      scene.addPath(pts, {
        role: isAccent ? 'accent' : 'primary',
        isClosed: line.closed,
        strokeWidthOverride: isAccent ? null : 0.75,
        zPriority: isAccent ? 8 : 5,
        allowOvershoot: isAccent,
        outer: isAccent && line.closed && outline.length === 1
      });
    }
  });

  // One rule along the shared axis, through every source
  const span = yExt * 0.95;
  scene.addPath([place({ x: 0, y: -span }), place({ x: 0, y: span })], {
    role: split ? 'primary' : 'guide',
    isPolygonal: true,
    zPriority: split ? 5 : 2
  });
  if (hasCore) {
    F.forEach((f) => {
      const barLen = lerp(26, 46, complexity) * Math.sqrt(f.w);
      scene.addPath([place({ x: f.x, y: f.y - barLen }), place({ x: f.x, y: f.y + barLen })], {
        role: 'accent', isPolygonal: true, strokeWidthOverride: 3.2 * Math.sqrt(f.w), zPriority: 9, allowOvershoot: false
      });
    });
  }
  focusNodes(scene, F.map(place), { main: 3.2, other: 2.6 });
  if (annotations) {
    for (let t = -6; t <= 6; t++) {
      if (t === 0) continue;
      const yy = (t / 6) * span;
      const a = place({ x: -5, y: yy }), b = place({ x: 5, y: yy });
      scene.addTick(a.x, a.y, b.x, b.y, { role: 'annotation' });
    }
  }
  const corners = [{ x: -xExt, y: -span }, { x: xExt, y: -span }, { x: -xExt, y: span }, { x: xExt, y: span }].map(place);
  const ob = boundsOf(outline.length ? outline : [corners]);
  const rb = boundsOf([[place({ x: 0, y: -span }), place({ x: 0, y: span })]]);
  scene.setBounds({
    minX: Math.min(ob.minX, rb.minX), minY: Math.min(ob.minY, rb.minY),
    maxX: Math.max(ob.maxX, rb.maxX), maxY: Math.max(ob.maxY, rb.maxY)
  });
  return scene;
}

// ---------------------------------------------------------------------------------------------
// Field Lines · Multipole

function multipole(prng, controls, n) {
  const { complexity = 0.5, symmetry = 0.5, focus = 0.5, annotations = false } = controls;
  const scene = new Scene();
  const axisAngle = prng.range(0, Math.PI);
  const spread = 190 * lerp(1.15, 0.85, focus);
  const asym = 1 - smoothstep(0.55, 0.9, symmetry);
  const outer = predraw(prng, MAX_NATIVE_FOCI, (p) => ({ ang: p.range(-0.6, 0.6), q: p.range(0.85, 1.15) }));
  const F = focusLayout(prng, n, symmetry).map((f) => ({ x: f.x * spread, y: f.y * spread, w: f.w }));
  const cx = F.reduce((s, f) => s + f.x * f.w, 0) / F.reduce((s, f) => s + f.w, 0);
  const cy = F.reduce((s, f) => s + f.y * f.w, 0) / F.reduce((s, f) => s + f.w, 0);

  // Each focus is a sink with its own ring of sources, as in the single figure, but they share
  // one field: lines bend toward the neighbouring sinks and some cross over to them, so the
  // petals of neighbouring foci interleave instead of standing apart
  const numSources = prng.boolean(0.6) ? 3 : 2;
  const sources = [];
  F.forEach((f, i) => {
    let ax = f.x - cx, ay = f.y - cy;
    if (Math.hypot(ax, ay) < 1) { ax = Math.cos(axisAngle); ay = Math.sin(axisAngle); }
    const out = Math.atan2(ay, ax);
    const ring = i === 0 ? numSources : 2;
    const d = spread * 0.5 * Math.sqrt(f.w);
    for (let k = 0; k < ring; k++) {
      // The ring is turned so no source sits on the line between two foci
      const a = out + Math.PI / ring + (k / ring) * Math.PI * 2 + outer[i].ang * asym;
      sources.push({ x: f.x + d * Math.cos(a), y: f.y + d * Math.sin(a), q: f.w * outer[(i + k) % MAX_NATIVE_FOCI].q, host: i });
    }
  });
  const S = sources.reduce((s, p) => s + p.q, 0);
  const sinks = F.map((f, i) => {
    const own = sources.filter((p) => p.host === i).reduce((s, p) => s + p.q, 0);
    return { x: f.x, y: f.y, q: -1.25 * own };
  });
  const poles = [...sources, ...sinks];

  const fieldDir = (x, y) => {
    let fx = 0, fy = 0;
    for (const p of poles) {
      const dx = x - p.x, dy = y - p.y;
      const r2 = dx * dx + dy * dy + 18;
      const r3 = r2 * Math.sqrt(r2);
      fx += (p.q * dx) / r3;
      fy += (p.q * dy) / r3;
    }
    const m = Math.hypot(fx, fy);
    return m < 1e-12 ? { x: 0, y: 0 } : { x: fx / m, y: fy / m };
  };
  const rk4 = (pt, h) => {
    const k1 = fieldDir(pt.x, pt.y);
    const k2 = fieldDir(pt.x + 0.5 * h * k1.x, pt.y + 0.5 * h * k1.y);
    const k3 = fieldDir(pt.x + 0.5 * h * k2.x, pt.y + 0.5 * h * k2.y);
    const k4 = fieldDir(pt.x + h * k3.x, pt.y + h * k3.y);
    return { x: pt.x + (h / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x), y: pt.y + (h / 6) * (k1.y + 2 * k2.y + 2 * k3.y + k4.y) };
  };
  for (const p of poles) scene.addExclusionHalo(p.x, p.y, 8);

  // Same line budget as one figure, shared across the sources
  const total = (14 + complexity * 16) * (1.4 + 0.45 * n);
  const clip = spread * 2.2;
  const traced = [];
  sources.forEach((src, si) => {
    const rays = total * (src.q / S);
    for (let r = 0; r < Math.ceil(rays); r++) {
      const fade = clamp01(rays - r);
      const u = Math.pow(Math.sin((Math.PI * r) / (2 * rays)), 2);
      const a0 = axisAngle + u * Math.PI * 2;
      let cur = { x: src.x + 10 * Math.cos(a0), y: src.y + 10 * Math.sin(a0) };
      const pts = [cur];
      let sink = -1;
      for (let s = 0; s < 260; s++) {
        cur = rk4(cur, 6);
        pts.push(cur);
        if (Math.hypot(cur.x - cx, cur.y - cy) > clip) break;
        sink = sinks.findIndex((k) => Math.hypot(cur.x - k.x, cur.y - k.y) < 9);
        if (sink >= 0) break;
      }
      if (sink >= 0 && pts.length >= 4) traced.push({ pts, fade, r, sink });
    }
  });

  let accent = false;
  for (const { pts, fade, r } of traced) {
    const isAccent = !accent && r === 2;
    if (isAccent) accent = true;
    scene.addPath(pts, {
      role: isAccent ? 'accent' : 'primary',
      respectHalos: true,
      zPriority: isAccent ? 8 : 5,
      reachEnds: 'end',
      opacity: fade < 1 ? fade : null
    });
    if (annotations && r % 5 === 0 && pts.length >= 10) {
      const mid = Math.floor(pts.length / 2);
      const a = pts[mid - 1], b = pts[mid + 1];
      scene.addArrow(pts[mid].x, pts[mid].y, Math.atan2(b.y - a.y, b.x - a.x), 6.5, { filled: false, role: 'node' });
    }
  }
  for (const s of sources) scene.addDot(s.x, s.y, 2.4, { filled: false, role: 'node' });
  focusNodes(scene, sinks, { main: 3.8, other: 3 });
  scene.setBounds(boundsOf(traced.length ? traced.map((t) => t.pts) : [poles]));
  return scene;
}

// ---------------------------------------------------------------------------------------------
// Field Lines · Parallel Ribbon

/** Catmull-Rom spine through the given points, returned as an arc-length sampler. */
function spineThrough(pts) {
  const ext = [
    { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y },
    ...pts,
    { x: 2 * pts[pts.length - 1].x - pts[pts.length - 2].x, y: 2 * pts[pts.length - 1].y - pts[pts.length - 2].y }
  ];
  const dense = [];
  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
    for (let s = 0; s < 24; s++) {
      const t = s / 24, t2 = t * t, t3 = t2 * t;
      dense.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
      });
    }
  }
  dense.push(pts[pts.length - 1]);
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y));
  const L = cum[cum.length - 1];
  const at = (u) => {
    const target = clamp01(u) * L;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < target) i++;
    const f = (target - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    const a = dense[i - 1], b = dense[i];
    const tx = b.x - a.x, ty = b.y - a.y, tl = Math.hypot(tx, ty) || 1;
    return { x: a.x + tx * f, y: a.y + ty * f, nx: -ty / tl, ny: tx / tl };
  };
  // Arc-length position of each control point
  const knots = pts.map((p) => {
    let best = 0, bd = Infinity;
    dense.forEach((d, i) => { const dd = Math.hypot(d.x - p.x, d.y - p.y); if (dd < bd) { bd = dd; best = i; } });
    return cum[best] / L;
  });
  return { at, L, knots };
}

function ribbon(prng, controls, n) {
  const { complexity = 0.5, symmetry = 0.5, focus = 0.5 } = controls;
  const scene = new Scene();
  const N = Math.round(32 + complexity * 16);
  const waveFreq = prng.range(0.75, 1.05);
  const waveAmp = prng.range(48, 88);
  const rotAngle = prng.range(-0.35, 0.35);
  const bends = predraw(prng, MAX_NATIVE_FOCI + 1, (p) => p.range(-1, 1));
  const weights = predraw(prng, MAX_NATIVE_FOCI, (p, i) => (i === 0 ? 1 : p.range(0.45, 0.8)));
  const spanY = 340;
  const step = 400;
  const bendAmt = 55 * (1 - smoothstep(0.55, 0.95, symmetry) * 0.6);
  // The bundle runs end to start through every focus; the main focus sits in the middle
  const order = n === 2 ? [0, 1] : n === 3 ? [1, 0, 2] : [1, 0, 2, 3];
  const ctrl = [];
  for (let k = 0; k < n + 2; k++) {
    const x = (k - (n + 1) / 2) * step;
    ctrl.push({ x, y: bends[k % bends.length] * bendAmt * (k === 0 || k === n + 1 ? 0.4 : 1) });
  }
  const spine = spineThrough(ctrl);
  const foci = order.map((fi, k) => ({ u: spine.knots[k + 1], w: weights[fi], main: fi === 0 }));
  const rot = rotator(rotAngle);

  const pinchBase = 0.28 * (1 - focus);
  // Width along the bundle: pinched at each focus, swelling between them
  const envelope = (u) => {
    let e = 1;
    for (const f of foci) {
      const pinch = pinchBase + (1 - f.w) * 0.35;
      const d = Math.abs(u - f.u) / (1 / (n + 1));
      e = Math.min(e, pinch + (1 - pinch) * Math.pow(Math.sin(Math.min(1, d) * Math.PI / 2), 1.3));
    }
    return e;
  };

  const all = [];
  const steps = 60 * n;
  for (let i = 0; i < N; i++) {
    const uu = Math.pow(Math.sin((Math.PI * i) / (2 * Math.max(1, N - 1))), 2);
    const yBase = (uu - 0.5) * spanY;
    const isAccent = i === Math.floor(N * 0.5);
    const pieces = [];
    let cur = null;
    for (let st = 0; st <= steps; st++) {
      const u = st / steps;
      const phase = u * Math.PI * waveFreq * (n + 1) * 0.5 + (uu - 0.5) * 1.4;
      const s = spine.at(u);
      const off = envelope(u) * (yBase + Math.sin(phase) * waveAmp * 0.45);
      const pt = rot({ x: s.x + s.nx * off, y: s.y + s.ny * off });
      const front = Math.cos(phase) >= -0.05;
      if (!cur || cur.front !== front) {
        cur = { front, pts: [], hasStart: st === 0 };
        pieces.push(cur);
      }
      // Near-duplicate points (where a line crosses the pinch) make the curve smoothing spike
      const last = cur.pts[cur.pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 1.5) cur.pts.push(pt);
      all.push(pt);
    }
    if (cur) cur.hasEnd = true;
    for (const piece of pieces) {
      // Skip slivers: their end direction is noise and Reach would fling it across the figure
      if (piece.pts.length < 3) continue;
      const reachEnds = piece.hasStart && piece.hasEnd ? 'both' : piece.hasStart ? 'start' : piece.hasEnd ? 'end' : 'none';
      if (piece.front) {
        scene.addPath(piece.pts, {
          role: isAccent ? 'accent' : 'primary', visibility: 'front', strokeWidthOverride: isAccent ? null : 0.72,
          allowKnockout: false, zPriority: isAccent ? 8 : 5, reachEnds
        });
      } else {
        scene.addPath(piece.pts, { role: 'primary', visibility: 'back', strokeWidthOverride: 0.65, zPriority: 1, reachEnds });
      }
    }
  }
  const nodes = foci.slice().sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0)).map((f) => {
    const s = spine.at(f.u);
    return rot({ x: s.x, y: s.y });
  });
  focusNodes(scene, nodes, { main: 3.2, other: 2.6 });
  scene.setBounds(boundsOf([all]));
  return scene;
}

// ---------------------------------------------------------------------------------------------
// Orbit Systems · Keplerian

function keplerian(prng, controls, n) {
  const { complexity = 0.5, symmetry = 0.5, focus = 0.5 } = controls;
  const scene = new Scene();
  const MAX_ORBITS = 20;
  const orbits = predraw(prng, MAX_ORBITS, (p) => ({
    e: p.range(0.28, 0.72),
    omega: p.range(0, Math.PI * 2),
    rMax: p.range(0.55, 0.94),
    node: p.range(0.5, 2.2),
    host: p.next(),
    pair: p.next()
  }));
  const even = smoothstep(0.55, 0.85, symmetry);
  const spread = 120 * lerp(1.15, 0.9, focus);
  const F = focusLayout(prng, n, symmetry).map((f) => ({ x: f.x * spread, y: f.y * spread, w: f.w }));
  const W = F.reduce((s, f) => s + f.w, 0);
  const cx = F.reduce((s, f) => s + f.x * f.w, 0) / W;
  const cy = F.reduce((s, f) => s + f.y * f.w, 0) / W;
  F.forEach((f) => { f.x -= cx; f.y -= cy; });
  // Each focus gets an orbit reach by weight; one boundary holds them all
  const reach = F.map((f) => 150 * Math.sqrt(f.w));
  const boundaryR = Math.max(...F.map((f, i) => Math.hypot(f.x, f.y) + reach[i])) * 1.08;
  const pairs = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);

  scene.addCircle(0, 0, boundaryR, { role: 'accent', strokeWidthOverride: 1.5, zPriority: 8, allowOvershoot: true, outer: true });
  const innerF = 2 + smoothstep(0.5, 0.85, complexity);
  for (let r = 1; r <= Math.ceil(innerF); r++) {
    const g = growthOf(r - 1, innerF);
    if (g <= 0.02) continue;
    const rr = boundaryR * (0.55 + (r / (innerF + 1)) * 0.38);
    scene.addCircle(0, 0, rr, { role: 'secondary', strokeWidthOverride: 0.6, zPriority: 2, opacity: g < 1 ? 0.85 * g : null });
  }

  // 10 to 20 orbits; about a third are confocal orbits round a pair of foci (the Keplerian 2 look)
  const orbitF = 10 + complexity * 10;
  for (let i = 0; i < Math.ceil(orbitF); i++) {
    const g = growthOf(i, orbitF);
    if (g <= 0.02) continue;
    const o = orbits[i];
    const opts = { role: 'primary', strokeWidthOverride: 0.7, zPriority: 5, opacity: g < 1 ? g : null };
    if (o.pair < 0.34) {
      const [a, b] = pairs[Math.floor(o.host * pairs.length) % pairs.length];
      const A = F[a], B = F[b];
      const c = Math.hypot(B.x - A.x, B.y - A.y) / 2;
      // Eccentricity from the drawn value; the major axis grows until it nearly meets the boundary
      const e = lerp(0.55, 0.92, (o.e - 0.28) / 0.44);
      const aa = Math.min(c / e, boundaryR * 0.92 - c * 0.2);
      if (!(aa > c * 1.02)) continue;
      const bb = Math.sqrt(aa * aa - c * c);
      scene.addEllipse((A.x + B.x) / 2, (A.y + B.y) / 2, aa, bb, Math.atan2(B.y - A.y, B.x - A.x), opts);
    } else {
      // Host by weight, so the main focus carries most orbits
      let pick = o.host * W, h = 0;
      while (h < n - 1 && pick > F[h].w) { pick -= F[h].w; h++; }
      const f = F[h];
      const evenAng = (i / orbitF) * Math.PI * 2;
      let dAng = evenAng - o.omega;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      const omega = o.omega + dAng * even;
      const rMax = reach[h] * o.rMax;
      const a = rMax / (1 + o.e);
      const b = a * Math.sqrt(1 - o.e * o.e);
      const cd = a * o.e;
      scene.addEllipse(f.x - cd * Math.cos(omega), f.y - cd * Math.sin(omega), a, b, omega, opts);
      if (i % 3 === 0) {
        const th = omega + o.node;
        const rn = (a * (1 - o.e * o.e)) / (1 + o.e * Math.cos(th - omega));
        const rr = 2.2 * smoothstep(0.3, 1, g);
        if (rr > 0.3) scene.addDot(f.x + rn * Math.cos(th), f.y + rn * Math.sin(th), rr, { filled: true, role: 'node' });
      }
    }
  }
  focusNodes(scene, F, { main: 3.6, other: 3 });
  scene.setBounds({ minX: -boundaryR, minY: -boundaryR, maxX: boundaryR, maxY: boundaryR });
  return scene;
}

// ---------------------------------------------------------------------------------------------
// Stripe Fields · Wave Band and Wave Frame

const MAX_STRIPES = 48;
function stripePositions(count) {
  const out = [];
  for (let i = 0; i < count - 1e-6 && i < MAX_STRIPES - 1; i++) out.push({ i, at: i / count, fade: clamp01(count - i) });
  out.push({ i: out.length, at: 1, fade: 1 });
  return out;
}

function waveBand(prng, controls, n) {
  const { complexity = 0.5, symmetry = 0.7, focus = 0.5, annotations = false } = controls;
  const scene = new Scene();
  const irregular = 1 - symmetry;
  const noise = predraw(prng, MAX_STRIPES, (p) => p.range(-1, 1));
  const baseW = 280;
  const H = baseW * prng.range(0.22, 0.4);
  const k = prng.range(2, 4.2) * Math.PI;
  const amp = prng.range(0.3, 0.75) * H;
  const drift = prng.range(-0.35, 0.35);
  const sats = predraw(prng, MAX_NATIVE_FOCI, (p, i) => ({ dy: p.range(-1, 1), w: i === 0 ? 1 : p.range(0.5, 0.8), phase: p.range(0, Math.PI * 2) }));
  // One long band; each focus has its own axis and swell along it, the main one in the middle
  const W = baseW * (1 + 0.32 * (n - 1));
  const order = n === 2 ? [0, 1] : n === 3 ? [1, 0, 2] : [1, 0, 2, 3];
  const axes = order.map((fi, slot) => ({
    x: -W + ((slot + 0.5) / n) * 2 * W + sats[fi].dy * W * 0.04,
    w: sats[fi].w,
    lift: (fi === 0 ? 0 : sats[fi].dy) * H * 0.9 * irregular,
    main: fi === 0
  }));
  const envWidth = lerp(0.9, 0.3, focus) / n;
  const env = (x) => axes.reduce((s, a) => Math.max(s, a.w * Math.exp(-Math.pow(((x - a.x) / W) / envWidth, 2))), 0);
  // The band rises and falls through the axes, so it reads as one body, not segments
  const lift = (x) => axes.reduce((s, a) => s + a.lift * Math.exp(-Math.pow((x - a.x) / (W / n), 2)), 0);

  const count = 6 + complexity * 16;
  const all = [];
  for (const { i, at, fade } of stripePositions(count)) {
    const y0 = -H + at * 2 * H;
    const phase = i * drift + noise[i] * irregular * 0.9;
    const pts = [];
    const steps = 72 * n;
    for (let st = 0; st <= steps; st++) {
      const x = -W + (st / steps) * 2 * W;
      const e = env(x);
      // The band thickens and its waves swell at every focus
      pts.push({ x, y: y0 * (0.75 + 0.45 * e) + lift(x) + amp * (0.15 + 0.85 * e) * Math.sin((x / baseW) * k + phase) * 0.6 });
    }
    all.push(pts);
    const isAccent = i === Math.floor(count / 2);
    scene.addPath(pts, {
      role: isAccent ? 'accent' : 'primary',
      strokeWidthOverride: isAccent ? null : 0.75,
      zPriority: isAccent ? 8 : 5,
      opacity: fade < 1 ? fade : null
    });
  }
  // An axis with end ticks at every focus; the main one runs longest
  let top = Infinity, bot = -Infinity;
  for (const a of axes) {
    const reach = (H + amp * 0.7 * a.w + 16) * (a.main ? 1 : 0.8);
    const y0 = lift(a.x);
    const t = y0 - reach, b = y0 + reach;
    top = Math.min(top, t); bot = Math.max(bot, b);
    const tick = a.main ? 9 : 6;
    scene.addPath([{ x: a.x, y: t }, { x: a.x, y: b }], { role: 'primary', isPolygonal: true, zPriority: 6 });
    scene.addPath([{ x: a.x - tick, y: t }, { x: a.x + tick, y: t }], { role: 'primary', isPolygonal: true, zPriority: 6, allowOvershoot: false });
    scene.addPath([{ x: a.x - tick, y: b }, { x: a.x + tick, y: b }], { role: 'primary', isPolygonal: true, zPriority: 6, allowOvershoot: false });
    scene.addDot(a.x, y0, a.main ? 3 : 2.2, { filled: true, role: 'node', isGlow: a.main });
  }
  scene.addDot(-W, -H + lift(-W), 2.4, { filled: true, role: 'node' });
  scene.addDot(W, -H + lift(W), 2.4, { filled: true, role: 'node' });
  if (annotations) {
    scene.addPath([{ x: -W * 1.04, y: bot + 14 }, { x: W * 1.04, y: bot + 14 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    for (let t = 0; t <= 10 * n; t++) {
      const x = -W + (t / (10 * n)) * 2 * W;
      scene.addTick(x, bot + 9, x, bot + 19, { role: 'annotation' });
    }
  }
  const b = boundsOf(all);
  scene.setBounds({ minX: -W, minY: Math.min(b.minY, top), maxX: W, maxY: Math.max(b.maxY, bot) });
  return scene;
}

function waveFrame(prng, controls, n) {
  const { complexity = 0.5, symmetry = 0.7, focus = 0.5, annotations = false } = controls;
  const scene = new Scene();
  const irregular = 1 - symmetry;
  const noise = predraw(prng, MAX_STRIPES, (p) => p.range(-1, 1));
  const baseH = 220;
  const aspect = prng.range(0.6, 1.5);
  const freq = prng.range(0.8, 2.2);
  const amp = prng.range(10, 26);
  const phaseStep = prng.range(-0.25, 0.25);
  const hasBar = prng.boolean(0.5);
  const inset = 12;
  // One frame, grown to hold every focus; the stripes swell and part round each one
  const H = baseH * (1 + 0.18 * (n - 1));
  const W = Math.max(baseH * aspect, H * 0.8) * (1 + 0.3 * (n - 1));
  const F = focusLayout(prng, n, symmetry);
  const fx = F.map((f) => f.x), fy = F.map((f) => f.y);
  const ux = (Math.max(...fx) - Math.min(...fx)) || 1, uy = (Math.max(...fy) - Math.min(...fy)) || 1;
  const mx = (Math.max(...fx) + Math.min(...fx)) / 2, my = (Math.max(...fy) + Math.min(...fy)) / 2;
  const foci = F.map((f) => ({
    x: ((f.x - mx) / ux) * W * 1.05,
    y: ((f.y - my) / uy) * H * 0.95,
    w: f.w
  }));
  // Each focus is a small round opening the stripes flow round (a cylinder in a stream);
  // Focus tightens the openings, and the waves swell beside them
  const holeR = foci.map((f) => lerp(0.24, 0.15, focus) * Math.min(W, H) * Math.sqrt(f.w));
  const swellR = Math.min(W, H) * 0.55;

  const frame = [{ x: -W, y: -H }, { x: W, y: -H }, { x: W, y: H }, { x: -W, y: H }];
  scene.addPath(frame, { role: 'accent', isClosed: true, isPolygonal: true, zPriority: 8, allowOvershoot: true, outer: true });

  // Stream function of a vertical flow past every opening: ψ = x − Σ a²(x − fx)/r², plus the
  // stripes' own wave. Its level lines are the stripes, open at the frame's top and bottom
  const stream = (x, y) => {
    let v = x, swell = 0;
    for (let i = 0; i < foci.length; i++) {
      const f = foci[i], a = holeR[i];
      const dx = x - f.x, dy = y - f.y;
      const r2 = Math.max(dx * dx + dy * dy, a * a);
      v -= (a * a * dx) / r2;
      swell = Math.max(swell, f.w * Math.exp(-(dx * dx + dy * dy) / (swellR * swellR)));
    }
    return v - amp * (0.35 + 1.3 * swell) * Math.sin((y / baseH) * Math.PI * freq);
  };
  const box = { minX: -W + 2, minY: -H + inset, maxX: W - 2, maxY: H - inset };
  const grid = sampleField(stream, box, 260);
  const count = (8 + complexity * 24) * (1 + 0.35 * (n - 1));
  for (const { i, at, fade } of stripePositions(count)) {
    const level = -W + inset + at * (2 * (W - inset)) + noise[i] * irregular * 6 + i * phaseStep * 4;
    for (const line of grid.trace(level)) {
      if (line.closed || line.pts.length < 6) continue;
      // Stripes stop at an opening and resume past it
      let run = [];
      const flush = () => {
        if (run.length >= 3) scene.addPath(smoothLine(run, false), { role: 'primary', strokeWidthOverride: 0.75, zPriority: 5, opacity: fade < 1 ? fade : null });
        run = [];
      };
      for (const p of line.pts) {
        const inside = foci.some((f, k) => Math.hypot(p.x - f.x, p.y - f.y) < holeR[k] * 1.04);
        if (inside) flush(); else run.push(p);
      }
      flush();
    }
  }
  foci.forEach((f, i) => {
    scene.addCircle(f.x, f.y, holeR[i], { role: i === 0 ? 'accent' : 'primary', zPriority: 7, strokeWidthOverride: i === 0 ? null : 0.9 });
  });
  focusNodes(scene, foci, { main: 3, other: 2.2 });

  let bottom = H;
  if (hasBar) {
    const y = H + 22;
    scene.addPath([{ x: -W, y }, { x: W, y }], { role: 'accent', isPolygonal: true, strokeWidthOverride: 4.2, zPriority: 9 });
    bottom = y + 3;
  }
  if (annotations) {
    for (let k = 0; k <= 8 * n; k++) {
      const x = -W + (k / (8 * n)) * 2 * W;
      scene.addTick(x, -H - 6, x, -H - 14, { role: 'annotation' });
    }
  }
  scene.setBounds({ minX: -W, minY: -H, maxX: W, maxY: bottom });
  return scene;
}

// ---------------------------------------------------------------------------------------------

export const NATIVE_FOCI = {
  'lobes/lemniscate': lemniscate,
  'dipole_loops/dipole': (p, c, n) => dipole(p, c, n, false),
  'dipole_loops/split': (p, c, n) => dipole(p, c, n, true),
  'field_lines/multipole_rk4': multipole,
  'field_lines/parallel_ribbon': ribbon,
  'orbit_systems/keplerian': keplerian,
  'stripe_fields/wave_band': waveBand,
  'stripe_fields/wave_frame': waveFrame
};

/** The family's own multi-focus figure, or null when it still uses the generic route. */
export function nativeMultiFocus(familyId, subMode, prng, controls, count) {
  const fn = NATIVE_FOCI[subMode ? `${familyId}/${subMode}` : familyId];
  return fn ? fn(prng, controls, count) : null;
}
