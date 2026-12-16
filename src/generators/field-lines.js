/**
 * Generator 4: Field Lines (Phase 1 Analytic)
 * Sub-modes:
 * - parallel_ribbon: 3D-projected ribbon streamlines with sin^2 caustic density that always
 *   converge to ONE point: the bundle pinches at one end (fan) or at a waist in the middle.
 *   Focus sets how tight the pinch is.
 * - multipole_rk4: streamlines via RK4 integration. One sink at the centre outweighs 2–3
 *   sources set around it, so every line converges on the one central focal point.
 *
 * Every output converges somewhere, like the reference plates.
 */

import { Scene } from '../scene.js';
import { Vec2 } from '../math.js';
import { smoothstep, clamp01, predraw } from './smooth.js';

export function normalizeFieldLinesSubMode(subMode) {
  if (subMode === 'parallel_ribbon') return 'parallel_ribbon';
  return 'multipole_rk4';
}

export function generateFieldLines(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.5,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeFieldLinesSubMode(subMode);

  if (mode === 'parallel_ribbon') {
    // Optical caustic density: N in [26, 42], u_i = sin^2((pi * i) / (2 * N))
    // No Tier 1 background grid, bounding box, or edge ticks!
    const N = Math.round(26 + complexity * 16);
    const waveFreq = prng.range(0.75, 1.05);
    const waveAmp = prng.range(48, 88);
    const rotAngle = prng.range(-0.35, 0.35);
    const cosR = Math.cos(rotAngle), sinR = Math.sin(rotAngle);
    const spanX = 240;
    const spanY = 340;
    // Where the bundle converges (by seed); Focus pinches it from loose to a single point
    // One pinch only (a 'spindle' pinching at both ends read as two focal points)
    const convergence = prng.choice(['fan', 'fan', 'waist', 'waist']);
    const flip = prng.boolean(0.5) ? 1 : -1;
    const pinch = 0.28 * (1 - focus);
    const envelope = (t) => {
      const tt = t * flip;
      const shape = convergence === 'fan'
        ? Math.pow((tt + 1) / 2, 0.85)
        : Math.pow(Math.hypot(tt, 0.05), 0.9); // rounded, so lines pass through the waist without a kink
      return pinch + (1 - pinch) * shape;
    };

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const trackBound = (pt) => {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    };

    for (let i = 0; i < N; i++) {
      const u = Math.pow(Math.sin((Math.PI * i) / (2 * Math.max(1, N - 1))), 2);
      const yBase = (u - 0.5) * spanY;
      const steps = 48;
      const isAccent = (i === Math.floor(N * 0.5));
      // Split at the horizon into front/back pieces; only the line's true ends may Reach
      const pieces = [];
      let cur = null;

      for (let st = 0; st <= steps; st++) {
        const t = (st / steps) * 2 - 1;
        const lx = t * spanX;
        const phase = t * Math.PI * waveFreq + (u - 0.5) * 1.4;
        // The whole cross-section scales down toward the convergence point
        const ly = envelope(t) * (yBase + Math.sin(phase) * waveAmp * 0.45);
        const lz = Math.cos(phase);

        const pt = { x: lx * cosR - ly * sinR, y: lx * sinR + ly * cosR };
        trackBound(pt);
        const front = lz >= -0.05;
        if (!cur || cur.front !== front) {
          cur = { front, pts: [], hasStart: st === 0 };
          pieces.push(cur);
        }
        cur.pts.push(pt);
      }
      if (cur) cur.hasEnd = true;

      for (const piece of pieces) {
        if (piece.pts.length < 2) continue;
        const reachEnds = piece.hasStart && piece.hasEnd ? 'both' : piece.hasStart ? 'start' : piece.hasEnd ? 'end' : 'none';
        if (piece.front) {
          scene.addPath(piece.pts, {
            role: isAccent ? 'accent' : 'primary',
            visibility: 'front',
            strokeWidthOverride: isAccent ? null : 0.72,
            allowKnockout: false,
            zPriority: isAccent ? 8 : 5,
            fitTolerance: 0.8,
            reachEnds
          });
        } else {
          scene.addPath(piece.pts, { role: 'primary', visibility: 'back', strokeWidthOverride: 0.65, zPriority: 1, fitTolerance: 0.8, reachEnds });
        }
      }
    }

    // A node where the lines meet
    const meet = (convergence === 'fan' ? -flip : 0) * spanX;
    scene.addDot(meet * cosR, meet * sinR, 3.2, { filled: true, role: 'node', isGlow: focus > 0.6 });

    scene.setBounds({ minX, minY, maxX, maxY });
  } else {
    // multipole_rk4
    // One focal point: a single sink at the centre that every line converges on, fed by
    // 2 or 3 sources set around it (the source count is a structural choice of the seed)
    const numSources = prng.boolean(0.6) ? 3 : 2;
    const axisAngle = prng.range(0, Math.PI);
    const poleDist = 110 * (0.65 + 0.45 * (1 - focus));
    const qRandom = prng.range(1.25, 1.8);
    const crossRandom = prng.range(0.00005, 0.00015);
    const skews = predraw(prng, 3, (p) => p.range(-1, 1));
    // Lower symmetry: unequal charges, skewed source angles and a cross field, all blended in
    const asym = 1 - smoothstep(0.55, 0.9, symmetry);

    // The sink always outweighs the sources together, so (almost) every line ends on it
    const poles = [];
    let sourceQ = 0;
    for (let p = 0; p < numSources; p++) {
      const ang = axisAngle + (p / numSources) * Math.PI * 2 + skews[p] * 0.35 * asym;
      const dist = poleDist * (1 + 0.18 * skews[p] * asym);
      const q = 1 + 0.3 * skews[p] * asym;
      sourceQ += q;
      poles.push({ x: dist * Math.cos(ang), y: dist * Math.sin(ang), q });
    }
    poles.push({ x: 0, y: 0, q: -sourceQ * (1.15 + (qRandom - 1) * 0.5 * asym) });

    const crossFieldMag = crossRandom * asym;
    const crossAng = axisAngle + Math.PI * 0.45;
    const crossX = crossFieldMag * Math.cos(crossAng);
    const crossY = crossFieldMag * Math.sin(crossAng);

    const fieldDir = (x, y) => {
      let fx = crossX, fy = crossY;
      for (const pole of poles) {
        const dx = x - pole.x, dy = y - pole.y;
        const r2 = dx * dx + dy * dy + 18;
        const r3 = r2 * Math.sqrt(r2);
        fx += (pole.q * dx) / r3;
        fy += (pole.q * dy) / r3;
      }
      const mag = Math.hypot(fx, fy);
      return mag < 1e-9 ? { x: 0, y: 0 } : { x: fx / mag, y: fy / mag };
    };

    const rk4Step = (pt, h) => {
      const k1 = fieldDir(pt.x, pt.y);
      const k2 = fieldDir(pt.x + 0.5 * h * k1.x, pt.y + 0.5 * h * k1.y);
      const k3 = fieldDir(pt.x + 0.5 * h * k2.x, pt.y + 0.5 * h * k2.y);
      const k4 = fieldDir(pt.x + h * k3.x, pt.y + h * k3.y);
      return {
        x: pt.x + (h / 6) * (k1.x + 2 * k2.x + 2 * k3.x + k4.x),
        y: pt.y + (h / 6) * (k1.y + 2 * k2.y + 2 * k3.y + k4.y)
      };
    };

    for (const pole of poles) {
      const tp = pole;
      scene.addExclusionHalo(tp.x, tp.y, 8);
    }

    // 14 to 30 rays per source (fewer each with 3 sources, to keep the line count in budget);
    // spacing follows the fractional count and the newest ray fades in
    const raysPerPole = (14 + complexity * 16) * (numSources === 3 ? 0.68 : 1);
    const stepSize = 6;
    const maxSteps = 220;
    const clipBound = 330;
    let accentAssigned = false;

    // Trace every line first; lines that never reach a sink are dropped so the figure converges
    const traced = [];
    for (const pole of poles) {
      if (pole.q < 0) continue;
      for (let rIdx = 0; rIdx < Math.ceil(raysPerPole); rIdx++) {
        const fade = clamp01(raysPerPole - rIdx);
        // Non-linear caustic density spacing around positive pole
        const u = Math.pow(Math.sin((Math.PI * rIdx) / (2 * raysPerPole)), 2);
        const startAng = axisAngle + u * Math.PI * 2;
        let cur = { x: pole.x + 10 * Math.cos(startAng), y: pole.y + 10 * Math.sin(startAng) };
        const pts = [cur];

        let converged = false;
        for (let s = 0; s < maxSteps; s++) {
          cur = rk4Step(cur, stepSize);
          pts.push(cur);
          if (Math.abs(cur.x) > clipBound || Math.abs(cur.y) > clipBound) break;
          const sink = poles.find(p => p.q < 0 && Vec2.dist(cur, p) < 9);
          if (sink) {
            converged = true;
            break;
          }
        }
        if (pts.length >= 4) traced.push({ pts, converged, rIdx, fade });
      }
    }

    const convergedCount = traced.filter(t => t.converged).length;
    // Keep a few stragglers only if too few lines converge to make a figure
    const kept = convergedCount >= 6 ? traced.filter(t => t.converged) : traced;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    {
      for (const { pts, rIdx, fade } of kept) {
        const transformed = pts;
        for (const tp of transformed) {
          minX = Math.min(minX, tp.x); minY = Math.min(minY, tp.y);
          maxX = Math.max(maxX, tp.x); maxY = Math.max(maxY, tp.y);
        }

        const isAccent = !accentAssigned && rIdx === Math.floor(raysPerPole * 0.25);
        if (isAccent) accentAssigned = true;

        scene.addPath(transformed, {
          role: isAccent ? 'accent' : 'primary',
          respectHalos: true,
          zPriority: isAccent ? 8 : 5,
          reachEnds: 'end',
          opacity: fade < 1 ? fade : null
        });

        if (annotations && rIdx % 5 === 0 && transformed.length >= 10) {
          const mid = Math.floor(transformed.length * 0.5);
          const pA = transformed[mid - 1], pB = transformed[mid + 1];
          scene.addArrow(transformed[mid].x, transformed[mid].y, Math.atan2(pB.y - pA.y, pB.x - pA.x), 6.5, {
            filled: false,
            role: 'node'
          });
        }
      }
    }

    for (const pole of poles) {
      const tp = pole;
      // The central sink is the focal point; the sources stay small and quiet
      scene.addDot(tp.x, tp.y, pole.q < 0 ? 3.8 : 2.6, {
        filled: pole.q < 0,
        role: 'node',
        isGlow: pole.q < 0
      });
    }

    scene.setBounds({ minX, minY, maxX, maxY });
  }

  return scene;
}
