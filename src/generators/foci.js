/**
 * Focal points: 1–4 figures of the same family, joined into one design.
 *
 * The first figure stays exactly where it is; the others are smaller figures of the same
 * family (their own seeds) placed around it: 2 = a pair on a seeded axis, 3 = a triangle,
 * 4 = a diamond.
 *
 * Cohesion comes from each figure's OUTERMOST geometry. Connectors are not drawn in the gap
 * as a separate motif; they continue the outer geometry of the figures they join:
 * - Closed outline (a boundary ring, ellipse, lobe or frame): strands leave the outline along
 *   its own tangent, peel off toward the neighbour and land tangent on its outline (the way a
 *   spiral arm unwinds). Tangent "belt" lines wrap neighbouring outlines into one hull.
 * - Open edge (spiral arms, rays, streamlines, waves): the outermost stroke ends facing the
 *   neighbour keep going in their own direction and land on the neighbour's facing ends.
 * Connectors copy the stroke style of the outline they continue, and figures are spaced by
 * their real outline size, not their bounding box.
 *
 * Two families keep a motif of their own that already continues their outer geometry:
 * Keplerian orbits (confocal ellipses around both foci) and spirals (a double spiral).
 *
 * Complexity sets how many strands there are; Symmetry squares up the axis and evens out
 * the strands. Random values are drawn up front, so those controls never reshuffle figures.
 */

import { Scene } from '../scene.js';
import { createPRNG } from '../math.js';
import { mergeInto } from './compose.js';
import { smoothstep, lerp, predraw, growthOf } from './smooth.js';

export const MAX_FOCI = 4;

export function normalizeFoci(v) {
  const n = Math.round(Number(v));
  return n >= 1 && n <= MAX_FOCI ? n : 1;
}

// ---------- vector helpers ----------
const P = (x, y) => ({ x, y });
const add = (a, b) => P(a.x + b.x, a.y + b.y);
const sub = (a, b) => P(a.x - b.x, a.y - b.y);
const mul = (a, k) => P(a.x * k, a.y * k);
const dot = (a, b) => a.x * b.x + a.y * b.y;
const len = (a) => Math.hypot(a.x, a.y);
const norm = (a) => { const l = len(a) || 1; return P(a.x / l, a.y / l); };
const dir = (ang) => P(Math.cos(ang), Math.sin(ang));
const dist = (a, b) => len(sub(a, b));
const rotate = (v, a) => P(v.x * Math.cos(a) - v.y * Math.sin(a), v.x * Math.sin(a) + v.y * Math.cos(a));
const opacityOf = (g) => (g < 1 ? g : null);

// ---------- reading a figure's outer geometry ----------

const OUTLINE_SAMPLES = 180;

/** A closed outer path as evenly spaced points. */
function sampleClosed(p) {
  const pts = [];
  if (p.kind === 'circle' || p.kind === 'ellipse') {
    const rx = p.kind === 'circle' ? p.r : p.rx, ry = p.kind === 'circle' ? p.r : p.ry;
    for (let i = 0; i < OUTLINE_SAMPLES; i++) {
      const t = (i / OUTLINE_SAMPLES) * Math.PI * 2;
      pts.push(add(P(p.cx, p.cy), rotate(P(rx * Math.cos(t), ry * Math.sin(t)), p.rotation || 0)));
    }
    return pts;
  }
  // Closed polyline: resample by arc length
  const src = [...p.points, p.points[0]];
  const cum = [0];
  for (let i = 1; i < src.length; i++) cum.push(cum[i - 1] + dist(src[i], src[i - 1]));
  const total = cum[cum.length - 1] || 1;
  let k = 1;
  for (let i = 0; i < OUTLINE_SAMPLES; i++) {
    const target = (i / OUTLINE_SAMPLES) * total;
    while (k < src.length - 1 && cum[k] < target) k++;
    const f = (target - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1]);
    pts.push(add(src[k - 1], mul(sub(src[k], src[k - 1]), f)));
  }
  return pts;
}

/** The look of the stroke a connector continues (no taper: that belongs to the source). */
const styleOf = (p) => ({
  role: p.role === 'guide' || p.role === 'annotation' ? 'primary' : p.role,
  strokeWidthOverride: p.strokeWidthOverride ?? null,
  dotted: !!p.dotted,
  dotSpacing: p.dotSpacing ?? 6
});
const PLAIN = { role: 'primary', strokeWidthOverride: null, dotted: false, dotSpacing: 6 };

