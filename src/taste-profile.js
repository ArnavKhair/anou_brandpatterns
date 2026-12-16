/**
 * Taste Profile & Learning Loop Engine (Phase 1 Analytic Defaults)
 *
 * - Each Next picks a mood at random (weighted, never the same mood twice in a row). Most moods
 *   are clean (no texture); "Sparse Gesture" and "Dense Engraving" add Reach, weight variation
 *   and a little roughness.
 * - About 1 in 5 Nexts is a wildcard: any family, any slider value from 0 to 1, random texture.
 * - Repeats are avoided: no family more than twice in the last 5 patterns, and no design too
 *   close to one of the last 12 of the same sub-style.
 * - Saves teach it: families, sub-styles, slider values and finish (texture) all lean toward them,
 *   more strongly as saves add up.
 * - Each candidate is checked before it is proposed: too empty, too clogged or too much like a
 *   recent pattern and it draws again.
 * - Supports subMode, family and layout locking.
 */

import { createPRNG } from './math.js';
import { INITIAL_REFERENCES } from './initial-references.js';
import { inkMap, inkSimilarity } from './ink-map.js';
import { ENGINE_VERSION, GENERATOR_FAMILIES, generateScene, getDefaultSubMode, normalizeSubMode, normalizeLayout, normalizeFoci } from './generators/index.js';

const ALL_FAMILIES = Object.keys(GENERATOR_FAMILIES);

export const MOOD_PROFILES = [
  {
    name: 'Stark Minimal',
    complexity: 0.25, symmetry: 0.90, focus: 0.80,
    roughness: 0.00, lineBreaks: 0.00, strokeWeight: 2.0, weightVariation: 0.00, overshoot: 0.00
  },
  {
    name: 'Swiss Architectural',
    complexity: 0.55, symmetry: 0.88, focus: 0.70,
    roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.2, weightVariation: 0.00, overshoot: 0.00
  },
  {
    name: 'Luminous Optical',
    complexity: 0.82, symmetry: 0.80, focus: 0.75,
    roughness: 0.00, lineBreaks: 0.00, strokeWeight: 0.8, weightVariation: 0.00, overshoot: 0.00
  },
  {
    name: 'Scientific Plate',
    complexity: 0.65, symmetry: 0.45, focus: 0.55,
    roughness: 0.00, lineBreaks: 0.00, strokeWeight: 1.4, weightVariation: 0.00, overshoot: 0.00
  },
  {
    name: 'Sparse Gesture',
    complexity: 0.12, symmetry: 0.55, focus: 0.45,
    roughness: 0.12, lineBreaks: 0.00, strokeWeight: 2.6, weightVariation: 0.35, overshoot: 0.65
  },
  {
    name: 'Dense Engraving',
    complexity: 0.95, symmetry: 0.75, focus: 0.65,
    roughness: 0.00, lineBreaks: 0.00, strokeWeight: 0.7, weightVariation: 0.00, overshoot: 0.18
  }
];

/** How often each mood comes up (clean moods are the norm). */
const MOOD_WEIGHTS = [1, 1, 1, 1, 0.7, 0.7];
const WILDCARD_CHANCE = 0.2;
/**
 * Next only picks layouts that keep one figure. Stacked and Mirrored add a second figure, so
 * they'd give two focal points while Focal points says 1: more figures come only from that control.
 * Ruled is left out too: it adds straight rules through the figure the user never asked for.
 */
const LAYOUT_IDS = ['single'];
const LAYOUT_WEIGHTS = { normal: [1], wildcard: [1] };
const HISTORY_WINDOW = 12;
/** A save says more about the team's taste than one of the built-in references. */
const SAVE_WEIGHT = 2;
/** Share of sub-style picks that ignore saves, so every sub-style keeps coming up. */
const SUBMODE_EXPLORE = 0.3;
/** Quality check limits: share of the canvas inked, share of inked cells that are nearly solid. */
const MIN_COVERAGE = 0.0025;
const MAX_CLOGGED = 0.08;
const MAX_SIMILARITY = 0.95;
const LOOK_HISTORY = 8;
const FAMILY_COOLDOWN = { window: 5, max: 2 };

const SLIDER_KEYS = [
  'complexity',
  'symmetry',
  'focus',
  'roughness',
  'lineBreaks',
  'strokeWeight',
  'weightVariation',
  'overshoot'
];

