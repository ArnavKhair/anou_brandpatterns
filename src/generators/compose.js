/**
 * Layouts: arrangements applied to a finished figure before framing.
 * - single: the figure alone (default)
 * - rules: long construction rules running out past the figure
 * - stack: a smaller second figure of the same kind stacked below the first
 * - mirror: the figure and its mirror image side by side
 *
 * Layouts change the composition, not the family, so every family can appear in any layout.
 */

export const LAYOUTS = [
  { id: 'single', label: 'Single' },
  { id: 'rules', label: 'Ruled' },
  { id: 'stack', label: 'Stacked' },
  { id: 'mirror', label: 'Mirrored' }
];

export function normalizeLayout(layout) {
  return LAYOUTS.some(l => l.id === layout) ? layout : 'single';
}

/**
 * @param scene the generated figure (pre-framing)
 * @param layout layout id
 * @param prng PRNG for layout choices
 * @param makeSecond (prng) => Scene, builds a second figure for 'stack'
 */
export function applyLayout(scene, layout, prng, makeSecond) {
  const b = scene.coreBounds || scene.computeFallbackBounds();
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;

  if (layout === 'rules') {
    const count = prng.rangeInt(1, 3);
    const choices = [
      () => ({ y: cy, vertical: false }),
      () => ({ y: b.maxY + h * prng.range(0.04, 0.1), vertical: false }),
      () => ({ y: b.minY + h * prng.range(0.1, 0.3), vertical: false }),
      () => ({ x: cx + w * prng.range(-0.3, 0.3), vertical: true })
    ];
    const used = new Set();
    let lowestRule = b.maxY;
    for (let k = 0; k < count; k++) {
      let idx = prng.rangeInt(0, choices.length - 1);
      while (used.has(idx)) idx = (idx + 1) % choices.length;
      used.add(idx);
      const r = choices[idx]();
      const reach = prng.range(1.15, 1.32);
      const pts = r.vertical
        ? [{ x: r.x, y: cy - (h / 2) * reach }, { x: r.x, y: cy + (h / 2) * reach }]
        : [{ x: cx - (w / 2) * reach, y: r.y }, { x: cx + (w / 2) * reach, y: r.y }];
      scene.addPath(pts, { role: k === 0 ? 'primary' : 'guide', isPolygonal: true, zPriority: k === 0 ? 5 : 2 });
      if (!r.vertical) lowestRule = Math.max(lowestRule, r.y);
      if (k === 0) {
        scene.addDot(pts[0].x, pts[0].y, 2.4, { filled: true, role: 'node' });
        scene.addDot(pts[1].x, pts[1].y, 2.4, { filled: true, role: 'node' });
      }
    }
    // Rules run past the figure's sides; a baseline under the figure stays inside the frame
    scene.setBounds({ ...b, maxY: lowestRule }, scene.bleedBounds);
    return scene;
  }

  if (layout === 'stack') {
    const second = makeSecond(prng);
    const b2 = second.coreBounds || second.computeFallbackBounds();
    const w2 = b2.maxX - b2.minX;
    const h2 = b2.maxY - b2.minY;
    const s = (Math.max(w, h) * prng.range(0.38, 0.52)) / Math.max(w2, h2);
    const gap = h * prng.range(0.04, 0.12);
    const tx = cx + w * prng.range(-0.12, 0.12);
    const ty = b.maxY + gap + (h2 * s) / 2;
    const c2x = (b2.minX + b2.maxX) / 2;
    const c2y = (b2.minY + b2.maxY) / 2;
    const map = (p) => ({ x: (p.x - c2x) * s + tx, y: (p.y - c2y) * s + ty });
    mergeInto(scene, second, map, s, false);
    // A short tie between the two figures
    scene.addPath([{ x: tx, y: b.maxY - h * 0.02 }, { x: tx, y: ty - (h2 * s) / 2 }], { role: 'guide', isPolygonal: true, zPriority: 2 });
    scene.setBounds({
      minX: Math.min(b.minX, tx - (w2 * s) / 2),
      minY: b.minY,
      maxX: Math.max(b.maxX, tx + (w2 * s) / 2),
      maxY: ty + (h2 * s) / 2
    });
    return scene;
  }

  if (layout === 'mirror') {
    // Mirror across a vertical line near the right edge, so the two halves just overlap
    const axis = b.maxX - w * prng.range(0.0, 0.12);
    const map = (p) => ({ x: 2 * axis - p.x, y: p.y });
    mergeInto(scene, scene.cloneForKnockout(), map, 1, true);
    scene.setBounds({ minX: b.minX, minY: b.minY, maxX: 2 * axis - b.minX, maxY: b.maxY });
    return scene;
  }

  return scene;
}

/** Copies `src` into `dst` through point map `map` (uniform scale `s`, optional x-mirror). */
export function mergeInto(dst, src, map, s, mirrorX) {
  const offset = dst.paths.length;
  for (const p of src.paths.slice()) {
    const q = { ...p, seed: dst._nextSeed() };
    if (p.kind === 'circle') {
      const c = map({ x: p.cx, y: p.cy });
      Object.assign(q, { cx: c.x, cy: c.y, r: p.r * s });
    } else if (p.kind === 'ellipse' || p.kind === 'arc') {
      const c = map({ x: p.cx, y: p.cy });
      Object.assign(q, { cx: c.x, cy: c.y, rx: p.rx * s, ry: p.ry * s });
      if (mirrorX) {
        // Reflecting x: rotation r -> -r, parameter t -> pi - t (sweep direction flips)
        q.rotation = -(p.rotation || 0);
        if (p.kind === 'arc') {
          q.startAngle = Math.PI - p.startAngle;
          q.endAngle = Math.PI - p.endAngle;
        }
      }
    } else if (p.points) {
      q.points = p.points.map(map);
    }
    dst.paths.push(q);
  }
  for (const d of src.dots) {
    const m = map(d);
    dst.dots.push({ ...d, x: m.x, y: m.y, r: d.r * Math.max(0.6, s) });
  }
  for (const a of src.arrows) {
    const m = map(a);
    dst.arrows.push({
      ...a,
      x: m.x,
      y: m.y,
      angle: mirrorX ? Math.PI - a.angle : a.angle,
      anchor: a.anchor ? { ...a.anchor, path: a.anchor.path + offset } : null
    });
  }
  for (const st of src.stars) {
    const m = map(st);
    dst.stars.push({ ...st, x: m.x, y: m.y, size: st.size * Math.max(0.6, s) });
  }
  for (const t of src.ticks) {
    dst.ticks.push({ ...t, p1: map(t.p1), p2: map(t.p2) });
  }
  for (const halo of src.exclusionHalos) {
    const m = map(halo);
    dst.exclusionHalos.push({ x: m.x, y: m.y, r: halo.r * s });
  }
}
