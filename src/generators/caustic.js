/**
 * Generator 12: Bowtie Caustics (a "slinky" of ellipses)
 * Ellipses of one height sit side by side, each touching the centre: ellipse k is centred at
 * ±D·t with half-width D·t, so the small ones crowd into the middle and their arcs pile up into
 * a dark hourglass that pinches at the exact centre. The flat tops and the end ellipses make
 * the capsule outline.
 * Sub-modes:
 * - pinched: dense, the ellipses bunch toward the centre (heavy hourglass).
 * - open_waist: fewer, evenly spaced ellipses.
 *
 * complexity: how many ellipses. focus: how sharp the pinch is (1 = every ellipse touches the
 * centre; lower opens the waist). symmetry: low values make one side smaller and lean it.
 * The axis through the pinch is annotation: drawn only when Annotations is on.
 */

import { Scene } from '../scene.js';
import { drawPose, rotateScene } from './pose.js';
import { smoothstep, lerp, clamp01, nestedScales } from './smooth.js';

export function normalizeCausticSubMode(subMode) {
  if (subMode === 'open_waist') return 'open_waist';
  return 'pinched';
}

export function generateCaustic(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.8,
    focus = 0.5,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeCausticSubMode(subMode);
  const pinched = mode === 'pinched';
  const H = 120;
  // By seed: how wide the capsule is, how the ellipses crowd, which carry the accent, and the pose
  const D = H * prng.range(0.75, 1.9);
  const crowd = prng.range(0, 1);
  const innerAccent = prng.boolean(0.4) ? prng.rangeInt(2, 4) : -1;
  const pose = drawPose(prng);
  const asym = 1 - smoothstep(0.45, 0.9, symmetry);
  const lopsided = 1 - asym * prng.range(0.15, 0.3);
  const lean = prng.range(-1, 1) * asym * 0.12;
  // How far each ellipse reaches toward the centre (1 = it touches the centre)
  const reach = lerp(0.86, 1.0, focus);
  // Dense mode bunches the small ellipses toward the centre
  const bunch = pinched ? lerp(1.0, 1.7, crowd) : lerp(0.75, 1.1, crowd);
  const scales = nestedScales(pinched ? 9 + complexity * 12 : 5 + complexity * 7);

  let maxX = 0;
  for (const side of [-1, 1]) {
    const sc = side === 1 ? 1 : lopsided;
    scales.forEach((s, l) => {
      const t = Math.pow(s, bunch);
      const rx = D * t * reach * sc;
      const cx = side * D * t * sc;
      if (rx < 0.5) return;
      const isEnd = l === 0;
      scene.addEllipse(cx, 0, rx, H, lean * side * (1 - t), {
        role: isEnd || l === innerAccent ? 'accent' : 'primary',
        zPriority: isEnd ? 8 : 5,
        allowOvershoot: isEnd,
        outer: isEnd,
        opacity: s < 0.15 ? clamp01(s / 0.15) : null
      });
      maxX = Math.max(maxX, Math.abs(cx) + rx);
    });
  }
  scene.addDot(0, 0, 3, { filled: true, role: 'node', isGlow: true });

  if (annotations) {
    const L = maxX * 1.08;
    scene.addPath([{ x: -L, y: 0 }, { x: L, y: 0 }], { role: 'annotation', isPolygonal: true, zPriority: 1 });
    for (let k = -4; k <= 4; k++) {
      if (k === 0) continue;
      const x = (k / 4) * maxX * 0.9;
      scene.addTick(x, -5, x, 5, { role: 'annotation' });
    }
  }

  scene.setBounds({ minX: -maxX, minY: -H * 1.05, maxX, maxY: H * 1.05 });
  rotateScene(scene, pose);
  return scene;
}