const ZERO_DEFAULT_TEXTURE_KEYS = new Set(['roughness', 'lineBreaks', 'overshoot', 'weightVariation']);
const CHECKBOX_KEYS = ['annotations'];

/** Drops settings that no longer exist (depth tilt, framing) from older saved designs. */
function normalizeSavedDesign(d) {
  const { depthTilt, framingPreset, ...rest } = d;
  return { ...rest, subMode: normalizeSubMode(d.family, d.subMode), layout: normalizeLayout(d.layout), foci: normalizeFoci(d.foci) };
}

export class TasteProfileManager {
  /**
   * @param {string} storageKey localStorage key (web app default)
   * @param {{load: () => object|null, save: (data: object) => void}|null} storage
   *   Optional persistence adapter (e.g. Figma clientStorage bridge). Defaults to localStorage.
   */
  constructor(storageKey = 'atom_pattern_taste_profile', storage = null) {
    this.storageKey = storageKey;
    this.storage = storage || {
      load: () => {
        const raw = localStorage.getItem(storageKey);
        return raw ? JSON.parse(raw) : null;
      },
      save: (data) => localStorage.setItem(storageKey, JSON.stringify(data))
    };
    this.nextCount = 0;
    this.recentHistory = [];
    this.savedDesigns = [];
    this.familyNudges = {};

    this.references = INITIAL_REFERENCES.slice();
    this.computeStatistics();
  }

  computeStatistics() {
    const corpus = [...this.references, ...this.savedDesigns];
    this.savedSet = new Set(this.savedDesigns);
    this.familyCounts = {};
    for (const f of ALL_FAMILIES) this.familyCounts[f] = 0;
    for (const item of corpus) {
      if (this.familyCounts[item.family] !== undefined) {
        this.familyCounts[item.family] += this.weightOf(item);
      }
    }

    // Saves per sub-style (the references don't name one)
    this.subModeCounts = {};
    for (const d of this.savedDesigns) {
      const k = `${d.family}/${normalizeSubMode(d.family, d.subMode)}`;
      this.subModeCounts[k] = (this.subModeCounts[k] || 0) + 1;
    }

    this.familyWeights = {};
    const totalCount = corpus.reduce((sum, item) => sum + this.weightOf(item), 0);
    for (const f of ALL_FAMILIES) {
      const nudge = this.familyNudges[f] || 0;
      const rawWeight = (this.familyCounts[f] + 1) / (totalCount + ALL_FAMILIES.length);
      this.familyWeights[f] = Math.max(0.02, rawWeight + nudge);
    }

    this.sliderStats = {};
    const texture = { mean: 0.0, stdDev: 0.0 };
    for (const key of SLIDER_KEYS) {
      this.sliderStats[key] = ZERO_DEFAULT_TEXTURE_KEYS.has(key)
        ? texture
        : this.weightedStats(corpus, key, key === 'strokeWeight' ? 1.4 : 0.5, 0.12);
    }

    this.familySliderStats = {};
    for (const f of ALL_FAMILIES) {
      const famItems = corpus.filter(item => item.family === f);
      this.familySliderStats[f] = {};
      for (const key of SLIDER_KEYS) {
        this.familySliderStats[f][key] = ZERO_DEFAULT_TEXTURE_KEYS.has(key) || famItems.length === 0
          ? this.sliderStats[key]
          : this.weightedStats(famItems, key, this.sliderStats[key].mean, 0.14);
      }
    }

    this.checkboxProbs = {};
    for (const key of CHECKBOX_KEYS) {
      const trueCount = corpus.filter(item => !!item[key]).length;
      this.checkboxProbs[key] = Math.max(0.10, Math.min(0.90, trueCount / corpus.length));
    }
  }

  weightOf(item) {
    return this.savedSet.has(item) ? SAVE_WEIGHT : 1;
  }

  /** Mean and spread of `key` over `items`, saves counting more than references. */
  weightedStats(items, key, fallback, minStd) {
    let total = 0, mean = 0, variance = 0;
    for (const item of items) {
      const w = this.weightOf(item);
      total += w;
      mean += w * (item[key] ?? fallback);
    }
    mean /= total;
    for (const item of items) variance += this.weightOf(item) * Math.pow((item[key] ?? fallback) - mean, 2);
    return { mean, stdDev: Math.max(minStd, Math.sqrt(variance / total)) };
  }

  /** How far saves outweigh the moods: 0 with none, approaching 1 as they add up. */
  saveConfidence(family) {
    const n = this.savedDesigns.filter((d) => d.family === family).length;
    return n / (n + 6);
  }

