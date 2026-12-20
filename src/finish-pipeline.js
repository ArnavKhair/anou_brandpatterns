/**
 * Analytic Finish Pipeline (Phase 1)
 *
 * Two-phase architecture:
 * 1. runStylePass(scene, controls): 60fps-safe style + eager Schneider cubic Bézier fitting (ε=0.15px)
 * 2. runKnockoutPass(scene, controls): 20x20 spatial-hash geometric bridge solver (±6px gaps)
 *    with local polyline flattening & t-parameter back-mapping, plus selective circle/ellipse->arc promotion.
 */

import {
  createPRNG,
  createNoise,
  Vec2,
  resamplePolyline,
  fitCubicBeziers,
  flattenBezierSegments,
  subSegmentCubic,
  sampleArc,
  sampleEllipse
} from './math.js';

const EPS = 1e-3;
const GRID_CELLS = 20;
const CELL_SIZE = 50; // 20 * 50 = 1000px viewport
const KNOCKOUT_GAP_HALF = 6; // ±6px arc-length gap at the default weight
/** Curve-fit tolerance: rough lines can stray a little further, which keeps their anchors few. */
const FIT_TOLERANCE = 0.15;
const ROUGH_FIT_TOLERANCE = 0.35;
/** Above this roughness lines also jitter. Every jitter becomes an anchor, so a pattern gets
 *  this many between all its lines: dense patterns space them further apart. */
const JITTER_FROM = 0.6;
const JITTER_BUDGET = 1100;
/** Weight variation: the shortest stretch of line worth its own width (px). */
const MIN_WIDTH_STRETCH = 24;

/** Widths written in the generators (strokeWidthOverride, dots, arrowheads) are sized for this weight. */
export const BASE_STROKE_WEIGHT = 1.4;

/** Dots, stars and arrowheads grow with the line weight, but more slowly than the lines. */
function markScale(strokeWeight) {
  return Math.max(0.75, Math.pow(strokeWeight / BASE_STROKE_WEIGHT, 0.6));
}

/** Half-width of a crossing gap: heavier lines need a wider gap to stay visibly open. */
function knockoutGapHalf(strokeWeight) {
  return Math.max(4.5, KNOCKOUT_GAP_HALF + (strokeWeight - BASE_STROKE_WEIGHT) * 1.1);
}

export function runFinishPipeline(scene, finishControls = {}, options = {}) {
  if (options.skipKnockout) {
    const styled = runStylePass(scene, finishControls);
    return { ...styled, paths: styled.paths.flatMap((p) => splitByWidth(p)) };
  }
  return runKnockoutPass(scene, finishControls);
}

export function runStylePass(scene, finishControls = {}) {
  const {
    roughness = 0,
    lineBreaks = 0,
    strokeWeight = 1.4,
    weightVariation = 0,
    overshoot = 0
  } = finishControls;

  const outputPaths = [];
  const outputDots = scene.dots.map(d => ({ ...d }));
  const outputArrows = scene.arrows.map(a => ({ ...a }));
  const outputStars = scene.stars.map(s => ({ ...s }));

  const guideWidth = Math.max(0.5, strokeWeight * 0.5);
  const outputTicks = (scene.ticks || []).map(t => ({
    ...t,
    strokeWidth: guideWidth,
    opacity: 0.45
  }));

  const isClean = roughness <= 0.01 && lineBreaks <= 0.01;
  const seenSignatures = new Set();
  const reach = overshoot;
  if (roughness > JITTER_FROM) {
    const samples = scene.paths.reduce((sum, p) => {
      const len = elementLength(p);
      return sum + len / sampleStep(len);
    }, 0);
    finishControls = { ...finishControls, jitterSpacing: Math.max(1, samples / JITTER_BUDGET) };
  }

  // Arrows anchored to a path end follow that end when Reach extends it
  const anchoredPaths = new Set(outputArrows.filter(a => a.anchor).map(a => a.anchor.path));
  const pathEnds = new Map();
  const recordEnds = (idx, pts) => {
    if (!anchoredPaths.has(idx) || !pts || pts.length < 2) return;
    const n = pts.length;
    pathEnds.set(idx, {
      start: { x: pts[0].x, y: pts[0].y, angle: Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x) },
      end: { x: pts[n - 1].x, y: pts[n - 1].y, angle: Math.atan2(pts[n - 1].y - pts[n - 2].y, pts[n - 1].x - pts[n - 2].x) }
    });
  };

  for (let idx = 0; idx < scene.paths.length; idx++) {
    let el = scene.paths[idx];
    if (reach > 0.01 && el.outer) {
      el = scaleAboutCenter(el, 1 + REACH_OUTER_GROWTH * reach, scene.width / 2, scene.height / 2);
    }
    const { tierWidth, tierOpacity, dashArray } = resolveTierStyle(el, strokeWeight);
    const wantsReach = reach > 0.01 && el.allowOvershoot && el.role !== 'annotation' && el.reachEnds !== 'none';

    // Reach on a closed shape: open it with crossing tangent tails (or extend every straight edge)
    if (wantsReach && el.isClosed) {
      const reachPrng = createPRNG(((el.seed || 12345) ^ 0x5eed) >>> 0);
      const pieces = openClosedForReach(el, reach, reachPrng);
      for (const piece of pieces) {
        processPolylineElement(piece, finishControls, tierWidth, tierOpacity, dashArray, outputPaths, outputDots);
      }
      continue;
    }

    // Analytic primitives (circle, ellipse, arc) stay exact when clean
    if (el.kind === 'circle' || el.kind === 'ellipse' || el.kind === 'arc') {
      if (el.kind === 'arc' && wantsReach) {
        el = extendArc(el, reach, createPRNG(((el.seed || 12345) ^ 0x5eed) >>> 0));
      }
      if (el.kind === 'arc') recordEnds(idx, sampleEllipse(el.cx, el.cy, el.rx, el.ry, el.rotation || 0, el.startAngle, el.endAngle, 48));

      if (isClean && weightVariation <= 0.05) {
        if (el.taper && el.kind === 'arc') {
          emitTaperedArc(el, tierWidth, tierOpacity, outputPaths, outputDots);
          continue;
        }
        outputPaths.push({
          ...el,
          strokeWidth: tierWidth,
          opacity: tierOpacity,
          dashArray
        });
        continue;
      }

      // If roughness/lineBreaks/weightVariation is active, sample to polyline. Finely: the curve
      // fit would otherwise follow the facets of a coarse polygon and spend anchors on them
      const pts = el.kind === 'circle'
        ? sampleArc(el.cx, el.cy, el.r, 0, Math.PI * 2, 240)
        : el.kind === 'ellipse'
          ? sampleEllipse(el.cx, el.cy, el.rx, el.ry, el.rotation || 0, 0, Math.PI * 2, 240)
          : sampleEllipse(el.cx, el.cy, el.rx, el.ry, el.rotation || 0, el.startAngle, el.endAngle, 160);

      processPolylineElement(
        { ...el, kind: 'polyline', points: pts, allowOvershoot: false },
        finishControls,
        tierWidth,
        tierOpacity,
        dashArray,
        outputPaths,
        outputDots
      );
      continue;
    }

    // Polyline / non-analytic curves
    const rawPts = cleanZeroLengthPoints(el.points);
    if (rawPts.length < 2) continue;

    const sig = buildPathSignature(rawPts);
    if (sig && seenSignatures.has(sig)) continue;
    if (sig) seenSignatures.add(sig);

    const finalPts = processPolylineElement(
      { ...el, points: rawPts },
      finishControls,
      tierWidth,
      tierOpacity,
      dashArray,
      outputPaths,
      outputDots
    );
    recordEnds(idx, finalPts);
  }

  for (const arrow of outputArrows) {
    if (!arrow.anchor) continue;
    const ends = pathEnds.get(arrow.anchor.path);
    const end = ends && ends[arrow.anchor.end === 'start' ? 'start' : 'end'];
    if (end) {
      arrow.x = end.x;
      arrow.y = end.y;
      arrow.angle = end.angle;
    }
  }

  // Marks follow the stroke weight, so they neither vanish under bold lines nor swamp hairlines
  const marks = markScale(strokeWeight);
  const lineScale = strokeWeight / BASE_STROKE_WEIGHT;
  for (const d of outputDots) {
    d.r *= marks;
    d.strokeWidth = (d.isGlow ? 0.8 : 1.2) * lineScale;
  }
  for (const st of outputStars) st.size *= marks;
  for (const a of outputArrows) {
    a.size *= marks;
    a.strokeWidth = BASE_STROKE_WEIGHT * lineScale;
  }

  return {
    paths: outputPaths,
    dots: outputDots,
    arrows: outputArrows,
    stars: outputStars,
    ticks: outputTicks
  };
}

