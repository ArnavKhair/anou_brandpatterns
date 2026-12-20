/**
 * Generator registry and dispatcher (Phase 1 Analytic Pipeline)
 */

import { applyCanonicalFraming, createPRNG } from '../math.js';
import { generateRosette, normalizeRosetteSubMode } from './rosette.js';
import { generateTangentChain, normalizeTangentSubMode } from './tangent-chain.js';
import { generateLobes, normalizeLobesSubMode } from './lobes.js';
import { generateFieldLines, normalizeFieldLinesSubMode } from './field-lines.js';
import { generateParticleBurst } from './particle-burst.js';
import { generateWireframe, normalizeWireframeSubMode } from './wireframe.js';
import { generateOrbitSystem, normalizeOrbitSubMode } from './orbit-system.js';
import { generateSpiral, normalizeSpiralSubMode } from './spiral.js';
import { generateNestedPacking, normalizeNestedSubMode } from './nested-packing.js';
import { generateDipoleLoops, normalizeDipoleSubMode } from './dipole-loops.js';
import { generateStripeField, normalizeStripeSubMode } from './stripe-field.js';
import { generateFieldPlates, normalizeFieldPlatesSubMode } from './field-plates.js';
import { generateCaustic, normalizeCausticSubMode } from './caustic.js';
import { generateHarmonicRose, normalizeHarmonicRoseSubMode } from './harmonic-rose.js';
import { generateStackedEllipses, normalizeStackedSubMode } from './stacked-ellipses.js';
import { generateOrbitEmblem, normalizeOrbitEmblemSubMode } from './orbit-emblem.js';
import { applyLayout, normalizeLayout, LAYOUTS } from './compose.js';
import { applyFoci, normalizeFoci, MAX_FOCI } from './foci.js';
import { nativeMultiFocus } from './multi-focus.js';

export { LAYOUTS, normalizeLayout, normalizeFoci, MAX_FOCI };

/**
 * Raise this whenever the same seed and controls would draw a different pattern. Patterns and saves
 * carry the version they were made with (none = 1), so older artwork is shown as it was drawn
 * instead of being silently redrawn.
 */
export const ENGINE_VERSION = 3;

/**
 * The last version that changed patterns without texture (roughness, line breaks or weight
 * variation). Raise it together with ENGINE_VERSION when those change; test-golden.js checks both.
 */
export const CLEAN_ENGINE_VERSION = 2;

/** Does the current engine draw this pattern exactly as the version it was made with did? */
export function drawsAsMade(engine, controls = {}) {
  const made = engine || 1;
  if (made === ENGINE_VERSION) return true;
  const textured = (controls.roughness || 0) > 0.01 || (controls.lineBreaks || 0) > 0.01 || (controls.weightVariation || 0) > 0.05;
  return made < ENGINE_VERSION && made >= CLEAN_ENGINE_VERSION && !textured;
}

