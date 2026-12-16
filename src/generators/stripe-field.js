/**
 * Generator 11: Stripe Fields (frames, bands and hatching)
 * Sub-modes:
 * - wave_frame: a rectangular frame filled with parallel wavy stripes, optionally with a
 *   solid bar beneath it.
 * - wave_band: a wide horizontal band of stacked waves crossed by a short centre axis.
 * - hatch_disc: a circle filled with parallel chords; Focus cross-hatches it.
 *
 * Stripe counts are fractional: new stripes and chords emerge at an edge (a chord at the rim
 * has zero length), so density changes without popping. Stripes are open, so Reach runs them
 * out past their frame.
 */

import { Scene } from '../scene.js';
import { smoothstep, lerp, clamp01, predraw, partialPath } from './smooth.js';

export function normalizeStripeSubMode(subMode) {
  if (subMode === 'wave_band' || subMode === 'hatch_disc') return subMode;
  return 'wave_frame';
}

const MAX_STRIPES = 48;

/**
 * Evenly spaced stripes 0..1 for a fractional count, both edges always drawn.
 * The newest stripe emerges on top of the far edge and fades in as it moves away from it.
 */
function stripePositions(count) {
  const out = [];
  for (let i = 0; i < count - 1e-6 && i < MAX_STRIPES - 1; i++) {
    out.push({ i, at: i / count, fade: clamp01(count - i) });
  }
  out.push({ i: out.length, at: 1, fade: 1 });
  return out;
}

