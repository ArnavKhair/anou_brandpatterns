/**
 * Anou Pattern Generator — Figma plugin UI controller.
 *
 * Reuses the engine in src/ (generators, finish pipeline, SVG writer, taste profile).
 * Only controls that visibly change the current pattern are shown: composition
 * controls come from LIVE_CONTROLS per family/sub-style, finish controls always apply.
 * Saved and Pre-Selected preview their patterns in their own tab with the same preview
 * card as the Generator. Clicking any preview opens it full screen (Viewer), where another click
 * turns on a magnifier.
 *
 * History keeps the last 5 patterns. Back/Next and the page dots move through them; Next only
 * makes a new pattern from the newest one, and control changes edit the current slot in place.
 *
 * Patterns the current engine would draw differently show their original artwork (design.original)
 * until a control is changed; only then are they redrawn.
 *
 * Saved patterns are frozen: the finished SVG is stored when you press Save and shown from then
 * on, so later generator changes never alter them. They're grouped by save date and can be
 * copied (paste into Figma) or downloaded one at a time. SVGs dropped into figma-plugin/user-saved/
 * are bundled into the Saved tab at build time.
 */

import { createPRNG } from '../../../src/math.js';
import { ENGINE_VERSION, GENERATOR_FAMILIES, COMPOSITION_CONTROLS, LAYOUTS, drawsAsMade, generateScene, getLiveControls, getStepPoints, normalizeLayout, normalizeSubMode, normalizeFoci } from '../../../src/generators/index.js';
import { runFinishPipeline } from '../../../src/finish-pipeline.js';
import { writeSVG } from '../../../src/svg-writer.js';
import { TasteProfileManager } from '../../../src/taste-profile.js';
import { createStepBlocks, nearestStepIndex, snapControlsToSteps, stepValues } from '../../../src/step-blocks.js';
import PRESELECTED from 'virtual:preselected';
import USER_SAVED from 'virtual:usersaved';

import starIcon from './icons/star.svg';
import arrowLeftIcon from './icons/arrow-uturn-left.svg';
import arrowRightIcon from './icons/arrow-uturn-right.svg';
import xMarkIcon from './icons/x-mark.svg';
import copyIcon from './icons/document-duplicate.svg';
import downloadIcon from './icons/arrow-down-tray.svg';
import swatchLight from './icons/swatch-light.svg';
import swatchAmber from './icons/swatch-amber.svg';
import swatchDark from './icons/swatch-dark.svg';

/** Inline icons are injected many times, so their internal ids become classes. */
const inlineIcon = (svg) => svg
  .replace(/\sid="selection"/g, ' class="selection"')
  .replace(/\sid="[^"]*"/g, '');

const ICONS = {
  star: inlineIcon(starIcon),
  'arrow-uturn-left': inlineIcon(arrowLeftIcon),
  'arrow-uturn-right': inlineIcon(arrowRightIcon),
  'x-mark': inlineIcon(xMarkIcon),
  'document-duplicate': inlineIcon(copyIcon),
  'arrow-down-tray': inlineIcon(downloadIcon),
  'swatch-light': inlineIcon(swatchLight),
  'swatch-amber': inlineIcon(swatchAmber),
  'swatch-dark': inlineIcon(swatchDark)
};

/** Pattern colors per theme (Anou palette). `stroke` is also the inserted vector color. */
const THEMES = {
  light: { bg: '#F6F5F5', stroke: '#C7BDB6' },
  amber: { bg: '#B05215', stroke: '#6C2B00' },
  dark: { bg: '#3F3733', stroke: '#6C625B' }
};

/** Patterns kept for Back/Next and the page dots. */
const MAX_HISTORY = 5;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const PREVIEW_COLOR = 'currentColor';
const LENS_ZOOM = 3;
const DEFAULTS = { strokeWeight: 1.4, roughness: 0, lineBreaks: 0, weightVariation: 0, overshoot: 0 };
const CONTROL_LABELS = { complexity: 'Complexity', symmetry: 'Symmetry', focus: 'Focus', annotations: 'Annotations' };
const FINISH_TAGS = [
  ['weightVariation', 'Variation'],
  ['roughness', 'Rough'],
  ['lineBreaks', 'Breaks'],
  ['overshoot', 'Reach']
];

const post = (msg) => parent.postMessage({ pluginMessage: msg }, '*');

