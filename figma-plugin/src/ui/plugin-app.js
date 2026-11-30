/**
 * Atom Pattern Generator — Figma plugin UI controller.
 *
 * A slim port of src/app.js for the plugin panel. It reuses the engine as is
 * (generators, finish pipeline, SVG writer, taste profile) and drops what the
 * web app needs only outside Figma (copy/download, preview themes, guides, debug badges,
 * JSON import/export, drag-and-drop restore, per-slider locks).
 */

import { createPRNG, normalizeFramingMode } from '../../../src/math.js';
import { GENERATOR_FAMILIES, generateScene, getDefaultSubMode, normalizeSubMode } from '../../../src/generators/index.js';
import { runFinishPipeline } from '../../../src/finish-pipeline.js';
import { writeSVG } from '../../../src/svg-writer.js';
import { TasteProfileManager } from '../../../src/taste-profile.js';

const MAX_HISTORY = 25;
const PREVIEW_COLOR = 'currentColor';

const post = (msg) => parent.postMessage({ pluginMessage: msg }, '*');

class PluginApp {
  constructor() {
    // Personal taste profile persisted through figma.clientStorage (via code.js)
    this.tasteProfile = new TasteProfileManager('atom_taste_profile', {
      load: () => null,
      save: (data) => post({ type: 'save-profile', data })
    });

    this.history = [];
    this.historyIndex = -1;
    // Only style-level locks: sliders always reroll on Next
    this.locks = { family: false, subMode: false, framingPreset: false };

    this.currentDesign = null;
    this.currentScene = null;
    this.knockoutTimer = null;
    this.editingSelection = false;
    this.started = false;

    this.initDOM();
    this.buildSliders();
    this.populateFamilySelect();
    this.bindEvents();
  }

  // ---------- Setup ----------

  initDOM() {
    const $ = (id) => document.getElementById(id);
    this.dom = {
      familySelect: $('family-select'),
      subModeWrap: $('submode-wrap'),
      subModePills: $('submode-pills'),
      framingPills: $('framing-pills'),
      lockButtons: document.querySelectorAll('.lock-btn'),
      menuBtn: $('menu-btn'),
      menu: $('menu'),
      resetProfileBtn: $('reset-profile-btn'),

      preview: $('preview-svg'),
      seedLabel: $('seed-label'),
      editingLabel: $('editing-label'),

      backBtn: $('back-btn'),
      forwardBtn: $('forward-btn'),
      pinBtn: $('pin-btn'),
      nextBtn: $('next-btn'),
      insertBtn: $('insert-btn'),
      insertNewBtn: $('insert-new-btn'),

      depthTiltCheck: $('depth-tilt-check'),
      annotationsCheck: $('annotations-check'),

      pinsGrid: $('pins-grid'),
      pinsCount: $('pins-count'),
      pinsEmpty: $('pins-empty')
    };
  }