export const GENERATOR_FAMILIES = {
  rosettes: {
    id: 'rosettes',
    name: 'Rosettes',
    generate: generateRosette,
    normalizeSubMode: normalizeRosetteSubMode,
    subModes: [
      { id: 'tangent_rings', label: 'Tangent Rings' },
      { id: 'seed_of_life', label: 'Circle Lattice' }
    ],
    defaultRefs: 6
  },
  tangent_chains: {
    id: 'tangent_chains',
    name: 'Tangent Chains',
    generate: generateTangentChain,
    normalizeSubMode: normalizeTangentSubMode,
    subModes: [
      { id: 'circle_packing', label: 'Circle Packing' },
      { id: 'golden_construction', label: 'Golden Construction' }
    ],
    defaultRefs: 4
  },
  lobes: {
    id: 'lobes',
    name: 'Lobes & Envelopes',
    generate: generateLobes,
    normalizeSubMode: normalizeLobesSubMode,
    subModes: [
      { id: 'bowtie_stack', label: 'Bowtie Caustic' },
      { id: 'foreshortened_stack', label: 'Elliptical Stack' },
      { id: 'rose', label: 'Harmonic Rose' },
      { id: 'lemniscate', label: 'Lemniscate' }
    ],
    defaultRefs: 3
  },
  field_lines: {
    id: 'field_lines',
    name: 'Field Lines',
    generate: generateFieldLines,
    normalizeSubMode: normalizeFieldLinesSubMode,
    subModes: [
      { id: 'multipole_rk4', label: 'Multipole RK4' },
      { id: 'parallel_ribbon', label: 'Parallel Ribbon' }
    ],
    defaultRefs: 3
  },
  particle_bursts: {
    id: 'particle_bursts',
    name: 'Particle Bursts',
    generate: generateParticleBurst,
    normalizeSubMode: () => null,
    subModes: [],
    defaultRefs: 2
  },
  wireframes: {
    id: 'wireframes',
    name: 'Wireframes',
    generate: generateWireframe,
    normalizeSubMode: normalizeWireframeSubMode,
    subModes: [
      { id: 'sphere', label: 'Sphere' },
      { id: 'torus', label: 'Torus' },
      { id: 'hyperboloid', label: 'Hyperboloid' }
    ],
    defaultRefs: 4
  },
  orbit_systems: {
    id: 'orbit_systems',
    name: 'Orbit Systems',
    generate: generateOrbitSystem,
    normalizeSubMode: normalizeOrbitSubMode,
    subModes: [
      { id: 'keplerian', label: 'Keplerian' },
      { id: 'emblem', label: 'Emblem' },
      { id: 'trajectory', label: 'Trajectory' }
    ],
    defaultRefs: 3
  },
  spirals: {
    id: 'spirals',
    name: 'Logarithmic Spirals',
    generate: generateSpiral,
    normalizeSubMode: normalizeSpiralSubMode,
    subModes: [
      { id: 'logarithmic', label: 'Logarithmic' },
      { id: 'phyllotaxis', label: 'Phyllotaxis' }
    ],
    defaultRefs: 3
  },
  nested_circles: {
    id: 'nested_circles',
    name: 'Nested Circles',
    generate: generateNestedPacking,
    normalizeSubMode: normalizeNestedSubMode,
    subModes: [
      { id: 'pappus', label: 'Pappus Chain' },
      { id: 'cropped', label: 'Cropped' }
    ],
    defaultRefs: 3
  },
  dipole_loops: {
    id: 'dipole_loops',
    name: 'Dipole Loops',
    generate: generateDipoleLoops,
    normalizeSubMode: normalizeDipoleSubMode,
    subModes: [
      { id: 'dipole', label: 'Dipole' },
      { id: 'split', label: 'Split' }
    ],
    defaultRefs: 3
  },
  stripe_fields: {
    id: 'stripe_fields',
    name: 'Stripe Fields',
    generate: generateStripeField,
    normalizeSubMode: normalizeStripeSubMode,
    subModes: [
      { id: 'wave_frame', label: 'Wave Frame' },
      { id: 'wave_band', label: 'Wave Band' },
      { id: 'hatch_disc', label: 'Hatched Disc' }
    ],
    defaultRefs: 3
  },
  field_plates: {
    id: 'field_plates',
    name: 'Field Plates',
    generate: generateFieldPlates,
    normalizeSubMode: normalizeFieldPlatesSubMode,
    subModes: [
      { id: 'framed_fan', label: 'Framed Fan' },
      { id: 'pole_globe', label: 'Pole Globe' },
      { id: 'tangent_dipole', label: 'Tangent Dipole' },
      { id: 'bipolar', label: 'Bipolar Circles' }
    ],
    defaultRefs: 4
  },
  caustics: {
    id: 'caustics',
    name: 'Bowtie Caustics',
    generate: generateCaustic,
    normalizeSubMode: normalizeCausticSubMode,
    subModes: [
      { id: 'pinched', label: 'Pinched' },
      { id: 'open_waist', label: 'Open Waist' }
    ],
    defaultRefs: 2
  },
  harmonic_roses: {
    id: 'harmonic_roses',
    name: 'Harmonic Roses',
    generate: generateHarmonicRose,
    normalizeSubMode: normalizeHarmonicRoseSubMode,
    subModes: [
      { id: 'd_lobes', label: 'D Lobes' },
      { id: 'wave_train', label: 'Wave Train' }
    ],
    defaultRefs: 3
  },
  stacked_ellipses: {
    id: 'stacked_ellipses',
    name: 'Stacked Ellipses',
    generate: generateStackedEllipses,
    normalizeSubMode: normalizeStackedSubMode,
    subModes: [
      { id: 'tangent_stack', label: 'Tangent Stack' },
      { id: 'crown', label: 'Crown' }
    ],
    defaultRefs: 2
  },
  orbit_emblems: {
    id: 'orbit_emblems',
    name: 'Orbit Emblems',
    generate: generateOrbitEmblem,
    normalizeSubMode: normalizeOrbitEmblemSubMode,
    subModes: [
      { id: 'radiant', label: 'Radiant' },
      { id: 'ringed_planet', label: 'Ringed Planet' },
      { id: 'satellite_orbit', label: 'Satellite Orbit' }
    ],
    defaultRefs: 3
  }
};