/** Returns the element's points after Reach (before roughness), for anchored arrows. */
function processPolylineElement(el, finishControls, tierWidth, tierOpacity, dashArray, outputPaths, outputDots) {
  const {
    roughness = 0,
    lineBreaks = 0,
    weightVariation = 0,
    overshoot = 0,
    jitterSpacing = 1
  } = finishControls;

  const prng = createPRNG(el.seed || 12345);
  const noise = createNoise((el.seed || 12345) ^ 0xabcdef);

  let pts = el.points.slice();
  if (overshoot > 0.01 && el.allowOvershoot && el.role !== 'annotation' && !el.isClosed && el.reachEnds !== 'none') {
    pts = applyOvershoot(pts, overshoot, createPRNG(((el.seed || 12345) ^ 0x5eed) >>> 0), {
      straight: el.isPolygonal || el.tangentReach,
      ends: el.reachEnds || 'both',
      share: el.reachShare || REACH_MAX_SHARE
    });
  }
  const result = pts;

  // Exact polygonal/straight geometry when clean
  if (el.isPolygonal && roughness <= 0.01) {
    let subPolys = [pts];
    if (lineBreaks > 0.01 && el.allowBreak) {
      subPolys = subPolys.flatMap(sp => applyLineBreaks(sp, lineBreaks, prng));
    }
    for (const sp of subPolys) {
      const cleaned = cleanZeroLengthPoints(sp);
      if (cleaned.length < 2) continue;
      outputPaths.push({
        kind: 'polyline',
        points: cleaned,
        isClosed: el.isClosed && subPolys.length === 1,
        isPolygonal: true,
        role: el.role,
        visibility: el.visibility,
        zPriority: el.zPriority,
        allowKnockout: el.allowKnockout,
        respectHalos: el.respectHalos,
        strokeWidth: tierWidth,
        opacity: tierOpacity,
        dashArray
      });
    }
    return result;
  }

  // Clean curved path -> Eager Schneider cubic Bézier fitting (ε = 0.15px)
  if (roughness <= 0.01 && lineBreaks <= 0.01 && weightVariation <= 0.05) {
    const segments = fitCubicBeziers(pts, el.fitTolerance || FIT_TOLERANCE, el.isClosed);
    if (segments.length === 0) return result;

    if (el.taper) {
      emitTaperedBeziers(segments, el, tierWidth, tierOpacity, outputPaths, outputDots);
      return result;
    }

    outputPaths.push({
      kind: 'beziers',
      segments,
      isClosed: el.isClosed,
      role: el.role,
      visibility: el.visibility,
      zPriority: el.zPriority,
      allowKnockout: el.allowKnockout,
      respectHalos: el.respectHalos,
      strokeWidth: tierWidth,
      opacity: tierOpacity,
      dashArray
    });
    return result;
  }

  // Roughness / LineBreaks / WeightVariation path (user-adjusted only)
  const step = sampleStep(totalPolylineLength(pts));
  const isLoop = el.isClosed && pts.length > 2;
  if (isLoop && Vec2.dist(pts[0], pts[pts.length - 1]) > EPS) pts = pts.concat([pts[0]]);
  const resampled = cleanZeroLengthPoints(resamplePolyline(pts, step));
  if (resampled.length < 2) return result;
  if (isLoop) closeLoop(resampled, step);

  // Roughen the whole line before breaking it, so a loop still meets itself
  const line = applyRoughnessSinglePass(resampled, roughness, noise, prng, jitterSpacing, isLoop);
  let subPaths = [line];
  if (lineBreaks > 0.01 && el.allowBreak) {
    subPaths = subPaths.flatMap(sp => applyLineBreaks(sp, lineBreaks, prng));
  }

  for (const sub of subPaths) {
    const cleaned = cleanZeroLengthPoints(sub);
    if (cleaned.length < 2) continue;
    const isContinuousClosed = el.isClosed && subPaths.length === 1;
    const tolerance = roughness > 0.01 ? ROUGH_FIT_TOLERANCE : FIT_TOLERANCE;
    const segments = fitCubicBeziers(cleaned, tolerance, isContinuousClosed);
    if (segments.length === 0) continue;

    outputPaths.push({
      kind: 'beziers',
      segments,
      isClosed: isContinuousClosed,
      role: el.role,
      visibility: el.visibility,
      zPriority: el.zPriority,
      allowKnockout: el.allowKnockout,
      respectHalos: el.respectHalos,
      strokeWidth: tierWidth,
      opacity: tierOpacity,
      dashArray,
      widths: weightVariation > 0.05
        ? widthProfile(cleaned, tierWidth, weightVariation, el.isClosed, {
            from: line.indexOf(cleaned[0]) / (line.length - 1),
            to: line.lastIndexOf(cleaned[cleaned.length - 1]) / (line.length - 1)
          })
        : null
    });
  }
  return result;
}