export function generateStripeField(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.7,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeStripeSubMode(subMode);
  const irregular = 1 - symmetry;
  const noise = predraw(prng, MAX_STRIPES, (p) => p.range(-1, 1));

  if (mode === 'wave_frame') {
    const H = 220;
    const W = H * prng.range(0.6, 1.5);
    const freq = prng.range(0.8, 2.2);
    const amp = prng.range(10, 26);
    const phaseStep = prng.range(-0.25, 0.25);
    const hasBar = prng.boolean(0.5);
    const inset = 12;

    // Frame: the figure's outer shape; Reach runs its edges past the corners
    const frame = [{ x: -W, y: -H }, { x: W, y: -H }, { x: W, y: H }, { x: -W, y: H }];
    scene.addPath(frame, { role: 'accent', isClosed: true, isPolygonal: true, zPriority: 8, allowOvershoot: true, outer: true });

    // 8 to 32 stripes; a new one emerges at the right edge
    const count = 8 + complexity * 24;
    const envWidth = lerp(1.6, 0.35, focus);
    for (const { i, at, fade } of stripePositions(count)) {
      const x0 = -W + inset + at * (2 * (W - inset));
      const env = Math.exp(-Math.pow((x0 / W) / envWidth, 2));
      const a = amp * env;
      const phase = i * phaseStep + noise[i] * irregular * 1.2;
      const pts = [];
      const steps = 40;
      for (let st = 0; st <= steps; st++) {
        const y = -H + inset + (st / steps) * (2 * (H - inset));
        const x = Math.max(-W + 2, Math.min(W - 2, x0 + a * Math.sin((y / H) * Math.PI * freq + phase)));
        pts.push({ x, y });
      }
      scene.addPath(pts, { role: 'primary', strokeWidthOverride: 0.75, zPriority: 5, opacity: fade < 1 ? fade : null });
    }

    let bottom = H;
    if (hasBar) {
      const y = H + 22;
      scene.addPath([{ x: -W, y }, { x: W, y }], { role: 'accent', isPolygonal: true, strokeWidthOverride: 4.2, zPriority: 9 });
      bottom = y + 3;
    }
    if (annotations) {
      for (let k = 0; k <= 8; k++) {
        const x = -W + (k / 8) * 2 * W;
        scene.addTick(x, -H - 6, x, -H - 14, { role: 'annotation' });
      }
    }
    scene.setBounds({ minX: -W, minY: -H, maxX: W, maxY: bottom });
  } else if (mode === 'wave_band') {
    const W = 280;
    const H = W * prng.range(0.22, 0.4);
    const k = prng.range(2, 4.2) * Math.PI;
    const amp = prng.range(0.3, 0.75) * H;
    const drift = prng.range(-0.35, 0.35);
    const axisX = prng.range(-0.25, 0.25) * W;

    // 6 to 22 wave lines stacked through the band; a new one emerges at the bottom
    const count = 6 + complexity * 16;
    // Focus narrows the wave envelope toward the axis
    const envWidth = lerp(1.4, 0.3, focus);
    for (const { i, at, fade } of stripePositions(count)) {
      const y0 = -H + at * 2 * H;
      const phase = i * drift + noise[i] * irregular * 0.9;
      const pts = [];
      const steps = 72;
      for (let st = 0; st <= steps; st++) {
        const x = -W + (st / steps) * 2 * W;
        const env = Math.exp(-Math.pow(((x - axisX) / W) / envWidth, 2));
        pts.push({ x, y: y0 + amp * env * Math.sin((x / W) * k + phase) * 0.5 });
      }
      const isAccent = i === Math.floor(count / 2);
      scene.addPath(pts, {
        role: isAccent ? 'accent' : 'primary',
        strokeWidthOverride: isAccent ? null : 0.75,
        zPriority: isAccent ? 8 : 5,
        opacity: fade < 1 ? fade : null
      });
    }

    // Centre axis crossing the band, with end ticks
    const axTop = -H - amp * 0.7 - 16, axBot = H + amp * 0.7 + 16;
    scene.addPath([{ x: axisX, y: axTop }, { x: axisX, y: axBot }], { role: 'primary', isPolygonal: true, zPriority: 6 });
    scene.addPath([{ x: axisX - 9, y: axTop }, { x: axisX + 9, y: axTop }], { role: 'primary', isPolygonal: true, zPriority: 6, allowOvershoot: false });
    scene.addPath([{ x: axisX - 9, y: axBot }, { x: axisX + 9, y: axBot }], { role: 'primary', isPolygonal: true, zPriority: 6, allowOvershoot: false });
    scene.addDot(-W, -H, 2.4, { filled: true, role: 'node' });
    scene.addDot(W, -H, 2.4, { filled: true, role: 'node' });

    if (annotations) {
      scene.addPath([{ x: -W * 1.08, y: axBot + 14 }, { x: W * 1.08, y: axBot + 14 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
      for (let t = 0; t <= 10; t++) {
        const x = -W + (t / 10) * 2 * W;
        scene.addTick(x, axBot + 9, x, axBot + 19, { role: 'annotation' });
      }
    }
    scene.setBounds({ minX: -W, minY: axTop, maxX: W, maxY: axBot });
  } else {
    // hatch_disc
    const R = 220;
    const alpha = prng.range(0, Math.PI);
    const beta = prng.range(Math.PI * 0.28, Math.PI * 0.5) * (prng.boolean(0.5) ? 1 : -1);
    const hasVoid = prng.boolean(0.55);
    const voidR = R * prng.range(0.16, 0.42);
    // The void can sit off centre, and the chords can crowd toward the middle or the rim
    const voidAng = prng.range(0, Math.PI * 2);
    const voidOff = prng.boolean(0.5) ? 0 : prng.range(0.2, 0.85) * (R * 0.92 - voidR);
    const V = { x: voidOff * Math.cos(voidAng), y: voidOff * Math.sin(voidAng) };
    // Split discs hatch each half in its own direction, or leave one half open
    const split = prng.choice(['none', 'none', 'two', 'two', 'half']);
    const splitAng = alpha + beta / 2;
    const sx = -Math.sin(splitAng), sy = Math.cos(splitAng);
    const crowd = prng.boolean(0.35) ? 1 : prng.range(0.68, 1.35);

    scene.addCircle(0, 0, R, { role: 'accent', zPriority: 8, allowOvershoot: true, outer: true });
    if (hasVoid) scene.addCircle(V.x, V.y, voidR, { role: 'primary', zPriority: 6 });

    // 8 to 36 chords; a new chord emerges at the rim with zero length
    const count = 8 + complexity * 28;
    const spacing = (2 * R) / count;
    // Focus cross-hatches: the second family draws itself in
    const cross = smoothstep(0.3, 0.85, focus);

    /** The part of a segment on one side of the dividing diameter (side 0 = all of it). */
    const clipSide = ([p, q], side) => {
      if (!side) return [p, q];
      const dp = (p.x * sx + p.y * sy) * side, dq = (q.x * sx + q.y * sy) * side;
      if (dp <= 0 && dq <= 0) return null;
      if (dp >= 0 && dq >= 0) return [p, q];
      const t = dp / (dp - dq);
      const m = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      const kept = dp > 0 ? [p, m] : [m, q];
      return Math.hypot(kept[1].x - kept[0].x, kept[1].y - kept[0].y) > 1 ? kept : null;
    };

    const family = (ang, growth, role, offsetNoise, side = 0) => {
      const ux = Math.cos(ang), uy = Math.sin(ang);
      const nx = -uy, ny = ux;
      for (let i = 1; i < MAX_STRIPES; i++) {
        let d = -R + i * spacing;
        if (d >= R) break;
        d = Math.sign(d) * R * Math.pow(Math.abs(d) / R, crowd);
        d += noise[(i + offsetNoise) % MAX_STRIPES] * irregular * spacing * 0.45;
        const half = Math.sqrt(Math.max(0, R * R - d * d));
        if (half < 2) continue;
        // The newest chord fades in as it grows from the rim
        const fade = clamp01(count - i);
        const chordOpts = { role, isPolygonal: true, strokeWidthOverride: 0.7, zPriority: 5, opacity: fade < 1 ? fade : null };
        const a = { x: nx * d - ux * half, y: ny * d - uy * half };
        const b = { x: nx * d + ux * half, y: ny * d + uy * half };
        // Chords stop at the void and resume past it
        const vd = d - (V.x * nx + V.y * ny);
        if (hasVoid && Math.abs(vd) < voidR) {
          const inner = Math.sqrt(voidR * voidR - vd * vd);
          const mid = V.x * ux + V.y * uy;
          const segs = [
            [a, { x: nx * d + ux * (mid - inner), y: ny * d + uy * (mid - inner) }],
            [{ x: nx * d + ux * (mid + inner), y: ny * d + uy * (mid + inner) }, b]
          ];
          for (const seg of segs) {
            const part = clipSide(seg, side);
            const sp = part ? partialPath(part, growth) : [];
            if (sp.length >= 2) scene.addPath(sp, chordOpts);
          }
          continue;
        }
        const whole = clipSide([a, b], side);
        const pts = whole ? partialPath(whole, growth) : [];
        if (pts.length >= 2) scene.addPath(pts, chordOpts);
      }
    };
    if (split === 'none') {
      family(alpha, 1, 'primary', 0);
      if (cross > 0.01) family(alpha + beta, cross, 'secondary', 17);
    } else {
      family(alpha, 1, 'primary', 0, 1);
      if (split === 'two') family(alpha + beta, 1, 'primary', 17, -1);
      if (cross > 0.01) family(alpha + beta, cross, 'secondary', 17, 1);
      scene.addPath(
        [{ x: -R * Math.cos(splitAng), y: -R * Math.sin(splitAng) }, { x: R * Math.cos(splitAng), y: R * Math.sin(splitAng) }],
        { role: 'primary', isPolygonal: true, zPriority: 6, allowOvershoot: false }
      );
    }

    if (annotations) {
      scene.addCircle(0, 0, R * 1.07, { role: 'annotation', zPriority: 1 });
      for (let t = 0; t < 24; t++) {
        const a = (t / 24) * Math.PI * 2;
        scene.addTick(Math.cos(a) * R * 1.04, Math.sin(a) * R * 1.04, Math.cos(a) * R * 1.1, Math.sin(a) * R * 1.1, { role: 'annotation' });
      }
    }
    scene.setBounds({ minX: -R, minY: -R, maxX: R, maxY: R });
  }

  return scene;
}
