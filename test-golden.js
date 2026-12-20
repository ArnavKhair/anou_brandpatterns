/**
 * Golden check: fingerprints of what fixed seeds draw, for every sub-style.
 *
 * The same seed and controls must always give the same pattern, unless the engine version says
 * otherwise. If this test fails you changed the artwork:
 *   - not on purpose: undo it
 *   - on purpose: raise ENGINE_VERSION in src/generators/index.js (and set CLEAN_ENGINE_VERSION to
 *     the same number if patterns without texture changed too), then run
 *     `node test-golden.js --update`
 */

import fs from 'fs';
import { createHash } from 'crypto';
import { createPRNG } from './src/math.js';
import { runFinishPipeline } from './src/finish-pipeline.js';
import { writeSVG } from './src/svg-writer.js';
import { ENGINE_VERSION, CLEAN_ENGINE_VERSION, GENERATOR_FAMILIES, generateScene } from './src/generators/index.js';

const FILE = new URL('./test-golden.json', import.meta.url);
const SEEDS = [222, 98765];
const BASE = {
  complexity: 0.6, symmetry: 0.5, focus: 0.5, annotations: false,
  strokeWeight: 1.4, roughness: 0, lineBreaks: 0, weightVariation: 0, overshoot: 0, foci: 1
};
const VARIANTS = {
  clean: {
    plain: {},
    dense: { complexity: 1, strokeWeight: 2.8, annotations: true },
    reach: { overshoot: 0.6 },
    foci: { foci: 3 }
  },
  textured: {
    rough: { roughness: 0.4 },
    breaks: { lineBreaks: 0.4 },
    vary: { weightVariation: 0.4 },
    all: { roughness: 0.8, lineBreaks: 0.5, weightVariation: 0.6, overshoot: 0.4 }
  }
};

function fingerprints() {
  const out = { clean: {}, textured: {} };
  for (const [family, fam] of Object.entries(GENERATOR_FAMILIES)) {
    for (const subMode of fam.subModes.length ? fam.subModes.map((s) => s.id) : [null]) {
      for (const [kind, variants] of Object.entries(VARIANTS)) {
        for (const [name, extra] of Object.entries(variants)) {
          const hash = createHash('sha1');
          for (const seed of SEEDS) {
            const controls = { ...BASE, subMode, ...extra };
            hash.update(writeSVG(runFinishPipeline(generateScene(family, createPRNG(seed), controls), controls)));
          }
          out[kind][`${family}${subMode ? `/${subMode}` : ''} ${name}`] = hash.digest('hex').slice(0, 12);
        }
      }
    }
  }
  return out;
}

const now = { engine: ENGINE_VERSION, cleanEngine: CLEAN_ENGINE_VERSION, ...fingerprints() };
const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
const changed = (kind) => {
  if (!saved) return [];
  const keys = new Set([...Object.keys(saved[kind]), ...Object.keys(now[kind])]);
  // A sub-style that is new to the file can't have older artwork to protect
  return [...keys].filter((k) => saved[kind][k] !== undefined && saved[kind][k] !== now[kind][k]);
};
const clean = changed('clean');
const textured = changed('textured');
const list = (keys) => `${keys.slice(0, 6).join(', ')}${keys.length > 6 ? ` and ${keys.length - 6} more` : ''}`;
const fail = (msg) => { console.error(`  ✗ FAIL: ${msg}`); process.exitCode = 1; };

if (process.argv.includes('--update')) {
  if ((clean.length || textured.length) && ENGINE_VERSION <= saved.engine) {
    fail(`Patterns changed (${list([...clean, ...textured])}) but ENGINE_VERSION is still ${ENGINE_VERSION}. Raise it first.`);
  } else if (clean.length && CLEAN_ENGINE_VERSION !== ENGINE_VERSION) {
    fail(`Patterns without texture changed (${list(clean)}): set CLEAN_ENGINE_VERSION to ${ENGINE_VERSION} too.`);
  } else {
    fs.writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`);
    console.log(`✓ Fingerprints saved for engine ${ENGINE_VERSION} (${clean.length} clean and ${textured.length} textured changed)`);
  }
} else if (!saved) {
  fail('test-golden.json is missing. Run node test-golden.js --update');
} else if (clean.length || textured.length) {
  fail(`${clean.length} clean and ${textured.length} textured fingerprints changed: ${list([...clean, ...textured])}. See the top of test-golden.js.`);
} else if (saved.engine !== ENGINE_VERSION || saved.cleanEngine !== CLEAN_ENGINE_VERSION) {
  fail('The engine version changed since the fingerprints were saved. Run node test-golden.js --update');
} else {
  console.log(`  ✓ Golden check: ${Object.keys(now.clean).length + Object.keys(now.textured).length} fingerprints match engine ${ENGINE_VERSION}`);
}