function emitTaperedArc(el, tierWidth, tierOpacity, outputPaths, outputDots) {
  const { startSolidRatio = 0.65, endDotSpacing = 6, terminalNodeRadius = 4.5 } = el.taper;
  const totalDelta = el.endAngle - el.startAngle;
  const splitAngle = el.startAngle + totalDelta * startSolidRatio;

  // 1. Solid head
  outputPaths.push({
    ...el,
    kind: 'arc',
    endAngle: splitAngle,
    strokeWidth: tierWidth,
    opacity: tierOpacity,
    dashArray: null
  });

  // 2. Dotted tail offset by endDotSpacing (6px) past the split point
  const avgR = (el.rx + el.ry) * 0.5;
  const offsetAngle = (totalDelta >= 0 ? 1 : -1) * Math.min(Math.abs(totalDelta) * 0.15, endDotSpacing / Math.max(10, avgR));
  const tailStart = splitAngle + offsetAngle;
  if ((totalDelta >= 0 && tailStart < el.endAngle) || (totalDelta < 0 && tailStart > el.endAngle)) {
    outputPaths.push({
      ...el,
      kind: 'arc',
      startAngle: tailStart,
      strokeWidth: Math.max(0.8, tierWidth * 0.9),
      opacity: tierOpacity,
      dashArray: `0.1 ${dotGap(endDotSpacing, tierWidth)}`
    });
  }

  // 3. Bold terminal node at endAngle
  const cosR = Math.cos(el.rotation || 0);
  const sinR = Math.sin(el.rotation || 0);
  const ex = el.rx * Math.cos(el.endAngle);
  const ey = el.ry * Math.sin(el.endAngle);
  outputDots.push({
    x: el.cx + ex * cosR - ey * sinR,
    y: el.cy + ex * sinR + ey * cosR,
    r: terminalNodeRadius,
    filled: true,
    role: 'node',
    isGlow: false
  });
}

function emitTaperedBeziers(segments, el, tierWidth, tierOpacity, outputPaths, outputDots) {
  const { startSolidRatio = 0.65, endDotSpacing = 6, terminalNodeRadius = 4.5 } = el.taper;
  const flat = flattenBezierSegments(segments, 3.5);
  const cum = [0];
  for (let i = 1; i < flat.length; i++) {
    cum.push(cum[i - 1] + Vec2.dist(flat[i - 1], flat[i]));
  }
  const totalLen = cum[cum.length - 1];
  const splitLen = totalLen * startSolidRatio;
  const tailStartLen = Math.min(totalLen, splitLen + endDotSpacing);

  const headSegs = sliceBeziersByArcLength(segments, flat, cum, 0, splitLen);
  if (headSegs.length > 0) {
    outputPaths.push({
      kind: 'beziers',
      segments: headSegs,
      isClosed: false,
      role: el.role,
      visibility: el.visibility,
      zPriority: el.zPriority,
      allowKnockout: el.allowKnockout,
      strokeWidth: tierWidth,
      opacity: tierOpacity,
      dashArray: null
    });
  }

  const tailSegs = sliceBeziersByArcLength(segments, flat, cum, tailStartLen, totalLen);
  if (tailSegs.length > 0) {
    outputPaths.push({
      kind: 'beziers',
      segments: tailSegs,
      isClosed: false,
      role: el.role,
      visibility: el.visibility,
      zPriority: el.zPriority,
      allowKnockout: el.allowKnockout,
      strokeWidth: Math.max(0.8, tierWidth * 0.9),
      opacity: tierOpacity,
      dashArray: `0.1 ${dotGap(endDotSpacing, tierWidth)}`
    });
  }

  const lastPt = segments[segments.length - 1].p3;
  outputDots.push({
    x: lastPt.x,
    y: lastPt.y,
    r: terminalNodeRadius,
    filled: true,
    role: 'node',
    isGlow: false
  });
}

// ============================================================================
// Phase 2: 20x20 Spatial-Hash Geometric Bridge Solver
// ============================================================================