function arcPoint(p, t) {
  return add(P(p.cx, p.cy), rotate(P(p.rx * Math.cos(t), p.ry * Math.sin(t)), p.rotation || 0));
}
function arcTangent(p, t) {
  return norm(rotate(P(-p.rx * Math.sin(t), p.ry * Math.cos(t)), p.rotation || 0));
}

/**
 * The figure's outer geometry, in its own coordinates:
 *   closed: { closed: true, c, pts, radius, style }
 *   open:   { closed: false, c, ends: [{ p, t (outgoing direction), style }], radius }
 */
function describeFigure(sc) {
  const b = sc.coreBounds || sc.computeFallbackBounds();
  const outer = sc.paths.find((p) => p.outer && (p.kind === 'circle' || p.kind === 'ellipse' ||
    (p.kind === 'polyline' && p.isClosed && p.points.length > 2)));
  if (outer) {
    const pts = sampleClosed(outer);
    const c = outer.kind === 'polyline'
      ? mul(pts.reduce((s, q) => add(s, q), P(0, 0)), 1 / pts.length)
      : P(outer.cx, outer.cy);
    return { closed: true, c, pts, radius: Math.max(...pts.map((q) => dist(q, c))), style: styleOf(outer) };
  }

  const c = P((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  let radius = 0;
  const ends = [];
  for (const p of sc.paths) {
    if (p.role === 'annotation') continue;
    if (p.kind === 'circle') radius = Math.max(radius, dist(P(p.cx, p.cy), c) + p.r);
    else if (p.kind === 'ellipse' || p.kind === 'arc') radius = Math.max(radius, dist(P(p.cx, p.cy), c) + Math.max(p.rx, p.ry));
    else if (p.points) for (const q of p.points) radius = Math.max(radius, dist(q, c));

    if (p.isClosed || p.role === 'guide') continue;
    const style = styleOf(p);
    if (p.kind === 'polyline' && p.points.length >= 2) {
      const pts = p.points, n = pts.length;
      if (p.reachEnds !== 'end' && p.reachEnds !== 'none') ends.push({ p: pts[0], t: norm(sub(pts[0], pts[1])), style });
      if (p.reachEnds !== 'start' && p.reachEnds !== 'none') ends.push({ p: pts[n - 1], t: norm(sub(pts[n - 1], pts[n - 2])), style });
    } else if (p.kind === 'arc') {
      ends.push({ p: arcPoint(p, p.startAngle), t: mul(arcTangent(p, p.startAngle), -Math.sign(p.endAngle - p.startAngle) || -1), style });
      ends.push({ p: arcPoint(p, p.endAngle), t: mul(arcTangent(p, p.endAngle), Math.sign(p.endAngle - p.startAngle) || 1), style });
    }
  }
  return { closed: false, c, ends, radius: Math.max(1, radius) };
}

/** The same description moved by a uniform scale `k` + translation `map`. */
function mapDescription(info, map, k) {
  if (info.closed) return { ...info, c: map(info.c), pts: info.pts.map(map), radius: info.radius * k };
  return { ...info, c: map(info.c), radius: info.radius * k, ends: info.ends.map((e) => ({ ...e, p: map(e.p) })) };
}

// ---------- ports: where connectors leave a figure ----------

/**
 * Points on a closed outline facing `w` (unit vector toward the neighbour), spread over
 * ±spreadMax around it, each leaving mostly along the outline's own tangent.
 */
function outlinePorts(pts, c, w, count, spreadMax, tangency, style) {
  const ports = [];
  const base = Math.atan2(w.y, w.x);
  for (let j = 0; j < count; j++) {
    const f = count === 1 ? 0 : lerp(-1, 1, j / (count - 1));
    const target = base + f * spreadMax;
    let best = 0, bestD = Infinity;
    pts.forEach((q, i) => {
      let d = Math.atan2(q.y - c.y, q.x - c.x) - target;
      d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      if (d < bestD) { bestD = d; best = i; }
    });
    const n = pts.length;
    const p = pts[best];
    let tan = norm(sub(pts[(best + 1) % n], pts[(best - 1 + n) % n]));
    // Head toward the neighbour; on the axis itself, toward the side the port sits on
    const side = dot(sub(p, c), P(-w.y, w.x)) >= 0 ? 1 : -1;
    const lean = dot(tan, w) + 1e-3 * side * dot(tan, P(-w.y, w.x));
    if (lean < 0) tan = mul(tan, -1);
    const radial = norm(sub(p, c));
    ports.push({ p, t: norm(add(mul(tan, tangency), mul(radial, 1 - tangency))), style });
  }
  return ports;
}

/** Ports for one side of an edge. Open figures offer their outermost stroke ends facing `w`. */
function portsFor(info, w, count, spreadMax, tangency) {
  if (info.closed) return outlinePorts(info.pts, info.c, w, count, spreadMax, tangency, info.style);
  const facing = info.ends
    .filter((e) => {
      const rel = sub(e.p, info.c);
      return dot(rel, w) > 0.12 * info.radius && len(rel) > 0.5 * info.radius && dot(e.t, w) > -0.2;
    })
    // Ends running sideways are steered toward the neighbour, so they continue instead of looping
    .map((e) => ({ ...e, t: norm(add(e.t, mul(w, Math.max(0, 0.7 - dot(e.t, w))))) }));
  if (facing.length >= 2) return facing;
  // Nothing faces the neighbour: leave from a ring just inside the figure's reach
  const ring = Array.from({ length: 120 }, (_, i) => add(info.c, mul(dir((i / 120) * Math.PI * 2), info.radius * 0.92)));
  return outlinePorts(ring, info.c, w, count, spreadMax, tangency, facing[0]?.style || PLAIN);
}

/** `k` ports spread evenly across a list sorted by offset across the axis. */
function pick(list, k) {
  if (list.length <= k) return list;
  return Array.from({ length: k }, (_, i) => list[Math.round(((i + 0.5) / k) * list.length - 0.5)]);
}

/** Cubic Bézier: leaves pA along tA and arrives at pB along -tB. */
function strand(pA, tA, pB, tB, L, steps = 44) {
  const p1 = add(pA, mul(tA, L)), p2 = add(pB, mul(tB, L));
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, s = 1 - t;
    pts.push(P(
      s * s * s * pA.x + 3 * s * s * t * p1.x + 3 * s * t * t * p2.x + t * t * t * pB.x,
      s * s * s * pA.y + 3 * s * s * t * p1.y + 3 * s * t * t * p2.y + t * t * t * pB.y
    ));
  }
  return pts;
}

/** Furthest outline point in direction n. */
const support = (pts, n) => pts.reduce((best, q) => (dot(q, n) > dot(best, n) ? q : best), pts[0]);

/** External tangent between two closed outlines on side `s` of the axis (pulley belt). */
function beltLine(A, B, nrm, s) {
  let n = mul(nrm, s);
  let pA = support(A.pts, n), pB = support(B.pts, n);
  for (let it = 0; it < 6; it++) {
    const d = norm(sub(pB, pA));
    n = P(-d.y, d.x);
    if (dot(n, nrm) * s < 0) n = mul(n, -1);
    pA = support(A.pts, n);
    pB = support(B.pts, n);
  }
  return [pA, pB];
}

// ---------- connectors ----------

/** Joins two figures by continuing their outer geometry (see header). */
function outerGeometryConnector(s, ctx) {
  const { infoA, infoB, u, nrm, d, rnd } = ctx;
  const kF = lerp(2, 7, ctx.c) * ctx.load;
  const k = Math.max(1, Math.ceil(kF));
  const spreadMax = lerp(0.55 + rnd[1] * 0.6, 0.85, ctx.even);
  const tangency = lerp(0.55, 0.95, rnd[2]);
  const crossed = rnd[0] < 0.6;
  const reach = d * lerp(0.28 + rnd[3] * 0.2, 0.36, ctx.even);
  const offset = (p) => dot(sub(p, ctx.M), nrm);

  let portsA = pick(portsFor(infoA, u, k, spreadMax, tangency).sort((a, b) => offset(a.p) - offset(b.p)), k);
  let portsB = pick(portsFor(infoB, mul(u, -1), k, spreadMax, tangency).sort((a, b) => offset(a.p) - offset(b.p)), k);
  const m = Math.min(portsA.length, portsB.length);
  portsA = pick(portsA, m);
  portsB = pick(portsB, m);
  // Parallel pairs arch over the gap; crossed pairs make S-curves through the middle
  if (crossed) portsB = portsB.slice().reverse();

  // Outermost strands first, so the newest (fading) one is an inner strand
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => Math.abs(b - (m - 1) / 2) - Math.abs(a - (m - 1) / 2));
  order.forEach((i, rank) => {
    const g = m === k ? growthOf(rank, kF) : 1;
    if (g <= 0.02) return;
    const a = portsA[i], b = portsB[i];
    // Handles never longer than half the span, so strands bend without loops or cusps
    const L = Math.min(reach * lerp(0.85, 1.15, rnd[4 + (i % 8)]), dist(a.p, b.p) * 0.45);
    const pts = strand(a.p, a.t, b.p, b.t, L);
    const st = a.style;
    s.addPath(pts, {
      role: st.role,
      strokeWidthOverride: st.strokeWidthOverride ? st.strokeWidthOverride * 0.8 : null,
      dotted: st.dotted,
      dotSpacing: st.dotSpacing,
      zPriority: 4,
      opacity: opacityOf(g)
    });
  });

  // Closed outlines are also wrapped together by belt lines on the outside of the group
  if (infoA.closed && infoB.closed) {
    for (const side of ctx.beltSides) {
      const [pA, pB] = beltLine(infoA, infoB, nrm, side);
      s.addPath([pA, pB], { ...infoA.style, isPolygonal: true, zPriority: 6, allowOvershoot: true });
    }
  }
}