export function getDefaultSubMode(familyId) {
  const fam = GENERATOR_FAMILIES[familyId] || GENERATOR_FAMILIES.rosettes;
  return fam.subModes.length > 0 ? fam.subModes[0].id : null;
}

export function normalizeSubMode(familyId, subMode) {
  const fam = GENERATOR_FAMILIES[familyId] || GENERATOR_FAMILIES.rosettes;
  if (fam.subModes.length === 0) return null;
  if (!subMode) return fam.subModes[0].id;
  return fam.normalizeSubMode ? fam.normalizeSubMode(subMode) : fam.subModes[0].id;
}

export function generateScene(familyId, prng, controls = {}) {
  const family = GENERATOR_FAMILIES[familyId] || GENERATOR_FAMILIES.rosettes;
  const resolvedSubMode = normalizeSubMode(family.id, controls.subMode);
  const layout = normalizeLayout(controls.layout);
  // Layout choices get their own PRNG so they never shift with the figure's own randomness
  const layoutSeed = layout === 'single' ? null : prng.rangeInt(1, 2147483646);
  const figureControls = { ...controls, subMode: resolvedSubMode };
  const foci = normalizeFoci(controls.foci);
  // Families that can draw several focal points into one structure do so natively
  const native = foci > 1 ? nativeMultiFocus(family.id, resolvedSubMode, prng, figureControls, foci) : null;
  const scene = native || family.generate(prng, figureControls);

  if (foci > 1 && !native) {
    // Drawn after the first figure, so it looks the same at every focal-point count
    const fociSeed = prng.rangeInt(1, 2147483646);
    applyFoci(scene, foci, createPRNG(fociSeed), (p) =>
      family.generate(p, { ...figureControls, annotations: false }), family.id, resolvedSubMode, figureControls);
  }

  // Stacked and Mirrored already add a second figure: with several focal points they're skipped
  if (layoutSeed !== null && (foci === 1 || layout === 'rules')) {
    applyLayout(scene, layout, createPRNG(layoutSeed), (p) =>
      family.generate(createPRNG(p.rangeInt(1, 2147483646)), { ...figureControls, annotations: false }));
  }

  applyCanonicalFraming(scene);
  return scene;
}

/**
 * Slider positions where a pattern still changes in a step (a structural switch that can't
 * blend). Everything else responds smoothly. The plugin marks these on the slider track.
 */
export const STEP_POINTS = {
  'rosettes/seed_of_life': { symmetry: [{ at: 0.5, label: 'Square lattice → hexagonal flower' }] }
};

export function getStepPoints(familyId, subMode) {
  const sub = normalizeSubMode(familyId, subMode);
  return STEP_POINTS[sub ? `${familyId}/${sub}` : familyId] || {};
}

/**
 * Composition controls that actually change each family/sub-style's output.
 * Controls missing here have no effect on that sub-style, so the plugin hides them.
 * Measured by rendering each sub-style at the control's extremes over several seeds;
 * test-generators.js re-checks this table so it can't drift from the generators.
 * Finish controls (stroke weight, roughness, line breaks, weight variation, Reach/overshoot)
 * apply to every family and are not listed; test-generators.js checks that Reach changes
 * every sub-style.
 */
