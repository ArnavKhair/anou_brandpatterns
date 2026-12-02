/**
 * Taste Profile & Learning Loop Engine (Phase 1 Analytic Defaults)
 *
 * - Each Next picks a mood at random (weighted, never the same mood twice in a row). Most moods
 *   are clean (no texture); "Sparse Gesture" and "Dense Engraving" add Reach, weight variation
 *   and a little roughness.
 * - About 1 in 5 Nexts is a wildcard: any family, any slider value from 0 to 1, random texture.
 * - Repeats are avoided: no family more than twice in the last 5 patterns, and no design too
 *   close to one of the last 12 of the same sub-style.
 * - Supports subMode, family and layout locking.
 */

import { createPRNG } from './math.js';
import { INITIAL_REFERENCES } from './initial-references.js';
import { GENERATOR_FAMILIES, getDefaultSubMode, normalizeSubMode, normalizeLayout, normalizeFoci } from './generators/index.js';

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
    this.familyCounts = {};
    for (const f of ALL_FAMILIES) this.familyCounts[f] = 0;
    for (const item of corpus) {
      if (this.familyCounts[item.family] !== undefined) {
        this.familyCounts[item.family]++;
      }
    }

    this.familyWeights = {};
    const totalCount = corpus.length;
    for (const f of ALL_FAMILIES) {
      const nudge = this.familyNudges[f] || 0;
      const rawWeight = (this.familyCounts[f] + 1) / (totalCount + ALL_FAMILIES.length);
      this.familyWeights[f] = Math.max(0.02, rawWeight + nudge);
    }

    this.sliderStats = {};
    for (const key of SLIDER_KEYS) {
      const values = corpus.map(item => ZERO_DEFAULT_TEXTURE_KEYS.has(key) ? 0.0 : (item[key] ?? 0.5));
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / values.length;
      this.sliderStats[key] = { mean, stdDev: ZERO_DEFAULT_TEXTURE_KEYS.has(key) ? 0.0 : Math.max(0.12, Math.sqrt(variance)) };
    }

    this.familySliderStats = {};
    for (const f of ALL_FAMILIES) {
      const famItems = corpus.filter(item => item.family === f);
      this.familySliderStats[f] = {};
      for (const key of SLIDER_KEYS) {
        if (ZERO_DEFAULT_TEXTURE_KEYS.has(key)) {
          this.familySliderStats[f][key] = { mean: 0.0, stdDev: 0.0 };
        } else if (famItems.length === 0) {
          this.familySliderStats[f][key] = this.sliderStats[key];
        } else {
          const vals = famItems.map(item => item[key] ?? this.sliderStats[key].mean);
          const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
          const variance = vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / vals.length;
          this.familySliderStats[f][key] = { mean, stdDev: Math.max(0.14, Math.sqrt(variance)) };
        }
      }
    }

    this.checkboxProbs = {};
    for (const key of CHECKBOX_KEYS) {
      const trueCount = corpus.filter(item => !!item[key]).length;
      this.checkboxProbs[key] = Math.max(0.10, Math.min(0.90, trueCount / corpus.length));
    }
  }

  saveDesign(design) {
    const toSave = {
      id: `fav-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: Date.now(),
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

    for (let attempt = 0; attempt < 12; attempt++) {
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
      if (!this.isTooCloseToRecent(chosenFamily, chosenControls)) break;
    }

    // Focal points are the user's choice: Next keeps the current count and never raises it
    chosenControls.foci = normalizeFoci(currentValues.foci);

    const newSeed = prng.rangeInt(100000, 9999999);
    this.recentHistory.push({
      family: chosenFamily,
      controls: { ...chosenControls },
      seed: newSeed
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
    const famStats = (family && this.familySliderStats && this.familySliderStats[family]) || this.sliderStats;

    for (const key of SLIDER_KEYS) {
      if (locks[key] && currentValues[key] !== undefined) {
        controls[key] = currentValues[key];
      } else if (ZERO_DEFAULT_TEXTURE_KEYS.has(key)) {
        // Texture comes only from the mood: clean moods stay razor-sharp
        const target = mood ? mood[key] || 0 : 0;
        controls[key] = target > 0 ? parseFloat(Math.max(0, Math.min(1, prng.gaussian(target, 0.08))).toFixed(2)) : 0.0;
      } else {
        const stats = famStats[key] || this.sliderStats[key];
        const targetMean = mood ? (mood[key] * 0.65 + stats.mean * 0.35) : stats.mean;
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
      controls.subMode = prng.choice(famObj.subModes).id;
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
      controls.subMode = prng.choice(famObj.subModes).id;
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