  sampleSubMode(family, prng, learn) {
    const subModes = GENERATOR_FAMILIES[family]?.subModes || [];
    if (!subModes.length) return getDefaultSubMode(family);
    if (!learn) return prng.choice(subModes).id;
    const counts = subModes.map((s) => 1 + SAVE_WEIGHT * (this.subModeCounts[`${family}/${s.id}`] || 0));
    const total = counts.reduce((a, b) => a + b, 0);
    return prng.weightedChoice(subModes, counts.map((c) => SUBMODE_EXPLORE / subModes.length + (1 - SUBMODE_EXPLORE) * (c / total))).id;
  }

  /** A finish value learned from this family's saves, or null to leave it to the mood. */
  sampleSavedTexture(key, family, prng) {
    const saves = this.savedDesigns.filter((d) => d.family === family);
    if (!saves.length) return null;
    const used = saves.map((d) => d[key] || 0).filter((v) => v > 0.01);
    if (!prng.boolean(this.saveConfidence(family))) return null;
    if (!prng.boolean(used.length / saves.length)) return 0;
    const mean = used.reduce((a, b) => a + b, 0) / used.length;
    return parseFloat(Math.max(0, Math.min(1, prng.gaussian(mean, 0.08))).toFixed(2));
  }

  /**
   * Looks at a candidate before it is proposed. A clogged one is tried again with lighter lines
   * (unless the weight is locked); returns { ok, cells }.
   */
  inspect(family, seed, controls, locks) {
    const scene = generateScene(family, createPRNG(seed), controls);
    let look = inkMap(scene, controls);
    while (look.clogged > MAX_CLOGGED && !locks.strokeWeight && controls.strokeWeight > 0.8) {
      controls.strokeWeight = parseFloat(Math.max(0.8, controls.strokeWeight * 0.75).toFixed(2));
      look = inkMap(scene, controls);
    }
    const ok = look.coverage >= MIN_COVERAGE && look.clogged <= MAX_CLOGGED &&
      !this.recentHistory.slice(-LOOK_HISTORY).some((h) => h.cells && inkSimilarity(h.cells, look.cells) > MAX_SIMILARITY);
    return { ok, cells: look.cells };
  }