export function runKnockoutPass(baseScene, finishControls = {}) {
  const scene = baseScene.cloneForKnockout();
  const styled = runStylePass(scene, finishControls);

  const halos = (scene.exclusionHalos || []).slice();
  const gapHalf = knockoutGapHalf(finishControls.strokeWeight ?? BASE_STROKE_WEIGHT);

  // Separate foreground (zPriority >= 7) vs background (zPriority < 7)
  const fgElements = styled.paths.filter(p => (p.zPriority ?? 0) >= 7);
  if (fgElements.length === 0 && halos.length === 0) {
    return { ...styled, paths: styled.paths.flatMap((p) => splitByWidth(p)) };
  }

  // Build 20x20 spatial hash of foreground flattened segments
  const grid = new Map();
  const fgPolys = [];

  for (let fgIdx = 0; fgIdx < fgElements.length; fgIdx++) {
    const fg = fgElements[fgIdx];
    const pts = flattenStyledElement(fg, 3.5);
    if (pts.length < 2) continue;
    fgPolys.push(pts);

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const seg = { a, b, fgIdx };
      const minCx = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.min(a.x, b.x) / CELL_SIZE)));
      const maxCx = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.max(a.x, b.x) / CELL_SIZE)));
      const minCy = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.min(a.y, b.y) / CELL_SIZE)));
      const maxCy = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.max(a.y, b.y) / CELL_SIZE)));
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const key = cy * GRID_CELLS + cx;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(seg);
        }
      }
    }
  }

  const finalPaths = [];

  for (const el of styled.paths) {
    const isBg = (el.zPriority ?? 0) < 7 && el.allowKnockout !== false;
    const needsHalos = halos.length > 0 && el.respectHalos;

    if (!isBg && !needsHalos) {
      finalPaths.push(...splitByWidth(el));
      continue;
    }

    const flat = flattenStyledElement(el, 3.5);
    if (flat.length < 2) {
      finalPaths.push(...splitByWidth(el));
      continue;
    }

    const cum = [0];
    for (let i = 1; i < flat.length; i++) {
      cum.push(cum[i - 1] + Vec2.dist(flat[i - 1], flat[i]));
    }
    const totalLen = cum[cum.length - 1];
    if (totalLen < 2) {
      finalPaths.push(...splitByWidth(el));
      continue;
    }

    const gapIntervals = [];

    if (isBg && grid.size > 0) {
      for (let i = 0; i < flat.length - 1; i++) {
        const a = flat[i];
        const b = flat[i + 1];
        const minCx = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.min(a.x, b.x) / CELL_SIZE)));
        const maxCx = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.max(a.x, b.x) / CELL_SIZE)));
        const minCy = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.min(a.y, b.y) / CELL_SIZE)));
        const maxCy = Math.max(0, Math.min(GRID_CELLS - 1, Math.floor(Math.max(a.y, b.y) / CELL_SIZE)));

        const checked = new Set();
        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cy = minCy; cy <= maxCy; cy++) {
            const bucket = grid.get(cy * GRID_CELLS + cx);
            if (!bucket) continue;
            for (const fgSeg of bucket) {
              if (checked.has(fgSeg)) continue;
              checked.add(fgSeg);
              const hitT = segmentIntersectionT(a, b, fgSeg.a, fgSeg.b);
              if (hitT !== null) {
                const hitLen = cum[i] + hitT * (cum[i + 1] - cum[i]);
                gapIntervals.push({
                  start: hitLen - gapHalf,
                  end: hitLen + gapHalf
                });
              }
            }
          }
        }
      }
    }

    if (needsHalos) {
      for (const halo of halos) {
        for (let i = 0; i < flat.length - 1; i++) {
          const mid = Vec2.lerp(flat[i], flat[i + 1], 0.5);
          if (Vec2.dist(mid, halo) < halo.r) {
            gapIntervals.push({ start: cum[i], end: cum[i + 1] });
          }
        }
      }
    }

    if (gapIntervals.length === 0) {
      finalPaths.push(...splitByWidth(el));
      continue;
    }

    const keepIntervals = invertIntervals(gapIntervals, totalLen, el.isClosed);
    if (keepIntervals.length === 0) continue;

    // Selective promotion: intersected circle/ellipse -> elliptical arc <path> (A)
    if (el.kind === 'circle' || el.kind === 'ellipse' || el.kind === 'arc') {
      const rx = el.kind === 'circle' ? el.r : el.rx;
      const ry = el.kind === 'circle' ? el.r : el.ry;
      const startAng = el.kind === 'arc' ? el.startAngle : 0;
      const endAng = el.kind === 'arc' ? el.endAngle : Math.PI * 2;
      const span = endAng - startAng;

      for (const iv of keepIntervals) {
        const a0 = startAng + (iv.start / totalLen) * span;
        const a1 = startAng + (iv.end / totalLen) * span;
        if (Math.abs(a1 - a0) < 0.015) continue;
        finalPaths.push({
          ...el,
          kind: 'arc',
          cx: el.cx,
          cy: el.cy,
          rx,
          ry,
          rotation: el.rotation || 0,
          startAngle: a0,
          endAngle: a1,
          isClosed: false
        });
      }
    } else if (el.widths) {
      finalPaths.push(...splitByWidth(el, keepIntervals));
    } else if (el.kind === 'beziers') {
      for (const iv of keepIntervals) {
        const subSegs = sliceBeziersByArcLength(el.segments, flat, cum, iv.start, iv.end);
        if (subSegs.length === 0) continue;
        finalPaths.push({
          ...el,
          kind: 'beziers',
          segments: subSegs,
          isClosed: false
        });
      }
    } else if (el.kind === 'polyline') {
      for (const iv of keepIntervals) {
        const subPts = slicePolylineByArcLength(flat, cum, iv.start, iv.end);
        if (subPts.length < 2) continue;
        finalPaths.push({
          ...el,
          kind: 'polyline',
          points: subPts,
          isClosed: false
        });
      }
    }
  }

  return {
    ...styled,
    paths: finalPaths
  };
}