const OWN_CONNECTORS = {
  // Confocal ellipses: both figures sit on the foci of one orbit family (Keplerian 2)
  'orbit_systems/keplerian': (s, ctx) => {
    const kF = (2 + ctx.c * 3) * ctx.load;
    const au = Math.atan2(ctx.u.y, ctx.u.x);
    const half = ctx.d / 2;
    const rMax = Math.max(ctx.rA, ctx.rB);
    for (let i = 0; i < Math.ceil(kF); i++) {
      const g = growthOf(i, kF);
      if (g <= 0.02) continue;
      const step = lerp(0.1 + ctx.rnd[i] * 0.22, 0.16, ctx.even);
      const a = half + rMax * (1.04 + step * i);
      const b = Math.sqrt(a * a - half * half);
      s.addEllipse(ctx.M.x, ctx.M.y, a, b, au, { role: 'primary', strokeWidthOverride: 0.7, zPriority: 5, opacity: opacityOf(g) });
    }
    s.addDot(ctx.A.x, ctx.A.y, 3.4, { filled: true, role: 'node', isGlow: true });
    s.addDot(ctx.B.x, ctx.B.y, 3.4, { filled: true, role: 'node', isGlow: true });
  },

  // Double spiral: an arm winds out of each figure and they meet in the middle
  spirals: (s, ctx) => {
    const au = Math.atan2(ctx.u.y, ctx.u.x);
    const kF = (1 + ctx.c * 2.5) * ctx.load;
    const arm = (C, r0, base, turn) => {
      const pts = [];
      const r1 = ctx.d / 2;
      for (let k = 0; k <= 60; k++) {
        const t = k / 60;
        pts.push(add(C, mul(dir(base - turn * (1 - t)), r0 * Math.pow(r1 / r0, t))));
      }
      return pts;
    };
    for (let i = 0; i < Math.ceil(kF); i++) {
      const g = growthOf(i, kF);
      if (g <= 0.02) continue;
      const turn = Math.PI * lerp(0.7 + ctx.rnd[i] * 0.9, 1.1 + 0.3 * i, ctx.even);
      const a = arm(ctx.A, ctx.rA * 1.04, au, turn);
      const b = arm(ctx.B, ctx.rB * 1.04, au + Math.PI, turn);
      s.addPath([...a, ...b.reverse().slice(1)], { role: i === 0 ? 'accent' : 'primary', zPriority: i === 0 ? 8 : 5, opacity: opacityOf(g) });
    }
  }
};