  saveDesign(design) {
    const toSave = {
      id: `fav-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: Date.now(),
      engine: design.engine ?? ENGINE_VERSION,
      family: design.family,
      subMode: normalizeSubMode(design.family, design.controls.subMode),
      seed: design.seed,
      complexity: design.controls.complexity,
      symmetry: design.controls.symmetry,
      focus: design.controls.focus,
      annotations: !!design.controls.annotations,
      roughness: design.controls.roughness ?? 0,
      lineBreaks: design.controls.lineBreaks ?? 0,
      strokeWeight: design.controls.strokeWeight ?? 1.4,
      weightVariation: design.controls.weightVariation ?? 0,
      overshoot: design.controls.overshoot ?? 0,
      layout: normalizeLayout(design.controls.layout),
      foci: normalizeFoci(design.controls.foci)
    };

    this.savedDesigns.push(toSave);
    this.computeStatistics();
    this.persistLocal();
    return toSave;
  }

  removeSavedDesign(id) {
    this.savedDesigns = this.savedDesigns.filter(d => d.id !== id);
    this.computeStatistics();
    this.persistLocal();
  }

  nudgeFamily(familyId, delta) {
    this.familyNudges[familyId] = (this.familyNudges[familyId] || 0) + delta;
    this.computeStatistics();
  }

  resetProfile() {
    this.savedDesigns = [];
    this.familyNudges = {};
    this.computeStatistics();
    this.persistLocal();
  }

  generateNext(locks = {}, currentDesign = {}, prng = createPRNG(Date.now())) {
    this.nextCount++;
    const isWildcard = prng.boolean(WILDCARD_CHANCE);
    // Weighted random mood, never the same one twice in a row
    const moodWeights = MOOD_PROFILES.map((m, i) => (m.name === this.lastMood ? 0 : MOOD_WEIGHTS[i]));
    const chosenMood = prng.weightedChoice(MOOD_PROFILES, moodWeights);
    if (!isWildcard) this.lastMood = chosenMood.name;
    const currentValues = currentDesign.controls || {};

    let chosenFamily = locks.family && currentDesign.family ? currentDesign.family : null;
    let chosenControls;
    let newSeed;
    let cells = null;
    // Several focal points take longer to draw, so they get fewer looks
    let looks = normalizeFoci(currentValues.foci) > 1 ? 2 : 5;

    for (let attempt = 0; attempt < 16; attempt++) {
      if (!locks.family || !currentDesign.family) {
        if (isWildcard) {
          chosenFamily = prng.choice(ALL_FAMILIES);
        } else {
          const weightsArray = ALL_FAMILIES.map(f => this.familyWeights[f]);
          chosenFamily = prng.weightedChoice(ALL_FAMILIES, weightsArray);
        }
      }

      chosenControls = isWildcard
        ? this.sampleWildcardControls(locks, currentValues, prng, chosenFamily)
        : this.sampleProfileControls(locks, currentValues, prng, chosenFamily, chosenMood);

      const lockedFamily = locks.family && currentDesign.family;
      if (!lockedFamily && this.isFamilyCoolingDown(chosenFamily)) continue;
      if (this.isTooCloseToRecent(chosenFamily, chosenControls)) continue;

      // Focal points are the user's choice: Next keeps the current count and never raises it
      chosenControls.foci = normalizeFoci(currentValues.foci);
      newSeed = prng.rangeInt(100000, 9999999);
      const look = this.inspect(chosenFamily, newSeed, chosenControls, locks);
      cells = look.cells;
      if (look.ok || --looks <= 0) break;
    }
    chosenControls.foci = normalizeFoci(currentValues.foci);
    newSeed = newSeed ?? prng.rangeInt(100000, 9999999);

    this.recentHistory.push({
      family: chosenFamily,
      controls: { ...chosenControls },
      seed: newSeed,
      cells
    });
    if (this.recentHistory.length > 20) this.recentHistory.shift();

    return {
      family: chosenFamily,
      seed: newSeed,
      controls: chosenControls,
      mood: isWildcard ? 'Wildcard' : chosenMood.name,
      isWildcard
    };
  }

  /** A family already used twice in the last five patterns sits out. */
  isFamilyCoolingDown(family) {
    const recent = this.recentHistory.slice(-FAMILY_COOLDOWN.window);
    return recent.filter(h => h.family === family).length >= FAMILY_COOLDOWN.max;
  }

  sampleLayout(locks, currentValues, prng, wildcard) {
    if (locks.layout && currentValues.layout !== undefined) return normalizeLayout(currentValues.layout);
    return prng.weightedChoice(LAYOUT_IDS, LAYOUT_WEIGHTS[wildcard ? 'wildcard' : 'normal']);
  }

  sampleProfileControls(locks, currentValues, prng, family, mood = null) {
    const controls = {};
    const moodShare = 0.65 * (1 - 0.6 * this.saveConfidence(family));
    const famStats = (family && this.familySliderStats && this.familySliderStats[family]) || this.sliderStats;

    for (const key of SLIDER_KEYS) {
      if (locks[key] && currentValues[key] !== undefined) {
        controls[key] = currentValues[key];
      } else if (ZERO_DEFAULT_TEXTURE_KEYS.has(key)) {
        // Texture comes from the mood (clean moods stay razor-sharp) until saves say otherwise
        const target = mood ? mood[key] || 0 : 0;
        const learned = this.sampleSavedTexture(key, family, prng);
        controls[key] = learned !== null ? learned : target > 0 ? parseFloat(Math.max(0, Math.min(1, prng.gaussian(target, 0.08))).toFixed(2)) : 0.0;
      } else {
        const stats = famStats[key] || this.sliderStats[key];
        const targetMean = mood ? mood[key] * moodShare + stats.mean * (1 - moodShare) : stats.mean;
        const spread = mood ? Math.max(0.08, stats.stdDev * 0.75) : stats.stdDev;
        let val = prng.gaussian(targetMean, spread);
        if (key === 'strokeWeight') {
          val = Math.max(0.6, Math.min(6.0, val));
        } else {
          val = Math.max(0, Math.min(1, val));
        }
        controls[key] = parseFloat(val.toFixed(2));
      }
    }

    for (const key of CHECKBOX_KEYS) {
      // Annotations (axes, crosshairs, labels) are the user's choice: Next keeps the checkbox as it is
      controls[key] = !!currentValues[key];
    }

    // Sub-mode sampling
    const famObj = GENERATOR_FAMILIES[family];
    if (locks.subMode && currentValues.subMode !== undefined) {
      controls.subMode = normalizeSubMode(family, currentValues.subMode);
    } else if (famObj && famObj.subModes.length > 0) {
      controls.subMode = this.sampleSubMode(family, prng, true);
    } else {
      controls.subMode = getDefaultSubMode(family);
    }
    controls.layout = this.sampleLayout(locks, currentValues, prng, false);

    return controls;
  }

  sampleWildcardControls(locks, currentValues, prng, family) {
    const controls = {};
    for (const key of SLIDER_KEYS) {
      if (locks[key] && currentValues[key] !== undefined) {
        controls[key] = currentValues[key];
      } else if (key === 'strokeWeight') {
        controls[key] = parseFloat(prng.range(0.7, 3.2).toFixed(2));
      } else if (ZERO_DEFAULT_TEXTURE_KEYS.has(key)) {
        // Wildcards may pick up texture: Reach often, the rest now and then
        const chance = { overshoot: 0.5, weightVariation: 0.35, roughness: 0.25, lineBreaks: 0.2 }[key];
        const max = { overshoot: 1, weightVariation: 0.6, roughness: 0.45, lineBreaks: 0.5 }[key];
        controls[key] = prng.boolean(chance) ? parseFloat(prng.range(0.15, max).toFixed(2)) : 0.0;
      } else {
        // The full range, extremes included
        controls[key] = parseFloat(prng.range(0, 1).toFixed(2));
      }
    }

    for (const key of CHECKBOX_KEYS) {
      // Annotations (axes, crosshairs, labels) are the user's choice: Next keeps the checkbox as it is
      controls[key] = !!currentValues[key];
    }

    const famObj = GENERATOR_FAMILIES[family];
    if (locks.subMode && currentValues.subMode !== undefined) {
      controls.subMode = normalizeSubMode(family, currentValues.subMode);
    } else if (famObj && famObj.subModes.length > 0) {
      controls.subMode = this.sampleSubMode(family, prng, false);
    } else {
      controls.subMode = getDefaultSubMode(family);
    }
    controls.layout = this.sampleLayout(locks, currentValues, prng, true);

    return controls;
  }

  isTooCloseToRecent(family, candidateControls) {
    const recentSameFamily = this.recentHistory.slice(-HISTORY_WINDOW).filter(h => h.family === family);
    for (const past of recentSameFamily) {
      if (past.controls.subMode !== candidateControls.subMode) continue;
      if ((past.controls.layout || 'single') !== (candidateControls.layout || 'single')) continue;
      let allWithin01 = true;
      for (const key of ['complexity', 'symmetry', 'focus', 'strokeWeight']) {
        if (Math.abs(candidateControls[key] - past.controls[key]) > 0.10) {
          allWithin01 = false;
          break;
        }
      }
      if (allWithin01) return true;
    }
    return false;
  }

  exportJSON() {
    return JSON.stringify({
      version: '2.0',
      exportedAt: new Date().toISOString(),
      savedCount: this.savedDesigns.length,
      familyWeights: this.familyWeights,
      sliderStats: this.sliderStats,
      savedDesigns: this.savedDesigns
    }, null, 2);
  }

  importJSON(jsonString) {
    try {
      const data = JSON.parse(jsonString);
      if (Array.isArray(data.savedDesigns)) {
        this.savedDesigns = data.savedDesigns.map(normalizeSavedDesign);
      }
      if (data.familyNudges) {
        this.familyNudges = data.familyNudges;
      }
      this.computeStatistics();
      this.persistLocal();
      return true;
    } catch (e) {
      console.error('Failed to import taste profile JSON:', e);
      return false;
    }
  }

  persistLocal() {
    try {
      this.storage.save({
        savedDesigns: this.savedDesigns,
        familyNudges: this.familyNudges
      });
    } catch (e) {
      // Ignore in non-browser/sandboxed environments
    }
  }

  loadLocal() {
    try {
      this.hydrate(this.storage.load());
    } catch (e) {
      // Ignore
    }
  }

  /** Restore saved designs & nudges from a persisted payload. */
  hydrate(parsed) {
    if (!parsed) return;
    if (Array.isArray(parsed.savedDesigns)) {
      this.savedDesigns = parsed.savedDesigns.map(normalizeSavedDesign);
    }
    if (parsed.familyNudges) {
      this.familyNudges = parsed.familyNudges;
    }
    this.computeStatistics();
  }
}