function flattenStyledElement(el, chordTol = 3.5) {
  if (el.kind === 'circle') {
    const steps = Math.max(32, Math.min(96, Math.ceil((2 * Math.PI * el.r) / chordTol)));
    return sampleArc(el.cx, el.cy, el.r, 0, Math.PI * 2, steps);
  }
  if (el.kind === 'ellipse') {
    const steps = Math.max(32, Math.min(96, Math.ceil((2 * Math.PI * Math.max(el.rx, el.ry)) / chordTol)));
    return sampleEllipse(el.cx, el.cy, el.rx, el.ry, el.rotation || 0, 0, Math.PI * 2, steps);
  }
  if (el.kind === 'arc') {
    const arcLen = Math.abs(el.endAngle - el.startAngle) * Math.max(el.rx, el.ry);
    const steps = Math.max(12, Math.min(96, Math.ceil(arcLen / chordTol)));
    return sampleEllipse(el.cx, el.cy, el.rx, el.ry, el.rotation || 0, el.startAngle, el.endAngle, steps);
  }
  if (el.kind === 'beziers') {
    return flattenBezierSegments(el.segments, chordTol);
  }
  if (el.kind === 'polyline') {
    const pts = el.points.slice();
    if (el.isClosed && pts.length > 1 && Vec2.dist(pts[0], pts[pts.length - 1]) > 1e-3) {
      pts.push({ x: pts[0].x, y: pts[0].y });
    }
    return pts;
  }
  return [];
}

function segmentIntersectionT(p1, p2, q1, q2) {
  const dx1 = p2.x - p1.x;
  const dy1 = p2.y - p1.y;
  const dx2 = q2.x - q1.x;
  const dy2 = q2.y - q1.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = q1.x - p1.x;
  const qpy = q1.y - p1.y;
  const t = (qpx * dy2 - qpy * dx2) / denom;
  const u = (qpx * dy1 - qpy * dx1) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}

function invertIntervals(gaps, totalLen, isClosed) {
  const clamped = [];
  for (const g of gaps) {
    if (isClosed) {
      if (g.start < 0) {
        clamped.push({ start: 0, end: Math.min(totalLen, g.end) });
        clamped.push({ start: Math.max(0, totalLen + g.start), end: totalLen });
      } else if (g.end > totalLen) {
        clamped.push({ start: Math.max(0, g.start), end: totalLen });
        clamped.push({ start: 0, end: Math.min(totalLen, g.end - totalLen) });
      } else {
        clamped.push({ start: g.start, end: g.end });
      }
    } else {
      const s = Math.max(0, g.start);
      const e = Math.min(totalLen, g.end);
      if (e > s) clamped.push({ start: s, end: e });
    }
  }

  if (clamped.length === 0) return [{ start: 0, end: totalLen }];
  clamped.sort((a, b) => a.start - b.start);

  const merged = [clamped[0]];
  for (let i = 1; i < clamped.length; i++) {
    const last = merged[merged.length - 1];
    if (clamped[i].start <= last.end + 0.5) {
      last.end = Math.max(last.end, clamped[i].end);
    } else {
      merged.push({ ...clamped[i] });
    }
  }

  const keeps = [];
  let cursor = 0;
  for (const g of merged) {
    if (g.start - cursor > 1.5) {
      keeps.push({ start: cursor, end: g.start });
    }
    cursor = Math.max(cursor, g.end);
  }
  if (totalLen - cursor > 1.5) {
    keeps.push({ start: cursor, end: totalLen });
  }
  return keeps;
}

function locateParamOnFlat(flat, cum, targetLen) {
  if (targetLen <= 0) return { segIdx: flat[0].segIdx ?? 0, t: flat[0].t ?? 0 };
  const lastIdx = flat.length - 1;
  if (targetLen >= cum[lastIdx]) {
    return { segIdx: flat[lastIdx].segIdx ?? 0, t: flat[lastIdx].t ?? 1 };
  }
  for (let i = 0; i < lastIdx; i++) {
    if (targetLen >= cum[i] && targetLen <= cum[i + 1]) {
      const span = cum[i + 1] - cum[i];
      const frac = span < 1e-9 ? 0 : (targetLen - cum[i]) / span;
      const sA = flat[i].segIdx ?? 0;
      const sB = flat[i + 1].segIdx ?? sA;
      const tA = flat[i].t ?? 0;
      const tB = flat[i + 1].t ?? 1;
      if (sA === sB) {
        return { segIdx: sA, t: tA + frac * (tB - tA) };
      }
      return { segIdx: sB, t: frac * tB };
    }
  }
  return { segIdx: 0, t: 0 };
}

function sliceBeziersByArcLength(segments, flat, cum, startLen, endLen) {
  if (endLen <= startLen + 0.5) return [];
  const pStart = locateParamOnFlat(flat, cum, startLen);
  const pEnd = locateParamOnFlat(flat, cum, endLen);
  const out = [];

  for (let s = pStart.segIdx; s <= pEnd.segIdx && s < segments.length; s++) {
    const t0 = s === pStart.segIdx ? pStart.t : 0;
    const t1 = s === pEnd.segIdx ? pEnd.t : 1;
    if (t1 - t0 > 1e-4) {
      out.push(subSegmentCubic(segments[s], t0, t1));
    }
  }
  return out;
}