export const LIVE_CONTROLS = {
  'rosettes/tangent_rings': ['complexity', 'symmetry', 'focus', 'annotations'],
  'rosettes/seed_of_life': ['complexity', 'symmetry', 'annotations'],
  'tangent_chains/circle_packing': ['complexity', 'symmetry', 'annotations'],
  'tangent_chains/golden_construction': ['complexity', 'annotations'],
  'lobes/bowtie_stack': ['complexity', 'symmetry', 'annotations'],
  'lobes/foreshortened_stack': ['complexity', 'symmetry', 'annotations'],
  'lobes/rose': ['complexity', 'symmetry', 'focus', 'annotations'],
  'lobes/lemniscate': ['complexity', 'symmetry', 'focus', 'annotations'],
  'field_lines/multipole_rk4': ['complexity', 'symmetry', 'focus', 'annotations'],
  'field_lines/parallel_ribbon': ['complexity', 'focus'],
  'particle_bursts': ['complexity', 'symmetry', 'focus', 'annotations'],
  'wireframes/sphere': ['complexity', 'symmetry', 'focus', 'annotations'],
  'wireframes/torus': ['complexity', 'focus', 'annotations'],
  'wireframes/hyperboloid': ['complexity', 'focus', 'annotations'],
  'orbit_systems/keplerian': ['complexity', 'symmetry', 'focus', 'annotations'],
  'orbit_systems/emblem': ['complexity', 'symmetry', 'focus', 'annotations'],
  'orbit_systems/trajectory': ['complexity', 'annotations'],
  'spirals/logarithmic': ['complexity', 'symmetry', 'annotations'],
  'spirals/phyllotaxis': ['complexity', 'annotations'],
  'nested_circles/pappus': ['complexity', 'symmetry', 'focus', 'annotations'],
  'nested_circles/cropped': ['complexity', 'symmetry', 'focus', 'annotations'],
  'dipole_loops/dipole': ['complexity', 'symmetry', 'focus', 'annotations'],
  'dipole_loops/split': ['complexity', 'symmetry', 'focus', 'annotations'],
  'stripe_fields/wave_frame': ['complexity', 'symmetry', 'focus', 'annotations'],
  'stripe_fields/wave_band': ['complexity', 'symmetry', 'focus', 'annotations'],
  'stripe_fields/hatch_disc': ['complexity', 'symmetry', 'focus', 'annotations'],
  'field_plates/framed_fan': ['complexity', 'symmetry', 'focus', 'annotations'],
  'field_plates/pole_globe': ['complexity', 'symmetry', 'focus', 'annotations'],
  'field_plates/tangent_dipole': ['complexity', 'symmetry', 'focus', 'annotations'],
  'field_plates/bipolar': ['complexity', 'symmetry', 'focus', 'annotations'],
  'caustics/pinched': ['complexity', 'symmetry', 'focus', 'annotations'],
  'caustics/open_waist': ['complexity', 'symmetry', 'focus', 'annotations'],
  'harmonic_roses/d_lobes': ['complexity', 'symmetry', 'focus', 'annotations'],
  'harmonic_roses/wave_train': ['complexity', 'symmetry', 'focus', 'annotations'],
  'stacked_ellipses/tangent_stack': ['complexity', 'symmetry', 'focus', 'annotations'],
  'stacked_ellipses/crown': ['complexity', 'symmetry', 'focus', 'annotations'],
  'orbit_emblems/radiant': ['complexity', 'symmetry', 'focus', 'annotations'],
  'orbit_emblems/ringed_planet': ['complexity', 'symmetry', 'focus', 'annotations'],
  'orbit_emblems/satellite_orbit': ['complexity', 'symmetry', 'focus', 'annotations']
};

export const COMPOSITION_CONTROLS = ['complexity', 'symmetry', 'focus', 'annotations'];

/** Focal points (1–4) change every family, like the finish controls, so they're not in LIVE_CONTROLS. */
export const ALWAYS_LIVE_CONTROLS = ['foci'];

export function getLiveControls(familyId, subMode) {
  const sub = normalizeSubMode(familyId, subMode);
  return LIVE_CONTROLS[sub ? `${familyId}/${sub}` : familyId] || COMPOSITION_CONTROLS;
}
