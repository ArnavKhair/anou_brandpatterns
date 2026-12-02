/**
 * Generator 8: Logarithmic Spirals & Phyllotaxis (Phase 1 Analytic)
 * Sub-modes:
 * - logarithmic: r = a * e^(b * theta)
 * - phyllotaxis: Golden-angle dot & Fibonacci parastichy arc lattices
 * (Legacy golden_subdivision maps cleanly onto logarithmic; golden construction lives in tangent-chain.js)
 */

import { Scene } from '../scene.js';
import { lerp, predraw } from './smooth.js';

export function normalizeSpiralSubMode(subMode) {
  if (subMode === 'phyllotaxis') return 'phyllotaxis';
  return 'logarithmic'; // Maps legacy 'golden_subdivision' here
}

export function generateSpiral(prng, controls = {}) {
  const scene = new Scene();
  const {
    complexity = 0.5,
    symmetry = 0.65,
    annotations = false,
    subMode
  } = controls;

  const mode = normalizeSpiralSubMode(subMode);
  const maxR = 230;

  if (mode === 'logarithmic') {
    // Arm count is structural (by seed); complexity winds the arms tighter (more turns);
    // symmetry evens out the arms' spacing and length
    const arms = prng.rangeInt(3, 8);
    const baseRot = prng.range(0, Math.PI * 2);
    const armVar = predraw(prng, 8, (p) => ({ jitter: p.range(-0.5, 0.5), len: p.range(0, 1) }));
    const counter = prng.boolean(0.35);
    const b = lerp(0.3, 0.16, complexity);
    const a = 10;
    const irregular = 1 - symmetry;

    if (annotations) {
      for (let r = 0; r < arms; r++) {
        const ang = baseRot + (r / arms) * Math.PI * 2;
        scene.addPath(
          [{ x: 0, y: 0 }, { x: maxR * Math.cos(ang), y: maxR * Math.sin(ang) }],
          { role: 'annotation', isPolygonal: true, zPriority: 1 }
        );
      }
    }

    const drawArm = (armOffset, rEnd, dir, opts) => {
      const maxTheta = Math.log(rEnd / a) / b;
      const pts = [];
      const steps = 96;
      for (let st = 0; st <= steps; st++) {
        const theta = (st / steps) * maxTheta;
        const r = a * Math.exp(b * theta);
        pts.push({ x: r * Math.cos(dir * theta + armOffset), y: r * Math.sin(dir * theta + armOffset) });
      }
      scene.addPath(pts, opts);
      return pts[pts.length - 1];
    };

    for (let arm = 0; arm < arms; arm++) {
      const v = armVar[arm];
      const armOffset = baseRot + (arm / arms) * Math.PI * 2 + v.jitter * irregular * (Math.PI * 2 / arms);
      const rEnd = maxR * (1 - irregular * 0.4 * v.len);
      const isAccent = (arm === 0);
      const tip = drawArm(armOffset, rEnd, 1, { role: isAccent ? 'accent' : 'primary', zPriority: isAccent ? 8 : 5 });
      scene.addDot(tip.x, tip.y, 2.5, { filled: true, role: 'node' });
    }

    // Optional counter-rotating set: a sunflower-like crossing lattice
    if (counter && arms <= 5) {
      for (let arm = 0; arm < arms; arm++) {
        const armOffset = baseRot + ((arm + 0.5) / arms) * Math.PI * 2;
        drawArm(armOffset, maxR * 0.92, -1, { role: 'secondary', strokeWidthOverride: 0.7, zPriority: 3 });
      }
    }
  } else {
    // phyllotaxis: Golden-angle lattice & Fibonacci parastichy spirals
    const fibStep = prng.choice([8, 13, 13, 21]);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const count = Math.round(55 + complexity * 100);
    const cScale = maxR / Math.sqrt(count);
    const pts = [];

    for (let n = 1; n <= count; n++) {
      const r = cScale * Math.sqrt(n);
      const theta = n * goldenAngle;
      const p = { x: r * Math.cos(theta), y: r * Math.sin(theta) };
      pts.push(p);
      if (n % 4 === 0) {
        scene.addDot(p.x, p.y, 1.6 + (n / count) * 1.6, { filled: n % 8 === 0, role: 'node' });
      }
    }

    for (let start = 0; start < fibStep; start++) {
      const chain = [];
      for (let idx = start; idx < pts.length; idx += fibStep) {
        chain.push(pts[idx]);
      }
      if (chain.length >= 3) {
        const isAccent = (start === 0);
        scene.addPath(chain, {
          role: isAccent ? 'accent' : 'primary',
          zPriority: isAccent ? 8 : 5
        });
      }
    }

    if (annotations) {
      scene.addCircle(0, 0, maxR * 1.04, { role: 'annotation', zPriority: 1 });
    }
  }

  scene.setBounds({ minX: -maxR, minY: -maxR, maxX: maxR, maxY: maxR });
  return scene;
}