/** Recolor an arbitrary SVG's painted strokes/fills (anything not "none") to one color. */
function recolorSVG(svg, color) {
  return svg
    .replace(/(stroke|fill)="(?!none)[^"]*"/g, `$1="${color}"`)
    .replace(/(stroke|fill)\s*:\s*(?!none)[^;"]+/g, `$1:${color}`);
}

const stripMetadata = (svg) => svg.replace(/<metadata[^>]*\/>\s*/g, '').replace(/<metadata[\s\S]*?<\/metadata>\s*/g, '');

/** Save date as the folder name ("dec-2"), a readable label ("Dec 2") and a group key. */
function saveDate(ts) {
  const d = new Date(ts || Date.now());
  const mon = MONTHS[d.getMonth()];
  const label = `${mon[0].toUpperCase()}${mon.slice(1)} ${d.getDate()}`;
  return {
    folder: `${mon}-${d.getDate()}`,
    label: d.getFullYear() === new Date().getFullYear() ? label : `${label}, ${d.getFullYear()}`
  };
}

/** File-safe name for a download: "dec-2--Orbit Systems · Keplerian #1234.svg" */
const fileName = (folder, label) => `${folder}--${label.replace(/[\\/:*?"<>|]+/g, '-')}.svg`;

/** "Focus", "Symmetry and Focus", "Symmetry, Focus and Annotations" */
function listWords(words) {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The themed preview card used by every tab. Clicking it (or Enter) opens it full screen. */
class PreviewPane {
  constructor(el, viewer) {
    this.el = el;
    this.viewer = viewer;
    this.svg = '';
    this.art = el.querySelector('.preview-art');
    this.chip = el.querySelector('.preview-chip');
    el.addEventListener('click', () => this.open());
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      // The Generator uses Space for Next everywhere, so there only Enter opens
      if (e.key === ' ' && el.id === 'preview') return;
      e.preventDefault();
      this.open();
    });
  }

  open() {
    if (this.svg) this.viewer.open(this);
  }

  show(svg, chip = null) {
    this.svg = svg;
    this.art.innerHTML = svg;
    this.el.classList.toggle('has-art', !!svg);
    this.el.tabIndex = svg ? 0 : -1;
    this.el.setAttribute('aria-disabled', String(!svg));
    this.viewer.refresh(this);
    this.setChip(chip);
  }

  clear() {
    this.show('', null);
  }

  setChip(text) {
    this.chip.textContent = text || '';
    this.chip.classList.toggle('hidden', !text);
  }
}

/**
 * Full-screen preview: only the square, the pattern and an X, in a taller plugin window.
 * Clicking the pattern turns the magnifier on and off. Esc steps back: magnifier, then full screen.
 */
class Viewer {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = $('viewer');
    this.art = $('viewer-art');
    this.lens = $('viewer-lens');
    this.lensArt = this.lens.querySelector('.lens-art');
    this.app = document.querySelector('.app');
    this.pane = null;
    this.magnifying = false;
    /** Where the lens looks, as a share of the square. */
    this.at = { x: 0.5, y: 0.5 };

    $('viewer-close').addEventListener('click', () => this.close());
    this.art.addEventListener('click', (e) => {
      // A click from the keyboard has no position: start in the middle
      if (e.detail === 0) this.at = { x: 0.5, y: 0.5 };
      else this.point(e);
      this.magnify(!this.magnifying);
    });
    this.art.addEventListener('pointermove', (e) => {
      this.point(e);
      if (this.magnifying) this.placeLens(true);
    });
    this.art.addEventListener('pointerleave', () => this.lens.classList.add('hidden'));
  }

  get isOpen() {
    return !!this.pane;
  }

  open(pane) {
    if (this.isOpen) return;
    this.pane = pane;
    this.at = { x: 0.5, y: 0.5 };
    this.refresh(pane);
    this.el.classList.remove('hidden');
    this.app.inert = true;
    this.art.focus({ focusVisible: false });
  }

  close() {
    if (!this.isOpen) return;
    const { el } = this.pane;
    this.magnify(false);
    this.pane = null;
    this.el.classList.add('hidden');
    this.art.innerHTML = '';
    this.app.inert = false;
    el.focus({ focusVisible: false });
  }

  /** Esc: leaves the magnifier first, then full screen. */
  back() {
    if (this.magnifying) this.magnify(false);
    else this.close();
  }

  /** The pane's pattern changed (Next, Previous) while it is open. */
  refresh(pane) {
    if (!this.isOpen || pane !== this.pane) return;
    if (!pane.svg) {
      this.close();
      return;
    }
    this.art.innerHTML = pane.svg;
    if (this.magnifying) {
      this.lensArt.innerHTML = pane.svg;
      this.placeLens(!this.lens.classList.contains('hidden'));
    }
  }

  point(e) {
    const r = this.art.getBoundingClientRect();
    this.at = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  magnify(on) {
    this.magnifying = on;
    this.art.setAttribute('aria-pressed', String(on));
    this.lensArt.innerHTML = on ? this.pane.svg : '';
    this.placeLens(on);
  }

  /**
   * The lens is a second copy of the SVG whose viewBox is just the part under it, so the browser
   * draws only what shows, as sharp vectors.
   */
  placeLens(visible) {
    this.lens.classList.toggle('hidden', !visible);
    const source = this.art.querySelector('svg');
    const copy = this.lensArt.querySelector('svg');
    if (!visible || !source || !copy) return;
    const r = this.art.getBoundingClientRect();
    const x = this.at.x * r.width;
    const y = this.at.y * r.height;
    const size = this.lens.clientWidth;
    this.lens.style.transform = `translate(${r.left + x - this.lens.offsetWidth / 2}px, ${r.top + y - this.lens.offsetHeight / 2}px)`;

    // Window pixels to the SVG's own units, whatever its size and aspect
    const ctm = source.getScreenCTM();
    const at = new DOMPoint(r.left + x, r.top + y).matrixTransform(ctm.inverse());
    const w = size / LENS_ZOOM / ctm.a;
    const h = size / LENS_ZOOM / ctm.d;
    copy.setAttribute('preserveAspectRatio', 'none');
    copy.setAttribute('viewBox', `${at.x - w / 2} ${at.y - h / 2} ${w} ${h}`);

    // Near an edge, stop where the square stops (Reach draws past it)
    const edge = (room) => `${Math.max(0, size / 2 - room * LENS_ZOOM)}px`;
    this.lensArt.style.clipPath = `inset(${edge(y)} ${edge(r.width - x)} ${edge(r.height - y)} ${edge(x)})`;
  }
}

class PluginApp {
  constructor() {
    this.tasteProfile = new TasteProfileManager('atom_taste_profile', {
      load: () => null,
      save: (data) => post({ type: 'save-profile', data })
    });

    this.history = [];
    this.historyIndex = -1;
    /** Frozen SVGs of saved patterns: { [savedId]: { svg, savedAt } } */
    this.snapshots = {};
    this.currentDesign = null;
    this.currentScene = null;
    this.theme = 'light';
    this.knockoutTimer = null;
    this.editingSelection = false;
    /** A swatch was clicked since the canvas pattern was selected: Replace uses it. */
    this.pickedTheme = false;
    this.started = false;
    this.activeTab = 'generator';

    this.initDOM();
    this.injectIcons();
    this.buildSliders();
    this.bindEvents();
    this.setTheme('light');
    this.renderSaved();
    this.renderPreselected();
  }

  // ---------- Setup ----------

  initDOM() {
    this.viewer = new Viewer();
    const $ = (id) => document.getElementById(id);
    const library = (id) => {
      const panel = $(id);
      return {
        panel,
        grid: panel.querySelector('[data-role="grid"]'),
        empty: panel.querySelector('[data-role="empty"]'),
        insertBtn: panel.querySelector('[data-role="insert"]'),
        copyBtn: panel.querySelector('[data-role="copy"]'),
        downloadBtn: panel.querySelector('[data-role="download"]'),
        pane: new PreviewPane(panel.querySelector('.preview.front'), this.viewer),
        selected: null
      };
    };

    this.dom = {
      app: document.querySelector('.app'),
      tabs: document.querySelectorAll('.tab'),
      panels: { generator: $('panel-generator'), saved: $('panel-saved'), preselected: $('panel-preselected') },
      savedCount: $('saved-count'),

      name: $('pattern-name'),
      seedLabel: $('seed-label'),
      tags: $('tags'),
      saveBtn: $('save-btn'),
      saveLabel: $('save-label'),
      swatches: document.querySelectorAll('.swatch'),
      annotationsRow: $('annotations-row'),
      annotationsCheck: $('annotations-check'),
      unusedNote: $('unused-note'),

      behind: [$('behind-1'), $('behind-2')],
      insertBtn: $('insert-btn'),
      insertNewBtn: $('insert-new-btn'),
      backBtn: $('back-btn'),
      nextBtn: $('next-btn'),
      dots: $('page-dots'),

      resetProfileBtn: $('reset-profile-btn'),
      resetConfirm: $('reset-confirm'),
      resetQuestion: $('reset-question'),
      resetYesBtn: $('reset-yes-btn'),
      resetNoBtn: $('reset-no-btn')
    };
    this.pane = new PreviewPane($('preview'), this.viewer);
    this.saved = library('panel-saved');
    this.preselected = library('panel-preselected');
  }

  injectIcons() {
    document.querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = ICONS[el.dataset.icon] || '';
    });
  }

  /** Controls are rows of clickable blocks (src/step-blocks.js), not sliders. */
  buildSliders() {
    this.sliders = {};
    document.querySelectorAll('.slider').forEach((host) => {
      const { key, label, unit = '', rebuild, hint = '' } = host.dataset;
      const labelId = `label-${key}`;
      host.innerHTML = `
        <div class="slider-row">
          <span class="lbl" id="${labelId}"${hint ? ` title="${hint}"` : ''}>${label}</span>
          <div class="steps-host"></div>
          <span class="val"></span>
        </div>`;
      const valEl = host.querySelector('.val');
      const ctl = createStepBlocks(host.querySelector('.steps-host'), {
        key,
        label,
        labelledBy: labelId,
        hint,
        // Stroke weight shows its px value; 0–1 controls show the block number
        format: (i, v) => (unit ? `${v}${unit}` : `${i + 1}`),
        onChange: (value, { final, changed, text }) => {
          if (changed) {
            valEl.textContent = text;
            this.currentDesign.controls[key] = value;
            this.releaseOriginal();
            this.commitToHistory();
            if (rebuild || !this.currentScene) this.rebuildScene({ skipKnockout: true });
            else this.render({ skipKnockout: true });
            this.renderTags();
            this.syncSaveButton();
          }
          if (final) this.flushKnockout();
          else this.scheduleKnockoutFlush();
        }
      });
      this.sliders[key] = { host, ctl, valEl };
    });
  }

  bindEvents() {
    const d = this.dom;
    const tabs = [...d.tabs];
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => this.showTab(tab.dataset.tab));
      tab.addEventListener('keydown', (e) => {
        const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        const next = tabs[(to + tabs.length) % tabs.length];
        next.focus();
        this.showTab(next.dataset.tab);
      });
    });

    d.nextBtn.addEventListener('click', () => this.next());
    d.backBtn.addEventListener('click', () => this.back());
    d.saveBtn.addEventListener('click', () => this.toggleSave());
    d.insertBtn.addEventListener('click', () => this.insertDesign(this.currentDesign, this.editingSelection ? 'replace' : 'insert'));
    d.insertNewBtn.addEventListener('click', () => this.insertDesign(this.currentDesign, 'insert'));
    this.saved.insertBtn.addEventListener('click', () => this.insertSelectedSaved());
    this.saved.copyBtn.addEventListener('click', () => this.copySaved(this.saved.selected));
    this.saved.downloadBtn.addEventListener('click', () => this.downloadSaved(this.saved.selected));
    this.preselected.insertBtn.addEventListener('click', () => this.insertSelectedPreset());

    d.swatches.forEach((sw) => sw.addEventListener('click', () => {
      this.pickedTheme = true;
      this.setTheme(sw.dataset.theme);
    }));

    d.annotationsCheck.addEventListener('change', () => {
      this.currentDesign.controls.annotations = d.annotationsCheck.checked;
      this.releaseOriginal();
      this.commitToHistory();
      this.rebuildScene();
      this.renderTags();
      this.syncSaveButton();
    });

    // Asked in the panel: plugin windows can block the browser's own confirm()
    d.resetProfileBtn.addEventListener('click', () => this.askReset(true));
    d.resetNoBtn.addEventListener('click', () => {
      this.askReset(false);
      d.resetProfileBtn.focus();
    });
    d.resetYesBtn.addEventListener('click', () => {
      this.tasteProfile.resetProfile();
      this.snapshots = {};
      post({ type: 'clear-snapshots' });
      this.renderSaved();
      this.syncSaveButton();
      post({ type: 'notify', message: 'Taste profile reset' });
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.viewer.isOpen) {
        e.preventDefault();
        this.viewer.back();
        return;
      }
      if (this.activeTab !== 'generator' || e.metaKey || e.ctrlKey || e.altKey) return;
      // Shortcuts keep working after a button is clicked (Enter still presses a focused button).
      // A focused checkbox keeps Space, its only key.
      if (e.target.tagName === 'INPUT' && e.key === ' ') return;
      if (e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.back();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        this.toggleSave();
      }
    });

    window.addEventListener('message', (event) => {
      const msg = event.data && event.data.pluginMessage;
      if (msg) this.onPluginMessage(msg);
    });
  }

  /** Swaps the reset button for a question, or back. */
  askReset(asking) {
    const d = this.dom;
    const own = this.tasteProfile.savedDesigns.length;
    d.resetQuestion.textContent = `Remove ${own === 1 ? 'your saved pattern' : `all ${own} saved patterns`}? Download any you want to keep first.`;
    d.resetConfirm.classList.toggle('hidden', !asking);
    d.resetProfileBtn.classList.toggle('hidden', asking || own === 0);
    if (asking) d.resetNoBtn.focus();
  }

  showTab(name) {
    this.activeTab = name;
    this.dom.tabs.forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', String(on));
    });
    for (const [key, panel] of Object.entries(this.dom.panels)) panel.classList.toggle('hidden', key !== name);

    // Library tabs open with something in the preview
    if (name === 'saved' && !this.saved.selected) {
      const newest = this.savedEntries()[0];
      if (newest) this.selectSaved(newest.id);
    } else if (name === 'preselected' && this.preselected.selected === null && PRESELECTED.length) {
      this.selectPreset(0);
    }
  }

  setTheme(theme) {
    if (!THEMES[theme]) return;
    this.theme = theme;
    this.dom.app.dataset.theme = theme;
    this.viewer.el.dataset.theme = theme;
    this.dom.swatches.forEach((sw) => {
      const on = sw.dataset.theme === theme;
      sw.classList.toggle('active', on);
      sw.setAttribute('aria-checked', String(on));
    });
  }

  // ---------- Messages from code.js ----------

  onPluginMessage(msg) {
    if (msg.type === 'init-profile') {
      this.tasteProfile.hydrate(msg.data);
      this.snapshots = msg.snapshots || {};
      this.backfillSnapshots();
      this.renderSaved();
      this.start();
    } else if (msg.type === 'selection-atom') {
      this.start();
      // Just inserted from Saved: stay there, with the Generator as it was
      if (msg.own && this.activeTab !== 'generator') {
        this.setEditing(false);
        return;
      }
      this.loadFromSelection(msg.state, msg.original);
    } else if (msg.type === 'selection-none') {
      this.setEditing(false);
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.next();
  }

  loadFromSelection(state, original = null) {
    if (!state || !state.family) return;
    const family = GENERATOR_FAMILIES[state.family] ? state.family : 'rosettes';
    const design = this.cleanDesign({ family, seed: state.seed, controls: state.controls || {}, engine: state.engine });
    this.viewer.close();
    this.pickedTheme = false;
    if (original && design.engine !== ENGINE_VERSION) design.original = recolorSVG(original, PREVIEW_COLOR);
    else design.engine = ENGINE_VERSION;
    if (state.theme) this.setTheme(state.theme);
    const cur = this.currentDesign;
    if (!cur || JSON.stringify(cur) !== JSON.stringify(design)) {
      this.pushHistory(design);
      this.loadDesign(design);
    }
    this.setEditing(true);
    this.showTab('generator');
  }

  /** Keeps only controls that still exist (drops depthTilt / framing from older patterns). */
  cleanDesign({ family, seed, controls, engine }) {
    return {
      family,
      seed,
      // Older patterns that still draw the same count as current
      engine: drawsAsMade(engine, controls) ? ENGINE_VERSION : engine || 1,
      controls: {
        subMode: normalizeSubMode(family, controls.subMode),
        complexity: controls.complexity ?? 0.5,
        symmetry: controls.symmetry ?? 0.5,
        focus: controls.focus ?? 0.5,
        annotations: !!controls.annotations,
        strokeWeight: controls.strokeWeight ?? DEFAULTS.strokeWeight,
        weightVariation: controls.weightVariation ?? 0,
        roughness: controls.roughness ?? 0,
        lineBreaks: controls.lineBreaks ?? 0,
        overshoot: controls.overshoot ?? 0,
        layout: normalizeLayout(controls.layout),
        foci: normalizeFoci(controls.foci)
      }
    };
  }

  setEditing(on) {
    this.editingSelection = on;
    this.dom.insertBtn.textContent = on ? 'Replace selected' : 'Insert';
    this.dom.insertNewBtn.classList.toggle('hidden', !on);
    this.syncOriginal();
  }

  /** Older artwork stays as it was drawn, and can't be replaced by a redraw, until a control changes. */
  syncOriginal() {
    const original = !!this.currentDesign?.original;
    const btn = this.dom.insertBtn;
    btn.disabled = this.editingSelection && original;
    btn.title = btn.disabled
      ? 'This is the original artwork from an earlier version. Change a control to redraw it.'
      : 'Put this pattern on the canvas, fitted to the selected frame';
    this.pane.setChip(original ? 'Original artwork' : this.editingSelection ? 'Editing selection' : null);
  }

  /** The user changed something: from here on the pattern is drawn by the current engine. */
  releaseOriginal() {
    this.currentDesign.engine = ENGINE_VERSION;
    if (!this.currentDesign.original) return;
    delete this.currentDesign.original;
    this.currentScene = null;
    this.syncOriginal();
  }

  // ---------- History ----------

  /** Adds a pattern after the newest one (the oldest drops off past MAX_HISTORY) and selects it. */
  pushHistory(design) {
    this.history.push(design);
    while (this.history.length > MAX_HISTORY) this.history.shift();
    this.historyIndex = this.history.length - 1;
  }

  /** Control changes edit the current slot, so they survive moving through history. */
  commitToHistory() {
    if (this.currentDesign && this.history[this.historyIndex]) {
      this.history[this.historyIndex] = JSON.parse(JSON.stringify(this.currentDesign));
      this.renderDots();
    }
  }

  goTo(index) {
    if (index < 0 || index >= this.history.length || index === this.historyIndex) return;
    this.historyIndex = index;
    this.loadDesign(this.history[index]);
  }

  next() {
    // Moving forward through history comes first; only the newest slot makes a new pattern
    if (this.historyIndex < this.history.length - 1) {
      this.goTo(this.historyIndex + 1);
      return;
    }
    // No locks: they only affected the next pattern, not the current preview.
    const r = this.tasteProfile.generateNext({}, this.currentDesign || {});
    const design = this.cleanDesign({ family: r.family, seed: r.seed, controls: r.controls, engine: ENGINE_VERSION });
    snapControlsToSteps(design.controls);
    this.pushHistory(design);
    this.loadDesign(design);
  }

  back() {
    this.goTo(this.historyIndex - 1);
  }

  /** iOS-style page dots, one per pattern in history. */
  renderDots() {
    const host = this.dom.dots;
    host.innerHTML = '';
    if (this.history.length < 2) return;
    this.history.forEach((design, i) => {
      const on = i === this.historyIndex;
      const dot = document.createElement('button');
      dot.className = `page-dot${on ? ' active' : ''}`;
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-selected', String(on));
      dot.setAttribute('aria-label', `Pattern ${i + 1} of ${this.history.length}: ${this.patternLabel(design)}`);
      dot.title = this.patternLabel(design);
      dot.addEventListener('click', () => this.goTo(i));
      host.appendChild(dot);
    });
  }

  loadDesign(design) {
    if (!design) return;
    this.currentDesign = JSON.parse(JSON.stringify(design));
    this.syncControlsToUI();
    if (this.currentDesign.original) {
      clearTimeout(this.knockoutTimer);
      this.currentScene = null;
      this.pane.show(this.currentDesign.original);
    } else {
      this.rebuildScene();
    }
    this.syncOriginal();
    this.renderTags();
    this.renderStack();
    this.renderDots();
    this.syncSaveButton();
    this.dom.backBtn.disabled = this.historyIndex <= 0;
  }

  // ---------- UI sync ----------

  familyLabel(design) {
    return GENERATOR_FAMILIES[design.family]?.name || design.family;
  }

  subModeLabel(design) {
    const fam = GENERATOR_FAMILIES[design.family];
    return fam?.subModes.find((s) => s.id === design.controls.subMode)?.label || null;
  }

  patternLabel(design) {
    const sub = this.subModeLabel(design);
    return `${this.familyLabel(design)}${sub ? ` · ${sub}` : ''} #${design.seed}`;
  }

  syncControlsToUI() {
    const c = this.currentDesign.controls;
    const live = getLiveControls(this.currentDesign.family, c.subMode);
    this.dom.name.textContent = this.familyLabel(this.currentDesign);
    this.dom.name.title = this.dom.name.textContent;
    this.dom.seedLabel.textContent = `#${this.currentDesign.seed}`;

    for (const [key, s] of Object.entries(this.sliders)) {
      const v = c[key] ?? DEFAULTS[key] ?? 0;
      s.valEl.textContent = s.ctl.setValue(v);
      // Only per-family composition controls hide; Focal points works on every family
      if (COMPOSITION_CONTROLS.includes(key)) s.host.classList.toggle('hidden', !live.includes(key));
      this.renderStepTicks(key, s);
    }
    this.dom.annotationsRow.classList.toggle('hidden', !live.includes('annotations'));
    this.dom.annotationsCheck.checked = !!c.annotations;

    // Hidden composition controls leave their space reserved; say why it's empty.
    const unused = COMPOSITION_CONTROLS.filter((k) => !live.includes(k)).map((k) => CONTROL_LABELS[k]);
    this.dom.unusedNote.textContent = unused.length
      ? `${listWords(unused)} ${unused.length === 1 ? "doesn't" : "don't"} change this pattern.`
      : '';
  }

  /** Marks the gap between two blocks where the pattern switches structure (e.g. square → hex). */
  renderStepTicks(key, s) {
    s.ctl.setSwitches(getStepPoints(this.currentDesign.family, this.currentDesign.controls.subMode)[key] || []);
  }

  renderTags() {
    const c = this.currentDesign.controls;
    const tags = [];
    const sub = this.subModeLabel(this.currentDesign);
    if (sub) tags.push({ text: sub });
    const foci = normalizeFoci(c.foci);
    if (foci > 1) tags.push({ text: `${foci} focal points` });
    const layout = LAYOUTS.find((l) => l.id === normalizeLayout(c.layout));
    // With several focal points only the Ruled layout still applies
    if (layout && layout.id !== 'single' && (foci === 1 || layout.id === 'rules')) tags.push({ text: layout.label });
    if (c.annotations && getLiveControls(this.currentDesign.family, c.subMode).includes('annotations')) {
      tags.push({ text: 'Annotations' });
    }
    for (const [key, label] of FINISH_TAGS) {
      if ((c[key] ?? 0) > 0) {
        tags.push({ text: `${label} ${nearestStepIndex(stepValues(key), c[key]) + 1}` });
      }
    }
    if (tags.length <= 1) tags.push({ text: 'Clean finish', muted: true });

    const list = this.dom.tags;
    list.innerHTML = '';
    const items = tags.map((t) => {
      const li = document.createElement('li');
      li.className = `tag${t.muted ? ' muted' : ''}`;
      li.textContent = t.text;
      list.appendChild(li);
      return li;
    });
    // One fixed-height row: fold tags that don't fit into "+N" (full list in its tooltip)
    if (list.scrollWidth > list.clientWidth) {
      const more = document.createElement('li');
      more.className = 'tag more';
      list.appendChild(more);
      let hidden = 0;
      for (let i = items.length - 1; i > 0 && list.scrollWidth > list.clientWidth; i--) {
        items[i].remove();
        hidden++;
        more.textContent = `+${hidden}`;
      }
      more.title = tags.slice(items.length - hidden).map((t) => t.text).join(', ');
    }
  }

  // ---------- Saving ----------

  /** The saved entry that matches the current design exactly, if any. */
  matchingSave() {
    const d = this.currentDesign;
    if (!d) return null;
    const keys = ['complexity', 'symmetry', 'focus', 'strokeWeight', 'weightVariation', 'roughness', 'lineBreaks', 'overshoot'];
    return this.tasteProfile.savedDesigns.find((f) =>
      f.family === d.family && f.seed === d.seed && (drawsAsMade(f.engine, f) ? ENGINE_VERSION : f.engine || 1) === (d.engine || 1) &&
      normalizeSubMode(f.family, f.subMode) === d.controls.subMode &&
      normalizeLayout(f.layout) === normalizeLayout(d.controls.layout) &&
      normalizeFoci(f.foci) === normalizeFoci(d.controls.foci) &&
      !!f.annotations === !!d.controls.annotations &&
      keys.every((k) => Math.abs((f[k] ?? DEFAULTS[k] ?? 0) - (d.controls[k] ?? DEFAULTS[k] ?? 0)) < 1e-6)
    ) || null;
  }

  syncSaveButton() {
    const saved = !!this.matchingSave();
    this.dom.saveLabel.textContent = saved ? 'Saved' : 'Save';
    this.dom.saveBtn.classList.toggle('is-on', saved);
    this.dom.saveBtn.setAttribute('aria-pressed', String(saved));
    this.dom.saveBtn.title = saved ? 'Remove from Saved (S)' : 'Save this pattern and teach Next your taste (S)';
  }

  toggleSave() {
    if (!this.currentDesign) return;
    const existing = this.matchingSave();
    if (existing) {
      this.removeSaved(existing.id);
    } else {
      const saved = this.tasteProfile.saveDesign(this.currentDesign);
      this.storeSnapshot(saved.id, this.designSVG(this.currentDesign, { full: true }), saved.timestamp);
      post({ type: 'notify', message: 'Saved. Next will lean toward patterns like this.' });
      this.renderSaved();
    }
    this.syncSaveButton();
  }

  // ---------- Rendering ----------

  rebuildScene(options = {}) {
    this.currentScene = generateScene(
      this.currentDesign.family,
      createPRNG(this.currentDesign.seed),
      this.currentDesign.controls
    );
    this.render(options);
  }

  scheduleKnockoutFlush() {
    clearTimeout(this.knockoutTimer);
    this.knockoutTimer = setTimeout(() => this.flushKnockout(), 60);
  }

  flushKnockout() {
    clearTimeout(this.knockoutTimer);
    this.knockoutTimer = null;
    this.render({ skipKnockout: false });
  }

  render(options = {}) {
    if (!this.currentScene) return;
    const rendered = runFinishPipeline(this.currentScene, this.currentDesign.controls, options);
    this.pane.show(writeSVG(rendered, { strokeColor: PREVIEW_COLOR, fillColor: PREVIEW_COLOR }), this.pane.chip.textContent || null);
  }

  /** Preview SVG for a design. Knockouts are skipped for small thumbnails. */
  designSVG(design, { full = false } = {}) {
    if (design.original) return design.original;
    try {
      const scene = generateScene(design.family, createPRNG(design.seed), design.controls);
      const rendered = runFinishPipeline(scene, design.controls, { skipKnockout: !full });
      return writeSVG(rendered, { strokeColor: PREVIEW_COLOR, fillColor: PREVIEW_COLOR });
    } catch (e) {
      return '';
    }
  }

  /** The two previous patterns peek out behind the preview. */
  renderStack() {
    this.dom.behind.forEach((el, i) => {
      const design = this.history[this.historyIndex - 1 - i];
      el.innerHTML = design ? this.designSVG(design) : '';
    });
  }

  // ---------- Canvas ----------

  /** The finished SVG in the theme's stroke color, with the figure's size for fitting it to a frame. */
  exportPattern(design) {
    if (design.original) return { svg: recolorSVG(design.original, THEMES[this.theme].stroke), original: true };
    const scene = generateScene(design.family, createPRNG(design.seed), design.controls);
    const rendered = runFinishPipeline(scene, design.controls, { skipKnockout: false });
    const color = THEMES[this.theme].stroke;
    return { svg: writeSVG(rendered, { strokeColor: color, fillColor: color }), figure: this.figureSize(scene) };
  }

  figureSize(scene) {
    const b = scene.coreBounds;
    return { width: b.maxX - b.minX, height: b.maxY - b.minY };
  }

  insertDesign(design, type = 'insert') {
    if (!design) return;
    post({
      type,
      recolor: this.pickedTheme,
      ...this.exportPattern(design),
      name: `Anou / ${this.patternLabel(design)}`,
      state: { family: design.family, seed: design.seed, controls: design.controls, theme: this.theme, engine: design.engine }
    });
  }

  // ---------- Saved tab ----------

  makeCard(svg, label, onSelect) {
    const card = document.createElement('div');
    card.className = 'card';
    card.tabIndex = 0;
    card.title = label;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', `Preview ${label}`);
    card.innerHTML = svg;
    card.addEventListener('click', onSelect);
    card.addEventListener('keydown', (e) => {
      if (e.target === card && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onSelect();
      }
    });
    return card;
  }

  /** Stores a saved pattern's finished SVG (in currentColor) so it never changes again. */
  storeSnapshot(id, svg, savedAt) {
    const snap = { svg: stripMetadata(svg), savedAt: savedAt || Date.now() };
    this.snapshots[id] = snap;
    post({ type: 'save-snapshot', id, ...snap });
  }

  /** Saves made before snapshots existed are frozen once, with today's generators. */
  backfillSnapshots() {
    for (const fav of this.tasteProfile.savedDesigns) {
      if (this.snapshots[fav.id]) continue;
      const design = this.cleanDesign({ family: fav.family, seed: fav.seed, controls: fav, engine: fav.engine });
      const svg = this.designSVG(design, { full: true });
      if (svg) this.storeSnapshot(fav.id, svg, fav.timestamp);
    }
  }

  /**
   * Everything in the Saved tab, newest first: this person's saves (frozen snapshots, removable)
   * then SVGs bundled from figma-plugin/user-saved/ (read-only).
   */
  savedEntries() {
    const entries = this.tasteProfile.savedDesigns.slice().reverse().map((fav) => {
      const design = this.cleanDesign({ family: fav.family, seed: fav.seed, controls: fav, engine: fav.engine });
      const snap = this.snapshots[fav.id];
      const savedAt = snap?.savedAt || fav.timestamp || Date.now();
      const date = saveDate(savedAt);
      const label = this.patternLabel(design);
      return {
        id: fav.id,
        local: true,
        design,
        label,
        // Outside Figma (no storage) there may be no snapshot yet: render it
        svg: snap?.svg || this.designSVG(design, { full: true }),
        folder: date.folder,
        group: date.label,
        time: savedAt,
        file: fileName(date.folder, label)
      };
    });
    const localFiles = new Set(entries.map((e) => e.file.toLowerCase()));
    USER_SAVED.forEach((item, i) => {
      const file = fileName(item.date, item.name);
      if (localFiles.has(file.toLowerCase())) return;
      entries.push({
        id: `bundled-${i}`,
        local: false,
        design: null,
        label: item.name,
        svg: recolorSVG(item.svg, PREVIEW_COLOR),
        folder: item.date,
        group: item.label,
        time: item.mtime,
        file
      });
    });
    return entries.sort((a, b) => b.time - a.time);
  }

  savedEntry(id) {
    return this.savedEntries().find((e) => e.id === id) || null;
  }

  /** A small icon button on a card that doesn't also select the card. */
  cardTool(icon, title, onClick) {
    const btn = document.createElement('button');
    btn.className = 'card-del';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = `<span class="icon">${ICONS[icon]}</span>`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  renderSaved() {
    const entries = this.savedEntries();
    const lib = this.saved;
    const own = this.tasteProfile.savedDesigns.length;
    this.dom.savedCount.textContent = entries.length ? String(entries.length) : '';
    lib.empty.classList.toggle('hidden', entries.length > 0);
    this.askReset(false);
    lib.grid.innerHTML = '';

    // One section per save date, newest first
    const groups = new Map();
    for (const e of entries) {
      if (!groups.has(e.group)) groups.set(e.group, []);
      groups.get(e.group).push(e);
    }
    for (const [label, items] of groups) {
      const section = document.createElement('section');
      section.className = 'date-group';
      section.innerHTML = `<h3 class="group-head"><strong></strong><span></span></h3><div class="grid"></div>`;
      section.querySelector('strong').textContent = label;
      section.querySelector('span').textContent = `${items.length}`;
      const grid = section.querySelector('.grid');
      for (const e of items) {
        const card = this.makeCard(e.svg, e.label, () => this.selectSaved(e.id));
        card.dataset.id = e.id;
        const tools = document.createElement('div');
        tools.className = 'card-tools';
        tools.appendChild(this.cardTool('document-duplicate', `Copy ${e.label} as SVG`, () => this.copySaved(e.id)));
        tools.appendChild(this.cardTool('arrow-down-tray', `Download ${e.label}`, () => this.downloadSaved(e.id)));
        if (e.local) {
          tools.appendChild(this.cardTool('x-mark', `Remove ${e.label} from Saved`, () => {
            this.removeSaved(e.id);
            this.syncSaveButton();
          }));
        } else {
          const tag = document.createElement('span');
          tag.className = 'card-tag';
          tag.textContent = 'Shared';
          tag.title = 'From figma-plugin/user-saved/';
          card.appendChild(tag);
        }
        card.appendChild(tools);
        grid.appendChild(card);
      }
      lib.grid.appendChild(section);
    }

    if (lib.selected && !entries.some((e) => e.id === lib.selected)) lib.selected = null;
    if (lib.selected) this.selectSaved(lib.selected);
    else this.clearLibrary(lib);
  }

  selectSaved(id) {
    const entry = this.savedEntry(id);
    const lib = this.saved;
    if (!entry) return;
    lib.selected = id;
    lib.design = entry.design;
    lib.pane.show(entry.svg, entry.label);
    lib.insertBtn.disabled = false;
    lib.copyBtn.disabled = false;
    lib.downloadBtn.disabled = false;
    lib.grid.querySelectorAll('.card').forEach((c) => c.classList.toggle('selected', c.dataset.id === id));
  }

  removeSaved(id) {
    const lib = this.saved;
    if (lib.selected === id) {
      // Keep the preview filled: move to the neighbour of the removed card
      const ids = this.savedEntries().map((e) => e.id);
      const i = ids.indexOf(id);
      lib.selected = ids[i + 1] || ids[i - 1] || null;
    }
    this.tasteProfile.removeSavedDesign(id);
    delete this.snapshots[id];
    post({ type: 'delete-snapshot', id });
    this.renderSaved();
  }

  /** The frozen SVG in the current theme's stroke color. */
  themedSavedSVG(entry) {
    return recolorSVG(entry.svg, THEMES[this.theme].stroke);
  }

  insertSelectedSaved() {
    const entry = this.savedEntry(this.saved.selected);
    if (!entry) return;
    if (entry.local) {
      // The frozen artwork, with its settings attached so it can still be reopened in the Generator
      const d = entry.design;
      post({
        type: 'insert',
        svg: this.themedSavedSVG(entry),
        // Only this engine's own saves can be measured; older ones fit by their square, as before
        figure: d.engine === ENGINE_VERSION
          ? this.figureSize(generateScene(d.family, createPRNG(d.seed), d.controls))
          : null,
        name: `Anou / ${entry.label}`,
        state: { family: d.family, seed: d.seed, controls: d.controls, theme: this.theme, engine: d.engine }
      });
    } else {
      post({ type: 'insert-svg', svg: this.themedSavedSVG(entry), name: `Anou / ${entry.label}`, preset: entry.label });
    }
  }

  /** Copies the SVG as text: pasting it on a Figma canvas gives editable vectors. */
  copySaved(id) {
    const entry = this.savedEntry(id);
    if (!entry) return;
    const text = this.themedSavedSVG(entry);
    // execCommand first: the plugin iframe usually blocks the async Clipboard API
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    ta.remove();
    const done = (success) => post({
      type: 'notify',
      message: success ? 'SVG copied. Paste anywhere in Figma (⌘V).' : 'Couldn\'t copy. Use Download instead.'
    });
    if (ok) done(true);
    else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  }

  /** Downloads one pattern as "dec-2--Name.svg" (drop it into figma-plugin/user-saved/ to share it). */
  downloadSaved(id) {
    const entry = this.savedEntry(id);
    if (!entry) return;
    const svg = this.themedSavedSVG(entry);
    const blob = new Blob([svg.startsWith('<?xml') ? svg : `<?xml version="1.0" encoding="UTF-8"?>\n${svg}`], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = entry.file;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  clearLibrary(lib) {
    lib.pane.clear();
    lib.insertBtn.disabled = true;
    if (lib.copyBtn) lib.copyBtn.disabled = true;
    if (lib.downloadBtn) lib.downloadBtn.disabled = true;
    lib.design = null;
  }

  // ---------- Pre-Selected tab ----------

  renderPreselected() {
    const lib = this.preselected;
    lib.empty.classList.toggle('hidden', PRESELECTED.length > 0);
    lib.grid.innerHTML = '';
    PRESELECTED.forEach((item, i) => {
      const card = this.makeCard(recolorSVG(item.svg, PREVIEW_COLOR), item.name, () => this.selectPreset(i));
      card.dataset.index = String(i);
      lib.grid.appendChild(card);
    });
    this.clearLibrary(lib);
  }

  selectPreset(i) {
    const item = PRESELECTED[i];
    const lib = this.preselected;
    if (!item) return;
    lib.selected = i;
    lib.pane.show(recolorSVG(item.svg, PREVIEW_COLOR), item.name);
    lib.insertBtn.disabled = false;
    lib.grid.querySelectorAll('.card').forEach((c) => c.classList.toggle('selected', c.dataset.index === String(i)));
  }

  insertSelectedPreset() {
    const item = PRESELECTED[this.preselected.selected];
    if (!item) return;
    post({
      type: 'insert-svg',
      svg: recolorSVG(item.svg, THEMES[this.theme].stroke),
      name: `Anou / Pre-selected · ${item.name}`,
      preset: item.name
    });
  }
}

const app = new PluginApp();
// Fallback: start even if code.js never answers (e.g. opened outside Figma for debugging)
setTimeout(() => app.start(), 800);