function slicePolylineByArcLength(flat, cum, startLen, endLen) {
  const pts = [];
  for (let i = 0; i < flat.length - 1; i++) {
    const d0 = cum[i];
    const d1 = cum[i + 1];
    if (d1 < startLen || d0 > endLen) continue;
    const span = Math.max(1e-9, d1 - d0);
    if (d0 <= startLen && startLen <= d1) {
      pts.push(Vec2.lerp(flat[i], flat[i + 1], (startLen - d0) / span));
    } else if (d0 >= startLen && d0 <= endLen) {
      pts.push({ x: flat[i].x, y: flat[i].y });
    }
    if (d0 <= endLen && endLen <= d1) {
      pts.push(Vec2.lerp(flat[i], flat[i + 1], (endLen - d0) / span));
    }
  }
  return pts;
}

// ============================================================================
// Tier Styling & Auxiliary Helpers
// ============================================================================

/** Dot spacing that keeps round dots apart on heavy strokes. */
function dotGap(spacing, width) {
  return Math.max(spacing, Number((width * 2.2).toFixed(1)));
}

function resolveTierStyle(el, baseWeight) {
  const style = resolveTierStyleBase(el, baseWeight);
  if (el.dotted) {
    // Round caps turn near-zero dashes into dots
    style.tierWidth = Math.max(style.tierWidth, 1.6 * (baseWeight / BASE_STROKE_WEIGHT));
    style.dashArray = `0.1 ${dotGap(el.dotSpacing || 6, style.tierWidth).toFixed(1)}`;
  }
  return style;
}

function resolveTierStyleBase(el, baseWeight) {
  const role = el.role || 'primary';
  const isBack = el.visibility === 'back';
  // A generator's own width is meant for the default weight and scales with the slider
  const fixed = el.strokeWidthOverride == null
    ? null
    : Math.max(0.3, el.strokeWidthOverride * (baseWeight / BASE_STROKE_WEIGHT));

  if (isBack) {
    const tierWidth = fixed ?? Math.max(0.6, baseWeight * 0.6);
    return {
      tierWidth,
      tierOpacity: el.opacity ?? 0.55,
      dashArray: `2 ${Math.max(5, Number((tierWidth * 3).toFixed(1)))}`
    };
  }
  if (role === 'guide' || role === 'annotation') {
    return {
      tierWidth: fixed ?? Math.max(0.5, baseWeight * 0.5),
      tierOpacity: el.opacity ?? 0.42,
      dashArray: null
    };
  }
  if (role === 'secondary') {
    return {
      tierWidth: fixed ?? Math.max(0.55, baseWeight * 0.65),
      tierOpacity: el.opacity ?? 0.85,
      dashArray: null
    };
  }
  if (role === 'accent' || el.isAccent) {
    return {
      tierWidth: fixed ?? Math.max(Math.min(4.5, baseWeight * 1.85), baseWeight * 1.3),
      tierOpacity: el.opacity ?? 1.0,
      dashArray: null
    };
  }
  return {
    tierWidth: fixed ?? baseWeight,
    tierOpacity: el.opacity ?? 1.0,
    dashArray: null
  };
}

function cleanZeroLengthPoints(points) {
  if (!points || points.length === 0) return [];
  const res = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (Vec2.dist(res[res.length - 1], points[i]) > EPS) {
      res.push(points[i]);
    }
  }
  return res;
}

/** Spacing of the samples a textured line is drawn through. */
function sampleStep(length) {
  return Math.max(6, Math.min(18, length / 120));
}

function elementLength(el) {
  if (el.kind === 'circle') return 2 * Math.PI * el.r;
  if (el.kind === 'ellipse') return Math.PI * (el.rx + el.ry);
  if (el.kind === 'arc') return Math.abs(el.endAngle - el.startAngle) * (el.rx + el.ry) / 2;
  return el.points ? totalPolylineLength(el.points) : 0;
}

function totalPolylineLength(points) {
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) len += Vec2.dist(points[i], points[i + 1]);
  return len;
}

function buildPathSignature(points) {
  if (points.length < 2) return '';
  const p0 = points[0];
  const pm = points[Math.floor(points.length / 2)];
  const p1 = points[points.length - 1];
  const r = (n) => Math.round(n * 1000);
  const fwd = `${r(p0.x)},${r(p0.y)}|${r(pm.x)},${r(pm.y)}|${r(p1.x)},${r(p1.y)}|${points.length}`;
  const rev = `${r(p1.x)},${r(p1.y)}|${r(pm.x)},${r(pm.y)}|${r(p0.x)},${r(p0.y)}|${points.length}`;
  return fwd < rev ? fwd : rev;
}

// ============================================================================
// Reach (overshoot): strokes run past their ends
// ============================================================================

const REACH_MAX_SHARE = 0.4;   // up to 40% of the stroke's length per end
const REACH_MAX_LEN = 320;     // px on the 1000px canvas
const REACH_MAX_TURN = Math.PI / 3; // curved ends keep bending, up to 60°
const REACH_OUTER_GROWTH = 0.5;     // outer shapes grow up to 1.5x, past the canvas edge

/** The figure's outer shape grows about the canvas centre so it breaks the frame. */
function scaleAboutCenter(el, k, cx, cy) {
  const map = (p) => ({ x: cx + (p.x - cx) * k, y: cy + (p.y - cy) * k });
  if (el.kind === 'circle') {
    const c = map({ x: el.cx, y: el.cy });
    return { ...el, cx: c.x, cy: c.y, r: el.r * k };
  }
  if (el.kind === 'ellipse' || el.kind === 'arc') {
    const c = map({ x: el.cx, y: el.cy });
    return { ...el, cx: c.x, cy: c.y, rx: el.rx * k, ry: el.ry * k };
  }
  if (el.points) return { ...el, points: el.points.map(map) };
  return el;
}

const REACH_EDGE_SHARE = 0.16;  // straight edges of closed shapes: drafting-style corner overshoot

function reachLength(totalLen, amount, prng, share = REACH_MAX_SHARE) {
  return Math.min(totalLen * share, REACH_MAX_LEN) * amount * prng.range(0.6, 1.1);
}

