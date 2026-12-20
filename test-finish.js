/**
 * Textured finishes (roughness, line breaks, weight variation) keep the crossing gaps and stay
 * light enough to edit in Figma.
 */

import { createPRNG } from './src/math.js';
import { GENERATOR_FAMILIES, generateScene } from './src/generators/index.js';
import { runFinishPipeline } from './src/finish-pipeline.js';
import { writeSVG } from './src/svg-writer.js';

const families = Object.keys(GENERATOR_FAMILIES);
const subModesOf = (fam) => { const subs = GENERATOR_FAMILIES[fam].subModes.map((s) => s.id); return subs.length ? subs : [null]; };
const renderSVG = (fam, seed, c) => writeSVG(runFinishPipeline(generateScene(fam, createPRNG(seed), c), c));
const cleanControls = {
  complexity: 0.5, symmetry: 0.7, focus: 0.6, annotations: false,
  roughness: 0, lineBreaks: 0, strokeWeight: 1.4, weightVariation: 0, overshoot: 0
};

function assert(condition, message) {
  if (condition) console.log(`  ✓ ${message}`);
  else {
    console.error(`  ✗ FAIL: ${message}`);
    process.exitCode = 1;
  }
}

{
  const MAX_ANCHORS = 3000;
  let gapsOk = true;
  let anchorsOk = true;
  let worst = 0;
  let judged = 0;
  const textures = [
    { roughness: 1 / 9 }, { lineBreaks: 1 / 9 }, { weightVariation: 1 / 9 },
    { roughness: 1 }, { lineBreaks: 1 }, { weightVariation: 1 },
    { roughness: 1, lineBreaks: 1, weightVariation: 1, overshoot: 1 }
  ];
  const cut = (scene, c) =>
    JSON.stringify(runFinishPipeline(scene, c).paths) !== JSON.stringify(runFinishPipeline(scene, c, { skipKnockout: true }).paths);
  for (const fam of families) {
    for (const subMode of subModesOf(fam)) {
      for (const seed of [11, 222]) {
        const clean = { ...cleanControls, subMode };
        const scene = generateScene(fam, createPRNG(seed), clean);
        // A lone crossing can fall inside a line break or wobble apart, so judge patterns with several
        const hasGaps = runFinishPipeline(scene, clean).paths.length - runFinishPipeline(scene, clean, { skipKnockout: true }).paths.length >= 3;
        for (const texture of textures) {
          const c = { ...clean, ...texture };
          if (hasGaps) judged++;
          if (hasGaps && !c.overshoot && !cut(generateScene(fam, createPRNG(seed), c), c)) {
            gapsOk = false;
            console.error(`Crossing gaps vanish on ${fam}/${subMode} with ${JSON.stringify(texture)}`);
          }
          const svg = renderSVG(fam, seed, { ...c, complexity: 1 });
          const anchors = (svg.match(/ d="[^"]+"/g) || []).reduce((sum, d) => sum + d.slice(4).match(/[MLCSQA]/g).length, 0);
          worst = Math.max(worst, anchors);
          if (anchors > MAX_ANCHORS || svg.includes('NaN')) {
            anchorsOk = false;
            console.error(`${anchors} anchors on ${fam}/${subMode} seed ${seed} with ${JSON.stringify(texture)}`);
          }
        }
      }
    }
  }
  assert(gapsOk && judged > 100, `Crossing gaps survive roughness, line breaks and weight variation (${judged} checks)`);
  assert(anchorsOk, `Textured patterns stay under ${MAX_ANCHORS} anchors at full complexity (most: ${worst})`);
}