function connectorFor(familyId, subMode) {
  return OWN_CONNECTORS[subMode ? `${familyId}/${subMode}` : familyId] || OWN_CONNECTORS[familyId] || outerGeometryConnector;
}

// ---------- placement ----------

const EDGES = { 2: [[0, 1]], 3: [[0, 1], [0, 2], [1, 2]], 4: [[0, 1], [0, 2], [1, 3], [2, 3]] };

const unionBox = (a, b) => ({
  minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
  maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY)
});

/**
 * Adds focal points 2..count to `scene` (in place, before framing).
 * @param makeFigure (prng) => Scene, a figure of the same family/sub-style
 */
export function applyFoci(scene, count, prng, makeFigure, familyId, subMode, controls = {}) {
  const n = normalizeFoci(count);
  if (n < 2) return scene;
  const { complexity = 0.5, symmetry = 0.5 } = controls;

  // Everything random is drawn up front, for the largest count
  const rawAxis = prng.range(0, Math.PI * 2);
  const satScale = prng.range(0.55, 0.8);
  const gapK = prng.range(0.22, 0.45);
  const satSeeds = predraw(prng, MAX_FOCI - 1, (p) => p.rangeInt(1, 2147483646));
  const edgeRnd = predraw(prng, 4, (p) => predraw(p, 16, (q) => q.next()));

  // High symmetry squares the axis up to the nearest 45°
  const snap = Math.round(rawAxis / (Math.PI / 4)) * (Math.PI / 4);
  const axis = rawAxis + (snap - rawAxis) * smoothstep(0.4, 0.9, symmetry);

  const main = describeFigure(scene);
  const b = scene.coreBounds || scene.computeFallbackBounds();
  const r0 = main.radius;
  const r = r0 * satScale;

  // Satellites first (their size sets the spacing), placed once the centres are known
  const sats = [];
  for (let i = 1; i < n; i++) {
    const fig = makeFigure(createPRNG(satSeeds[i - 1]));
    const info = describeFigure(fig);
    sats.push({ fig, info, k: r / info.radius });
  }

  const gap = ((r0 + r) / 2) * gapK;
  const D = r0 + r + gap;
  const c0 = main.c;
  const centers = [c0];
  if (n === 2) centers.push(add(c0, mul(dir(axis), D)));
  if (n === 3) centers.push(add(c0, mul(dir(axis - Math.PI / 6), D)), add(c0, mul(dir(axis + Math.PI / 6), D)));
  if (n === 4) {
    centers.push(add(c0, mul(dir(axis - Math.PI / 4), D)), add(c0, mul(dir(axis + Math.PI / 4), D)));
    centers.push(add(c0, mul(dir(axis), D * Math.SQRT2)));
  }

  let core = { ...b };
  let bleedBox = { ...(scene.bleedBounds || b) };
  const infos = [main];

  sats.forEach(({ fig, info, k }, idx) => {
    const target = centers[idx + 1];
    const map = (p) => add(mul(sub(p, info.c), k), target);
    const before = scene.paths.length;
    mergeInto(scene, fig, map, k, false);
    // Only the first figure's outer shape grows past the canvas with Reach
    for (let j = before; j < scene.paths.length; j++) scene.paths[j].outer = false;
    const mapBox = (bx) => {
      const p0 = map(P(bx.minX, bx.minY)), p1 = map(P(bx.maxX, bx.maxY));
      return { minX: p0.x, minY: p0.y, maxX: p1.x, maxY: p1.y };
    };
    const fb = fig.coreBounds || fig.computeFallbackBounds();
    core = unionBox(core, mapBox(fb));
    bleedBox = unionBox(bleedBox, mapBox(fig.bleedBounds || fb));
    infos.push(mapDescription(info, map, k));
  });

  // Connectors between neighbouring figures
  const conn = new Scene(scene.width, scene.height);
  const connect = connectorFor(familyId, subMode);
  const load = n === 2 ? 1 : 0.65;
  const centroid = mul(centers.reduce((s, q) => add(s, q), P(0, 0)), 1 / n);
  EDGES[n].forEach(([i, j], e) => {
    const A = centers[i], B = centers[j];
    const d = dist(A, B);
    const u = mul(sub(B, A), 1 / d);
    const nrm = P(-u.y, u.x);
    const M = mul(add(A, B), 0.5);
    // A pair is wrapped on both sides; in a triangle or diamond only on the outside of the group
    const outside = dot(sub(M, centroid), nrm) >= 0 ? 1 : -1;
    connect(conn, {
      A, B, d, u, nrm, M,
      rA: infos[i].radius, rB: infos[j].radius,
      infoA: infos[i], infoB: infos[j],
      beltSides: n === 2 ? [1, -1] : [outside],
      c: complexity,
      even: smoothstep(0.3, 0.9, symmetry),
      load,
      rnd: edgeRnd[e]
    });
  });
  if (conn.paths.length || conn.dots.length) {
    const cb = conn.computeFallbackBounds();
    core = unionBox(core, cb);
    bleedBox = unionBox(bleedBox, cb);
    mergeInto(scene, conn, (p) => p, 1, false);
  }

  scene.setBounds(core, bleedBox);
  return scene;
}