/**
 * Extends an open polyline at its ends. Straight lines continue straight; curves keep
 * their end curvature (capped at 60° of extra turn) so spirals and field lines sweep on.
 */
function applyOvershoot(points, amount, prng, { straight = false, ends = 'both', share = REACH_MAX_SHARE } = {}) {
  const n = points.length;
  if (n < 2) return points;
  const totalLen = totalPolylineLength(points);
  // Always draw both lengths so each end is stable whichever ends are allowed
  const lenStart = reachLength(totalLen, amount, prng, share);
  const lenEnd = reachLength(totalLen, amount, prng, share);

  let res = points.slice();
  if ((ends === 'both' || ends === 'end') && lenEnd >= 1) {
    res = res.concat(extendEnd(res, lenEnd, straight, totalLen));
  }
  if ((ends === 'both' || ends === 'start') && lenStart >= 1) {
    const rev = res.slice().reverse();
    res = extendEnd(rev, lenStart, straight, totalLen).reverse().concat(res);
  }
  return res;
}

/** Points continuing past the last point of `pts` for `len` px. */
function extendEnd(pts, len, straight, totalLen) {
  const n = pts.length;
  const last = pts[n - 1];
  const prev = pts[n - 2];
  let heading = Math.atan2(last.y - prev.y, last.x - prev.x);

  let kappa = 0;
  if (!straight && n >= 3) {
    // Heading change over a short window behind the end gives the end curvature
    const window = Math.min(40, totalLen * 0.25);
    let acc = 0;
    let j = n - 2;
    while (j > 0 && acc < window) {
      acc += Vec2.dist(pts[j], pts[j - 1]);
      j--;
    }
    if (acc > 1e-3) {
      const h0 = Math.atan2(pts[j + 1].y - pts[j].y, pts[j + 1].x - pts[j].x);
      let dh = heading - h0;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      kappa = dh / acc;
      const maxK = REACH_MAX_TURN / len;
      kappa = Math.max(-maxK, Math.min(maxK, kappa));
    }
  }

  if (Math.abs(kappa) < 1e-5) {
    return [{ x: last.x + Math.cos(heading) * len, y: last.y + Math.sin(heading) * len }];
  }
  const out = [];
  const steps = Math.max(2, Math.ceil(len / 4));
  const ds = len / steps;
  let x = last.x, y = last.y;
  for (let i = 0; i < steps; i++) {
    heading += kappa * ds;
    x += Math.cos(heading) * ds;
    y += Math.sin(heading) * ds;
    out.push({ x, y });
  }
  return out;
}

/** Arcs keep their exact analytic form: Reach adds sweep at either end (up to 60°). */
function extendArc(el, amount, prng) {
  const span = el.endAngle - el.startAngle;
  const dir = span >= 0 ? 1 : -1;
  const maxExt = Math.min(REACH_MAX_TURN, Math.abs(span) * 0.45);
  let extStart = amount * prng.range(0.6, 1.0) * maxExt;
  let extEnd = amount * prng.range(0.6, 1.0) * maxExt;
  const ends = el.reachEnds || 'both';
  if (ends === 'end' || ends === 'none') extStart = 0;
  if (ends === 'start' || ends === 'none') extEnd = 0;
  const room = Math.PI * 2 - 0.08 - Math.abs(span);
  if (extStart + extEnd > room) {
    const k = Math.max(0, room) / (extStart + extEnd);
    extStart *= k;
    extEnd *= k;
  }
  return { ...el, startAngle: el.startAngle - dir * extStart, endAngle: el.endAngle + dir * extEnd };
}

/**
 * Opens a closed shape for Reach. Straight-edged shapes extend every edge past its corners
 * (drafting style). Curved shapes open at a seeded point with a small gap, and both ends
 * run off along their tangents so the tails cross.
 */
function openClosedForReach(el, amount, prng) {
  const base = { ...el, isClosed: false, allowOvershoot: true, reachEnds: 'both', tangentReach: true };

  if (el.kind === 'polyline' && el.isPolygonal) {
    const pts = cleanZeroLengthPoints(el.points);
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (Vec2.dist(a, b) < 1) continue;
      out.push({ ...base, kind: 'polyline', points: [a, b], isPolygonal: true, reachShare: REACH_EDGE_SHARE, seed: ((el.seed || 1) + (i + 1) * 7919) >>> 0 });
    }
    return out;
  }

  let loop;
  if (el.kind === 'circle' || el.kind === 'ellipse') {
    const rx = el.kind === 'circle' ? el.r : el.rx;
    const ry = el.kind === 'circle' ? el.r : el.ry;
    const theta0 = prng.range(0, Math.PI * 2);
    loop = sampleEllipse(el.cx, el.cy, rx, ry, el.rotation || 0, theta0, theta0 + Math.PI * 2, 96);
    loop.pop(); // last point repeats the first
  } else {
    loop = cleanZeroLengthPoints(el.points);
    if (loop.length > 2 && Vec2.dist(loop[0], loop[loop.length - 1]) < 1e-3) loop.pop();
    const k = Math.floor(prng.range(0, loop.length));
    loop = loop.slice(k).concat(loop.slice(0, k));
  }
  if (loop.length < 3) return [{ ...el }];

  // Walk once around, then drop a short gap at the start so the ends can cross
  const closedLoop = loop.concat([loop[0]]);
  const totalLen = totalPolylineLength(closedLoop);
  const gap = totalLen * (0.015 + 0.03 * amount);
  let acc = 0;
  let startIdx = 0;
  while (startIdx < closedLoop.length - 2 && acc + Vec2.dist(closedLoop[startIdx], closedLoop[startIdx + 1]) < gap) {
    acc += Vec2.dist(closedLoop[startIdx], closedLoop[startIdx + 1]);
    startIdx++;
  }
  const open = closedLoop.slice(startIdx + 1);
  return [{ ...base, kind: 'polyline', points: open, isPolygonal: false }];
}