  buildSliders() {
    this.sliders = {};
    document.querySelectorAll('.slider').forEach((host) => {
      const { key, min, max, step, label, unit = '', rebuild } = host.dataset;
      const id = `slider-${key}`;
      const decimals = parseFloat(step) >= 0.1 ? 1 : 2;
      host.innerHTML = `
        <div class="slider-row">
          <label for="${id}">${label}</label>
          <input type="range" id="${id}" min="${min}" max="${max}" step="${step}">
          <span class="val"></span>
        </div>`;
      const input = host.querySelector('input');
      const valEl = host.querySelector('.val');
      const fmt = (v) => `${v.toFixed(decimals)}${unit}`;
      this.sliders[key] = { input, valEl, fmt };

      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        valEl.textContent = fmt(v);
        this.currentDesign.controls[key] = v;
        if (rebuild) {
          this.rebuildScene({ skipKnockout: true });
        } else {
          this.render({ skipKnockout: true });
        }
        this.scheduleKnockoutFlush();
      });
      input.addEventListener('change', () => this.flushKnockout());
    });
  }

  populateFamilySelect() {
    for (const [id, fam] of Object.entries(GENERATOR_FAMILIES)) {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = fam.name;
      this.dom.familySelect.appendChild(opt);
    }
  }

  bindEvents() {
    const d = this.dom;
    d.nextBtn.addEventListener('click', () => this.next());
    d.backBtn.addEventListener('click', () => this.back());
    d.forwardBtn.addEventListener('click', () => this.forward());
    d.pinBtn.addEventListener('click', () => this.pin());
    d.insertBtn.addEventListener('click', () => this.sendToCanvas(this.editingSelection ? 'replace' : 'insert'));
    d.insertNewBtn.addEventListener('click', () => this.sendToCanvas('insert'));

    d.familySelect.addEventListener('change', () => {
      const famId = d.familySelect.value;
      this.currentDesign.family = famId;
      this.currentDesign.controls.subMode = getDefaultSubMode(famId);
      this.setLock('family', true); // picking a family by hand keeps it on Next
      this.syncControlsToUI();
      this.rebuildScene();
    });

    d.framingPills.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.currentDesign.controls.framingPreset = btn.dataset.framing;
        this.syncFramingPills();
        this.rebuildScene();
      });
    });

    d.lockButtons.forEach((btn) => {
      btn.addEventListener('click', () => this.setLock(btn.dataset.control, !this.locks[btn.dataset.control]));
    });

    d.depthTiltCheck.addEventListener('change', () => {
      this.currentDesign.controls.depthTilt = d.depthTiltCheck.checked;
      this.rebuildScene();
    });
    d.annotationsCheck.addEventListener('change', () => {
      this.currentDesign.controls.annotations = d.annotationsCheck.checked;
      this.rebuildScene();
    });

    d.menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      d.menu.classList.toggle('hidden');
    });
    document.addEventListener('click', () => d.menu.classList.add('hidden'));
    d.resetProfileBtn.addEventListener('click', () => {
      if (confirm('Reset your taste profile? This removes all pins.')) {
        this.tasteProfile.resetProfile();
        this.renderPins();
        post({ type: 'notify', message: 'Taste profile reset' });
      }
    });

    window.addEventListener('keydown', (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        this.next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.back();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        this.pin();
      }
    });

    window.addEventListener('message', (event) => {
      const msg = event.data && event.data.pluginMessage;
      if (msg) this.onPluginMessage(msg);
    });
  }

  // ---------- Messages from code.js ----------

  onPluginMessage(msg) {
    if (msg.type === 'init-profile') {
      this.tasteProfile.hydrate(msg.data);
      this.renderPins();
      this.start();
    } else if (msg.type === 'selection-atom') {
      this.start();
      this.loadFromSelection(msg.state);
    } else if (msg.type === 'selection-none') {
      this.setEditing(false);
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.next();
  }

  loadFromSelection(state) {
    if (!state || !state.family) return;
    const family = GENERATOR_FAMILIES[state.family] ? state.family : 'rosettes';
    const design = {
      family,
      seed: state.seed,
      controls: {
        ...state.controls,
        subMode: normalizeSubMode(family, state.controls?.subMode),
        framingPreset: normalizeFramingMode(state.controls?.framingPreset)
      }
    };
    const cur = this.currentDesign;
    const same = cur && JSON.stringify(cur) === JSON.stringify(design);
    if (!same) {
      this.pushHistory(design);
      this.loadDesign(design);
    }
    this.setEditing(true);
  }

  setEditing(on) {
    this.editingSelection = on;
    this.dom.insertBtn.textContent = on ? 'Replace selected' : 'Insert';
    this.dom.insertNewBtn.classList.toggle('hidden', !on);
    this.dom.editingLabel.classList.toggle('hidden', !on);
  }

  // ---------- Locks ----------

  setLock(control, on) {
    this.locks[control] = on;
    document.querySelectorAll(`.lock-btn[data-control="${control}"]`).forEach((btn) => {
      btn.classList.toggle('locked', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  // ---------- History ----------

  pushHistory(design) {
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    this.history.push(design);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.historyIndex = this.history.length - 1;
  }

  next() {
    const r = this.tasteProfile.generateNext(this.locks, this.currentDesign || {});
    const design = { family: r.family, seed: r.seed, controls: r.controls };
    this.pushHistory(design);
    this.loadDesign(design);
  }

  back() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      this.loadDesign(this.history[this.historyIndex]);
    }
  }

  forward() {
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      this.loadDesign(this.history[this.historyIndex]);
    }
  }

  loadDesign(design) {
    this.currentDesign = JSON.parse(JSON.stringify(design));
    this.syncControlsToUI();
    this.rebuildScene();
    this.dom.backBtn.disabled = this.historyIndex <= 0;
    this.dom.forwardBtn.disabled = this.historyIndex >= this.history.length - 1;
  }

  // ---------- UI sync ----------

  syncFramingPills() {
    const mode = normalizeFramingMode(this.currentDesign.controls.framingPreset);
    this.dom.framingPills.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.framing === mode);
    });
  }

  syncSubModePills() {
    const fam = GENERATOR_FAMILIES[this.currentDesign.family];
    const subModes = fam?.subModes || [];
    this.dom.subModePills.innerHTML = '';
    if (subModes.length === 0) {
      this.dom.subModeWrap.classList.add('hidden');
      return;
    }
    this.dom.subModeWrap.classList.remove('hidden');
    const active = normalizeSubMode(this.currentDesign.family, this.currentDesign.controls.subMode);
    this.currentDesign.controls.subMode = active;

    for (const sm of subModes) {
      const btn = document.createElement('button');
      btn.className = `seg-btn${sm.id === active ? ' active' : ''}`;
      btn.textContent = sm.label;
      btn.title = sm.label;
      btn.addEventListener('click', () => {
        this.currentDesign.controls.subMode = sm.id;
        this.syncSubModePills();
        this.rebuildScene();
      });
      this.dom.subModePills.appendChild(btn);
    }
  }

  syncControlsToUI() {
    const c = this.currentDesign.controls;
    const defaults = { strokeWeight: 1.4 };
    this.dom.familySelect.value = this.currentDesign.family;
    this.syncSubModePills();
    this.syncFramingPills();

    for (const [key, { input, valEl, fmt }] of Object.entries(this.sliders)) {
      const v = c[key] ?? defaults[key] ?? 0;
      input.value = v;
      valEl.textContent = fmt(v);
    }
    this.dom.depthTiltCheck.checked = !!c.depthTilt;
    this.dom.annotationsCheck.checked = !!c.annotations;
    this.dom.seedLabel.textContent = `#${this.currentDesign.seed}`;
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
    this.dom.preview.innerHTML = writeSVG(rendered, { strokeColor: PREVIEW_COLOR, fillColor: PREVIEW_COLOR });
  }

  /** Full-quality (knockouts on) black SVG for the canvas. */
  exportSVG(design) {
    const scene = generateScene(design.family, createPRNG(design.seed), design.controls);
    const rendered = runFinishPipeline(scene, design.controls, { skipKnockout: false });
    return writeSVG(rendered, { strokeColor: '#000000', fillColor: '#000000' });
  }

  layerName(design) {
    const fam = GENERATOR_FAMILIES[design.family];
    const sub = fam?.subModes.find((s) => s.id === design.controls.subMode);
    return `Atom / ${fam?.name || design.family}${sub ? ` · ${sub.label}` : ''} #${design.seed}`;
  }

  sendToCanvas(type) {
    if (!this.currentDesign) return;
    const design = this.currentDesign;
    post({
      type,
      svg: this.exportSVG(design),
      name: this.layerName(design),
      state: { family: design.family, seed: design.seed, controls: design.controls }
    });
  }

  // ---------- Pins ----------

  pin() {
    if (!this.currentDesign) return;
    this.tasteProfile.saveDesign(this.currentDesign);
    this.renderPins();
    post({ type: 'notify', message: '★ Pinned. Next will learn from it' });
  }

  pinToDesign(fav) {
    return {
      family: fav.family,
      seed: fav.seed,
      controls: {
        subMode: normalizeSubMode(fav.family, fav.subMode),
        framingPreset: normalizeFramingMode(fav.framingPreset),
        complexity: fav.complexity,
        symmetry: fav.symmetry,
        focus: fav.focus,
        depthTilt: fav.depthTilt,
        annotations: fav.annotations,
        roughness: fav.roughness ?? 0,
        lineBreaks: fav.lineBreaks ?? 0,
        strokeWeight: fav.strokeWeight ?? 1.4,
        weightVariation: fav.weightVariation ?? 0,
        overshoot: fav.overshoot ?? 0
      }
    };
  }

  renderPins() {
    const favs = this.tasteProfile.savedDesigns;
    this.dom.pinsCount.textContent = favs.length;
    this.dom.pinsEmpty.classList.toggle('hidden', favs.length > 0);
    this.dom.pinsGrid.innerHTML = '';

    favs.slice().reverse().forEach((fav) => {
      const design = this.pinToDesign(fav);
      const card = document.createElement('button');
      card.className = 'pin';
      card.title = this.layerName(design);
      try {
        const scene = generateScene(design.family, createPRNG(design.seed), design.controls);
        const rendered = runFinishPipeline(scene, design.controls, { skipKnockout: true });
        card.innerHTML = writeSVG(rendered, { strokeColor: PREVIEW_COLOR, fillColor: PREVIEW_COLOR });
      } catch (e) {
        card.textContent = `#${fav.seed}`;
      }
      const del = document.createElement('span');
      del.className = 'pin-del';
      del.title = 'Remove pin';
      del.textContent = '×';
      card.appendChild(del);

      card.addEventListener('click', (e) => {
        if (e.target === del) {
          this.tasteProfile.removeSavedDesign(fav.id);
          this.renderPins();
          return;
        }
        this.pushHistory(design);
        this.loadDesign(design);
      });
      this.dom.pinsGrid.appendChild(card);
    });
  }
}

const app = new PluginApp();
// Fallback: start even if code.js never answers (e.g. opened outside Figma for debugging)
setTimeout(() => app.start(), 800);
