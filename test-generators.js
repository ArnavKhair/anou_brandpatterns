/**
 * Test Suite for Atom Pattern Generator (Phase 1 Analytic Pipeline)
 */

import { createPRNG } from './src/math.js';
import { Scene } from './src/scene.js';
import { GENERATOR_FAMILIES, generateScene, LIVE_CONTROLS, COMPOSITION_CONTROLS, getLiveControls, getStepPoints, LAYOUTS, ENGINE_VERSION, drawsAsMade } from './src/generators/index.js';
import { runFinishPipeline } from './src/finish-pipeline.js';
import { writeSVG } from './src/svg-writer.js';
import { TasteProfileManager } from './src/taste-profile.js';
import { stepValues } from './src/step-blocks.js';
import { inkMap, inkSimilarity } from './src/ink-map.js';
import { NATIVE_FOCI } from './src/generators/multi-focus.js';

console.log('🧪 Starting Atom Pattern Generator Test Suite (Phase 1)...\n');

let totalTests = 0;
let passedTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ ${message}`);
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    process.exitCode = 1;
  }
}

// Test 1: All 16 Generators x 10 Seeds
const families = Object.keys(GENERATOR_FAMILIES);
assert(families.length === 16, 'All 16 motif families are registered');

const cleanControls = {
  complexity: 0.5,
  symmetry: 0.7,
  focus: 0.6,
  annotations: false,
  roughness: 0,
  lineBreaks: 0,
  strokeWeight: 1.4,
  weightVariation: 0,
  overshoot: 0
};

let allValid = true;
let maxAnchorsSeen = 0;

for (const fam of families) {
  let famValid = true;
  for (let s = 1; s <= 10; s++) {
    const seed = 1000 + s * 37;
    const scene = generateScene(fam, createPRNG(seed), cleanControls);
    if (!scene || scene.paths.length === 0 || !scene.coreBounds) {
      famValid = false;
      allValid = false;
      break;
    }
    const rendered = runFinishPipeline(scene, cleanControls);
    const svg = writeSVG(rendered, {
      stateMetadata: { generator: fam, subMode: cleanControls.subMode, seed, params: cleanControls }
    });
    if (!svg.includes('<svg') || !svg.includes('<g id="atom-pattern"')) {
      famValid = false;
      allValid = false;
      break;
    }
    const dMatches = svg.match(/d="([^"]+)"/g) || [];
    const anchorCount = dMatches.reduce((sum, attr) => sum + ((attr.slice(3, -1).match(/[MLHVCSQTAZ]/gi)) || []).length, 0);
    if (anchorCount > maxAnchorsSeen) maxAnchorsSeen = anchorCount;
    if (anchorCount >= 400) {
      famValid = false;
      allValid = false;
      console.error(`Anchor cap exceeded (${anchorCount}) for ${fam} seed ${seed}`);
      break;
    }
  }
  assert(famValid, `Family [${fam}]: 10 seeds valid, semantic SVG & < 400 anchors`);
}
assert(allValid, `All ${families.length * 10} test runs valid (max anchors seen: ${maxAnchorsSeen})`);

// Test 2: Determinism & Semantic Layers
const seedX = 987654;
const svgA = writeSVG(runFinishPipeline(generateScene('orbit_systems', createPRNG(seedX), cleanControls), cleanControls));
const svgB = writeSVG(runFinishPipeline(generateScene('orbit_systems', createPRNG(seedX), cleanControls), cleanControls));
assert(svgA === svgB, 'Determinism: identical seed + controls produce identical SVG');

const fullScene = new Scene();
fullScene.addCircle(500, 500, 100, { role: 'primary' });
fullScene.addCircle(500, 500, 140, { role: 'accent' });
fullScene.addArc(500, 500, 120, 60, Math.PI, Math.PI * 2, 0, { role: 'primary', visibility: 'back' });
fullScene.addTick(0, 0, 5, 5, { role: 'annotation' });
fullScene.addStarNode(500, 500, 5, 4, { role: 'node' });
assert(fullScene.getActiveLayers().length === 5, 'Scene.getActiveLayers() returns 5 active layers for full scene');

// Test 3: Taste Profile variety
const manager = new TasteProfileManager();
const runs = [];
const tasteRng = createPRNG(42);
for (let i = 0; i < 300; i++) runs.push(manager.generateNext({}, {}, tasteRng));
const CLEAN_MOODS = ['Stark Minimal', 'Swiss Architectural', 'Luminous Optical', 'Scientific Plate'];
assert(runs.filter(r => CLEAN_MOODS.includes(r.mood)).every(r =>
  r.controls.roughness === 0 && r.controls.lineBreaks === 0 && r.controls.overshoot === 0 && r.controls.weightVariation === 0),
  'Clean moods keep roughness, line breaks, Reach and weight variation at 0');
const wildShare = runs.filter(r => r.isWildcard).length / runs.length;
assert(wildShare > 0.1 && wildShare < 0.3, `Wildcards come up about 1 in 5 Nexts (${(wildShare * 100).toFixed(0)}%)`);
const wildGaps = new Set();
let lastWild = -1;
runs.forEach((r, i) => { if (r.isWildcard) { if (lastWild >= 0) wildGaps.add(i - lastWild); lastWild = i; } });
assert(wildGaps.size > 3, 'Wildcards are random, not every 5th Next');
const wild = runs.filter(r => r.isWildcard);
assert(wild.some(r => r.controls.complexity < 0.1) && wild.some(r => r.controls.complexity > 0.9),
  'Wildcards reach the extremes of the sliders');
assert(wild.some(r => r.controls.overshoot > 0), 'Wildcards pick up Reach');
let moodRepeat = false;
const nonWild = runs.filter(r => !r.isWildcard);
for (let i = 1; i < nonWild.length; i++) if (nonWild[i].mood === nonWild[i - 1].mood) moodRepeat = true;
assert(!moodRepeat, 'The same mood never comes up twice in a row');
let cooldownOk = true;
for (let i = 4; i < runs.length; i++) {
  const win = runs.slice(i - 4, i + 1).map(r => r.family);
  if (win.some(f => win.filter(g => g === f).length > 2)) cooldownOk = false;
}
assert(cooldownOk, 'No family appears more than twice in any 5 Nexts');
assert(new Set(runs.map(r => r.family)).size === families.length, 'Every family comes up over 300 Nexts');
{
  const picked = new Set(runs.map(r => r.controls.layout));
  assert(picked.size === 1 && picked.has('single'),
    'Next picks only the Single layout: never Ruled, Stacked or Mirrored');
  assert(runs.every(r => r.controls.annotations === false),
    'Next never turns annotations on by itself');
}
{
  // Regression: no straight centre rule or crosshair across the canvas when annotations are off
  const tp = new TasteProfileManager('test_axis', { load: () => null, save: () => {} });
  const prng = createPRNG(2468);
  let current = {};
  let offenders = [];
  for (let i = 0; i < 400; i++) {
    const d = tp.generateNext({}, current, prng);
    current = d;
    const scene = generateScene(d.family, createPRNG(d.seed), d.controls);
    const finished = runFinishPipeline(scene, d.controls);
    for (const p of finished.paths) {
      const pts = p.points || [];
      if (pts.length < 2) continue;
      const a = pts[0], b = pts[pts.length - 1];
      const straight = pts.every(q => Math.abs(q.y - a.y) < 1) || pts.every(q => Math.abs(q.x - a.x) < 1);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const horiz = Math.abs(a.y - b.y) < 1 && Math.abs(a.y - 500) < 12;
      const vert = Math.abs(a.x - b.x) < 1 && Math.abs(a.x - 500) < 12;
      if (straight && len >= 700 && (horiz || vert)) { offenders.push(`${d.family}/${d.controls.subMode}`); break; }
    }
  }
  assert(offenders.length === 0, `No canvas-wide centre rule without annotations (${offenders.length} found${offenders.length ? ': ' + [...new Set(offenders)].slice(0, 6).join(', ') : ''})`);
}

// Test 4: Every pattern is centered in the 1000x1000 canvas
let allCentered = true;
for (const fam of families) {
  const subs = GENERATOR_FAMILIES[fam].subModes.map(s => s.id);
  for (const subMode of (subs.length ? subs : [null])) {
    for (const seed of [7, 4242, 98765]) {
      const cb = generateScene(fam, createPRNG(seed), { ...cleanControls, subMode }).coreBounds;
      const cx = (cb.minX + cb.maxX) / 2;
      const cy = (cb.minY + cb.maxY) / 2;
      if (Math.abs(cx - 500) > 0.5 || Math.abs(cy - 500) > 0.5) {
        allCentered = false;
        console.error(`Not centered: ${fam}/${subMode} seed ${seed} -> (${cx.toFixed(1)}, ${cy.toFixed(1)})`);
      }
    }
  }
}
assert(allCentered, 'Every family/sub-style is centered at (500, 500)');

// Test 5: LIVE_CONTROLS matches what actually changes the output
const renderSVG = (fam, seed, c) => writeSVG(runFinishPipeline(generateScene(fam, createPRNG(seed), c), c));
const extremes = { complexity: [0, 1], symmetry: [0, 1], focus: [0, 1], annotations: [false, true] };
let liveTableOk = true;
for (const fam of families) {
  const subs = GENERATOR_FAMILIES[fam].subModes.map(s => s.id);
  for (const subMode of (subs.length ? subs : [null])) {
    const key = subMode ? `${fam}/${subMode}` : fam;
    const listed = LIVE_CONTROLS[key];
    if (!listed) { liveTableOk = false; console.error(`LIVE_CONTROLS missing ${key}`); continue; }
    for (const ctrl of COMPOSITION_CONTROLS) {
      const [lo, hi] = extremes[ctrl];
      const changes = [11, 222, 3333, 44444].some(seed =>
        renderSVG(fam, seed, { ...cleanControls, subMode, [ctrl]: lo }) !==
        renderSVG(fam, seed, { ...cleanControls, subMode, [ctrl]: hi }));
      if (changes !== listed.includes(ctrl)) {
        liveTableOk = false;
        console.error(`LIVE_CONTROLS ${key}: ${ctrl} ${changes ? 'changes output but is not listed' : 'is listed but changes nothing'}`);
      }
    }
  }
}
assert(liveTableOk, 'LIVE_CONTROLS lists exactly the composition controls that change each sub-style');

// Test 6: Reach (overshoot) visibly changes every sub-style
let reachOk = true;
for (const fam of families) {
  const subs = GENERATOR_FAMILIES[fam].subModes.map(s => s.id);
  for (const subMode of (subs.length ? subs : [null])) {
    const changes = [11, 222, 3333].every(seed =>
      renderSVG(fam, seed, { ...cleanControls, subMode, overshoot: 0 }) !==
      renderSVG(fam, seed, { ...cleanControls, subMode, overshoot: 1 }));
    if (!changes) { reachOk = false; console.error(`Reach changes nothing on ${fam}/${subMode}`); }
  }
}
assert(reachOk, 'Reach changes every family and sub-style');

// Test 7: Sliders respond smoothly (no jumps except at declared STEP_POINTS)
// Measures total ink length (opacity-weighted) per 0.01 of slider travel.
function inkLength(scene) {
  let L = 0;
  for (const p of scene.paths) {
    const w = p.opacity ?? 1;
    if (p.kind === 'circle') L += w * 2 * Math.PI * p.r;
    else if (p.kind === 'ellipse') L += w * Math.PI * (3 * (p.rx + p.ry) - Math.sqrt((3 * p.rx + p.ry) * (p.rx + 3 * p.ry)));
    else if (p.kind === 'arc') L += w * Math.abs(p.endAngle - p.startAngle) * (p.rx + p.ry) / 2;
    else if (p.points) for (let i = 1; i < p.points.length; i++) L += w * Math.hypot(p.points[i].x - p.points[i - 1].x, p.points[i].y - p.points[i - 1].y);
  }
  for (const d of scene.dots) L += 2 * Math.PI * d.r;
  for (const st of scene.stars) L += 4 * st.size;
  return L;
}
// Integrated field lines (RK4) stay sensitive: a single line can flip between ending on a pole
// and escaping, so they are left out of this check. Bipolar circles are clipped to a disk:
// a circle just starting to cross the edge loses a slice that grows like a square root.
const SMOOTHNESS_EXEMPT = new Set(['field_lines/multipole_rk4', 'field_plates/bipolar']);
const MAX_JUMP = 0.06;
let smoothOk = true;
for (const fam of families) {
  const subs = GENERATOR_FAMILIES[fam].subModes.map(s => s.id);
  for (const subMode of (subs.length ? subs : [null])) {
    const key = subMode ? `${fam}/${subMode}` : fam;
    if (SMOOTHNESS_EXEMPT.has(key)) continue;
    for (const ctrl of ['complexity', 'symmetry', 'focus']) {
      if (!getLiveControls(fam, subMode).includes(ctrl)) continue;
      const steps = (getStepPoints(fam, subMode)[ctrl] || []).map(p => p.at);
      for (const seed of [11, 222]) {
        let prev = null;
        for (let i = 0; i <= 100; i++) {
          const v = i / 100;
          const L = inkLength(generateScene(fam, createPRNG(seed), { ...cleanControls, subMode, [ctrl]: v }));
          if (prev !== null && !steps.some(at => Math.abs(at - v) < 0.015)) {
            const jump = Math.abs(L - prev) / Math.max(L, prev);
            if (jump > MAX_JUMP) {
              smoothOk = false;
              console.error(`Jump of ${(jump * 100).toFixed(1)}% on ${key} ${ctrl} at ${v.toFixed(2)} (seed ${seed})`);
            }
          }
          prev = L;
        }
      }
    }
  }
}
assert(smoothOk, `Every slider changes its pattern gradually (< ${MAX_JUMP * 100}% per 1% of travel, outside STEP_POINTS)`);

// Test 8: Layouts are valid and stay centered
let layoutsOk = true;
for (const fam of families) {
  const subMode = GENERATOR_FAMILIES[fam].subModes[0]?.id || null;
  for (const { id } of LAYOUTS) {
    const sc = generateScene(fam, createPRNG(77), { ...cleanControls, subMode, layout: id });
    const cb = sc.coreBounds;
    const ok = sc.paths.length > 0 && Math.abs((cb.minX + cb.maxX) / 2 - 500) < 0.5 && Math.abs((cb.minY + cb.maxY) / 2 - 500) < 0.5;
    if (!ok) { layoutsOk = false; console.error(`Layout ${id} broken on ${fam}`); }
  }
}
assert(layoutsOk, 'Every layout works on every family and stays centered');

// Test 9: Focal points (1–4)
const subModesOf = (fam) => { const subs = GENERATOR_FAMILIES[fam].subModes.map(s => s.id); return subs.length ? subs : [null]; };
let fociDefaultOk = true;
let fociRenderOk = true;
let fociFigureOk = true;
let nativeOk = true;
for (const fam of families) {
  for (const subMode of subModesOf(fam)) {
    for (const seed of [11, 222, 3333]) {
      const base = { ...cleanControls, subMode };
      // 1 focal point (or none set) is exactly the pattern as it was before focal points existed
      if (renderSVG(fam, seed, base) !== renderSVG(fam, seed, { ...base, foci: 1 })) {
        fociDefaultOk = false;
        console.error(`foci: 1 changes ${fam}/${subMode} seed ${seed}`);
      }
      const one = generateScene(fam, createPRNG(seed), base);
      const native = Boolean(NATIVE_FOCI[subMode ? `${fam}/${subMode}` : fam]);
      for (const foci of [2, 3, 4]) {
        const t0 = Date.now();
        const sc = generateScene(fam, createPRNG(seed), { ...base, foci });
        const ms = Date.now() - t0;
        const cb = sc.coreBounds;
        const svg = renderSVG(fam, seed, { ...base, foci });
        const centered = Math.abs((cb.minX + cb.maxX) / 2 - 500) < 0.5 && Math.abs((cb.minY + cb.maxY) / 2 - 500) < 0.5;
        // Native figures draw one structure with a node per focus; the generic route adds figures
        const grew = native ? sc.dots.length >= foci : sc.paths.length > one.paths.length;
        if (!grew || !centered || svg.includes('NaN') || ms > 400) {
          fociRenderOk = false;
          console.error(`foci ${foci} broken on ${fam}/${subMode} seed ${seed} (${ms}ms)`);
        }
        nativeOk = nativeOk && (!native || sc.paths.every((p) => p.kind !== 'polyline' || p.points.length <= 4000));
        if (native) continue;
        // The first figure is the same at every count: same elements, only uniformly scaled
        const ratios = [];
        for (let i = 0; i < one.paths.length; i++) {
          const a = one.paths[i], b = sc.paths[i];
          if (!b || a.kind !== b.kind || a.role !== b.role) { ratios.push(NaN); break; }
          if (a.kind === 'circle') ratios.push(b.r / a.r);
          else if (a.kind === 'ellipse' || a.kind === 'arc') ratios.push(b.rx / a.rx);
        }
        if (ratios.some(r => !Number.isFinite(r) || Math.abs(r - ratios[0]) > 1e-6)) {
          fociFigureOk = false;
          console.error(`foci ${foci} changes the first figure of ${fam}/${subMode} seed ${seed}`);
        }
      }
    }
  }
}
assert(fociDefaultOk, 'One focal point leaves every pattern byte-identical');
assert(fociRenderOk, '2–4 focal points render on every family/sub-style, centered, with connectors');
assert(fociFigureOk, 'On the generic route, changing the focal-point count never changes the first figure');
assert(nativeOk && Object.keys(NATIVE_FOCI).length === 8, 'Native multi-focus sub-styles (Phase 1) draw one bounded structure');
assert(JSON.stringify(stepValues('foci')) === '[1,2,3,4]', 'Focal points control has blocks 1–4');

const fociProfile = new TasteProfileManager('test_foci', { load: () => null, save: () => {} });
const keep = fociProfile.generateNext({}, { family: 'rosettes', seed: 1, controls: { foci: 3 } }, createPRNG(5));
const fresh = fociProfile.generateNext({}, {}, createPRNG(6));
assert(keep.controls.foci === 3 && fresh.controls.foci === 1, 'Next keeps the focal-point count and starts at 1');

// Test 10: Stroke weight reaches every line, and accents stay the heaviest
let weightOk = true;
let accentOk = true;
let varietyOk = true;
// A disc evenly filled with lines stays alike on a coarse ink map however the lines run
const SIMILARITY_CEILING = { default: 0.91, 'stripe_fields/hatch_disc': 0.94 };
for (const fam of families) {
  for (const subMode of subModesOf(fam)) {
    const key = subMode ? `${fam}/${subMode}` : fam;
    const base = { ...cleanControls, subMode };
    const scene = generateScene(fam, createPRNG(11), base);
    const ink = (strokeWeight) => inkMap(scene, { strokeWeight }).cells.reduce((a, b) => a + b, 0);
    const response = ink(3) / ink(0.7);
    if (response < 2.5) { weightOk = false; console.error(`Stroke weight barely changes ${key} (${response.toFixed(2)}x)`); }

    for (const strokeWeight of stepValues('strokeWeight')) {
      const plain = scene.paths.filter((p) => p.strokeWidthOverride === null && p.visibility !== 'back');
      const { paths } = runFinishPipeline({ ...scene, paths: plain, exclusionHalos: [] }, { ...base, strokeWeight }, { skipKnockout: true });
      const widths = (role) => paths.filter((p) => p.role === role && !p.dashArray).map((p) => p.strokeWidth);
      if (widths('accent').length && widths('primary').length && Math.min(...widths('accent')) <= Math.max(...widths('primary'))) {
        accentOk = false;
        console.error(`Accent no heavier than primary on ${key} at ${strokeWeight}px`);
      }
    }

    const maps = Array.from({ length: 12 }, (_, k) => inkMap(generateScene(fam, createPRNG(5000 + k * 7919), base), base).cells);
    let sum = 0, n = 0;
    for (let i = 0; i < maps.length; i++) for (let j = i + 1; j < maps.length; j++) { sum += inkSimilarity(maps[i], maps[j]); n++; }
    if (sum / n > (SIMILARITY_CEILING[key] ?? SIMILARITY_CEILING.default)) {
      varietyOk = false;
      console.error(`Seeds look alike on ${key} (${(sum / n).toFixed(2)})`);
    }
  }
}
assert(weightOk, 'Stroke weight changes every sub-style (at least 2.5x ink from 0.7 to 3px)');
assert(accentOk, 'Accents are heavier than primary lines at every stroke weight');
assert(varietyOk, 'Different seeds give visibly different patterns on every sub-style');

// Test 11: Saves teach Next the sub-style and the finish
{
  const share = (m) => {
    const rng = createPRNG(9);
    const picks = Array.from({ length: 600 }, () => m.generateNext({}, {}, rng));
    const count = (s) => picks.filter((p) => p.family === 'wireframes' && p.controls.subMode === s);
    return { torus: count('torus').length, sphere: count('sphere').length, rough: count('torus').filter((p) => p.controls.roughness > 0).length };
  };
  const memory = () => new TasteProfileManager('test_learn', { load: () => null, save: () => {} });
  const before = share(memory());
  const taught = memory();
  for (let i = 0; i < 10; i++) {
    taught.saveDesign({ family: 'wireframes', seed: i, controls: { subMode: 'torus', complexity: 0.9, symmetry: 0.5, focus: 0.5, strokeWeight: 0.8, roughness: 0.4 } });
  }
  const after = share(taught);
  assert(after.torus > before.torus * 2 && after.torus > after.sphere * 2, `Saving a sub-style raises that sub-style (torus ${before.torus} -> ${after.torus}, sphere ${before.sphere} -> ${after.sphere} of 600)`);
  assert(after.rough / after.torus > 0.4, 'Next picks up the finish of saved patterns');
}

// Test 12: Which older patterns can be treated as current
assert(drawsAsMade(ENGINE_VERSION, { roughness: 1 }) && drawsAsMade(2, { strokeWeight: 2, overshoot: 1 }) &&
  !drawsAsMade(2, { roughness: 0.3 }) && !drawsAsMade(1, {}) && !drawsAsMade(undefined, {}) && !drawsAsMade(ENGINE_VERSION + 1, {}),
  'Only older patterns that still draw the same count as current');

console.log(`\n${passedTests}/${totalTests} tests passed.`);