function applyLineBreaks(points, breakAmount, prng) {
  const n = points.length;
  if (n < 6) return [points];
  const cumLen = [0];
  for (let i = 0; i < n - 1; i++) cumLen.push(cumLen[i] + Vec2.dist(points[i], points[i + 1]));
  const totalLen = cumLen[n - 1];
  if (totalLen < 60) return [points];

  const maxGaps = Math.max(1, Math.round((totalLen / 1000) * 6 * breakAmount));
  const numGaps = prng.rangeInt(1, maxGaps);
  const intervals = [];
  for (let g = 0; g < numGaps; g++) {
    const center = prng.range(totalLen * 0.12, totalLen * 0.88);
    const gapLen = prng.range(6, 40) * breakAmount;
    intervals.push({ start: center - gapLen / 2, end: center + gapLen / 2 });
  }
  intervals.sort((a, b) => a.start - b.start);

  const subPaths = [];
  let currentSub = [];
  let ivIdx = 0;
  for (let i = 0; i < points.length; i++) {
    const d = cumLen[i];
    const inGap = (ivIdx < intervals.length && d >= intervals[ivIdx].start && d <= intervals[ivIdx].end);
    if (inGap) {
      if (currentSub.length >= 2) subPaths.push(currentSub);
      currentSub = [];
    } else {
      currentSub.push(points[i]);
      if (ivIdx < intervals.length && d > intervals[ivIdx].end) ivIdx++;
    }
  }
  if (currentSub.length >= 2) subPaths.push(currentSub);
  return subPaths.length > 0 ? subPaths : [points];
}

/** Makes the last sample of a closed line land exactly on its first. */
function closeLoop(samples, step) {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (samples.length > 3 && Vec2.dist(first, last) < step * 0.5) samples.pop();
  samples.push({ x: first.x, y: first.y });
}

/** Share of a closed line over which its wobble eases back to where it started. */
const LOOP_BLEND = 0.15;

/** @param {number} jitterSpacing samples between two jitters (the line eases from one to the next) */
function applyRoughnessSinglePass(points, roughness, noise, prng, jitterSpacing = 1, isLoop = false) {
  if (roughness <= 0.01) return points;
  const n = points.length;
  // Jitters set further apart are larger, so dense patterns still look as rough
  const jitterAmount = roughness > JITTER_FROM
    ? ((roughness - JITTER_FROM) / (1 - JITTER_FROM)) * Math.min(2.5, Math.sqrt(jitterSpacing))
    : 0;
  const jitters = [];
  const jitterAt = (i) => {
    if (!jitterAmount) return 0;
    const at = i / jitterSpacing;
    const k = Math.floor(at);
    while (jitters.length < k + 2) jitters.push(prng.range(-1.2, 1.2));
    const t = at - k;
    return (jitters[k] + (jitters[k + 1] - jitters[k]) * t * t * (3 - 2 * t)) * jitterAmount;
  };
  const wobble = (i) => noise.noise1D(i * 0.08) * 3.5 * roughness + jitterAt(i);
  const start = wobble(0);
  const blendFrom = (n - 1) * (1 - LOOP_BLEND);

  return points.map((p, i) => {
    // On a loop the first and last sample are the same point, with the same neighbours
    const before = points[i > 0 ? i - 1 : isLoop ? n - 2 : 0];
    const after = points[i < n - 1 ? i + 1 : isLoop ? 1 : n - 1];
    const tx = after.x - before.x;
    const ty = after.y - before.y;
    const len = Math.hypot(tx, ty) || 1;
    let disp = wobble(i);
    if (isLoop && i > blendFrom) {
      const t = (i - blendFrom) / (n - 1 - blendFrom);
      disp += (start - disp) * t * t * (3 - 2 * t);
    }
    return { x: p.x - (ty / len) * disp, y: p.y + (tx / len) * disp };
  });
}

/**
 * Stroke widths for Weight variation, one per equal stretch of `points`. The swell runs along the
 * whole line: a piece left by line breaks (from–to, 0–1) takes its share of it.
 */
function widthProfile(points, baseWidth, weightVariation, isClosed, { from = 0, to = 1 } = {}) {
  const share = Math.max(0, to - from);
  const wanted = Math.ceil(Math.round(4 + weightVariation * 6) * share);
  const count = Math.max(1, Math.min(Math.floor(totalPolylineLength(points) / MIN_WIDTH_STRETCH), wanted));
  return Array.from({ length: count }, (_, c) => {
    const t = from + share * (c + 0.5) / count;
    const taper = isClosed ? Math.cos(t * Math.PI * 2) * 0.35 : Math.sin(t * Math.PI) * 0.55 - 0.15;
    return Math.max(0.45, baseWidth * (1 + taper * weightVariation));
  });
}

/**
 * Splits a line with a width profile into one path per width (a vector stroke has one weight).
 * Runs last and on the whole line, so a crossing gap near a join is cut from both sides of it.
 * @param {{start: number, end: number}[]|null} keep stretches left standing by crossing gaps
 */
function splitByWidth(el, keep = null) {
  if (!el.widths) return [el];
  const { widths, ...base } = el;
  const flat = flattenBezierSegments(el.segments, 3.5);
  const cum = [0];
  for (let i = 1; i < flat.length; i++) cum.push(cum[i - 1] + Vec2.dist(flat[i - 1], flat[i]));
  const total = cum[cum.length - 1];
  const step = total / widths.length;
  const out = [];
  widths.forEach((strokeWidth, i) => {
    for (const iv of keep || [{ start: 0, end: total }]) {
      const start = Math.max(iv.start, i * step);
      const end = Math.min(iv.end, i === widths.length - 1 ? total : (i + 1) * step);
      const segments = sliceBeziersByArcLength(el.segments, flat, cum, start, end);
      if (segments.length) out.push({ ...base, segments, isClosed: false, strokeWidth });
    }
  });
  return out;
}
