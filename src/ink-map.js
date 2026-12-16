/**
 * Coarse picture of where a pattern's ink falls, used to judge and compare patterns without
 * rendering them (Next's quality check and the tests).
 */

import { flattenBezierSegments, sampleEllipse } from './math.js';
import { runStylePass } from './finish-pipeline.js';

const CELLS = 25;

function flatten(p) {
  const full = Math.PI * 2;
  switch (p.kind) {
    case 'circle': return sampleEllipse(p.cx, p.cy, p.r, p.r, 0, 0, full, 48);
    case 'ellipse': return sampleEllipse(p.cx, p.cy, p.rx, p.ry, p.rotation || 0, 0, full, 48);
    case 'arc': return sampleEllipse(p.cx, p.cy, p.rx, p.ry, p.rotation || 0, p.startAngle, p.endAngle, 36);
    case 'beziers': return flattenBezierSegments(p.segments, 8);
    default: return p.points || [];
  }
}

/**
 * @returns {{ cells: Float64Array, coverage: number, clogged: number }}
 *   coverage: share of the canvas inked. clogged: share of the inked cells that are over 60% ink.
 */
export function inkMap(scene, controls = {}) {
  // Texture only nudges lines about; judging the clean strokes is enough
  const { paths } = runStylePass(scene, { strokeWeight: controls.strokeWeight, overshoot: 0 });
  const size = scene.width / CELLS;
  const cells = new Float64Array(CELLS * CELLS);
  for (const p of paths) {
    const pts = flatten(p);
    const w = (p.strokeWidth || 1) * (p.opacity ?? 1);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(len / (size / 3)));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const cx = Math.floor((a.x + (b.x - a.x) * t) / size);
        const cy = Math.floor((a.y + (b.y - a.y) * t) / size);
        if (cx >= 0 && cy >= 0 && cx < CELLS && cy < CELLS) cells[cy * CELLS + cx] += (len / n) * w;
      }
    }
  }
  const area = size * size;
  let ink = 0, used = 0, full = 0;
  for (const v of cells) {
    const share = Math.min(1, v / area);
    ink += share;
    if (share > 0.005) used++;
    if (share > 0.6) full++;
  }
  return { cells, coverage: ink / cells.length, clogged: used ? full / used : 0 };
}

/** 0 (nothing in common) to 1 (same ink in the same places). */
export function inkSimilarity(a, b) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
