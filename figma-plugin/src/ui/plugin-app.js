/**
 * Anou Pattern Generator — Figma plugin UI controller.
 *
 * Reuses the engine in src/ (generators, finish pipeline, SVG writer, taste profile).
 * Only controls that visibly change the current pattern are shown: composition
 * controls come from LIVE_CONTROLS per family/sub-style, finish controls always apply.
 * Saved and Pre-Selected preview their patterns in their own tab with the same preview
 * card as the Generator.
 */

import { createPRNG } from '../../../src/math.js';
import { GENERATOR_FAMILIES, COMPOSITION_CONTROLS, generateScene, getLiveControls, normalizeSubMode } from '../../../src/generators/index.js';
import { runFinishPipeline } from '../../../src/finish-pipeline.js';
import { writeSVG } from '../../../src/svg-writer.js';
import { TasteProfileManager } from '../../../src/taste-profile.js';
import PRESELECTED from 'virtual:preselected';

import starIcon from './icons/star.svg';
import arrowLeftIcon from './icons/arrow-uturn-left.svg';
import arrowRightIcon from './icons/arrow-uturn-right.svg';
import xMarkIcon from './icons/x-mark.svg';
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
  'swatch-light': inlineIcon(swatchLight),
  'swatch-amber': inlineIcon(swatchAmber),
  'swatch-dark': inlineIcon(swatchDark)
};

/** Pattern colors per theme (Anou palette). `stroke` is also the inserted vector color. */
const THEMES = {
  light: { bg: '#F6F5F5', stroke: '#DDD5CF' },
  amber: { bg: '#B05215', stroke: '#6C2B00' },
  dark: { bg: '#3F3733', stroke: '#6C625B' }
};

const MAX_HISTORY = 25;
const PREVIEW_COLOR = 'currentColor';
const DEFAULTS = { strokeWeight: 1.4, roughness: 0, lineBreaks: 0, weightVariation: 0, overshoot: 0 };
const CONTROL_LABELS = { complexity: 'Complexity', symmetry: 'Symmetry', focus: 'Focus', annotations: 'Annotations' };
const FINISH_TAGS = [
  ['weightVariation', 'Variation'],
  ['roughness', 'Rough'],
  ['lineBreaks', 'Breaks'],
  ['overshoot', 'Overshoot']
];

const post = (msg) => parent.postMessage({ pluginMessage: msg }, '*');

/** Recolor an arbitrary SVG's painted strokes/fills (anything not "none") to one color. */
function recolorSVG(svg, color) {
  return svg
    .replace(/(stroke|fill)="(?!none)[^"]*"/g, `$1="${color}"`)
    .replace(/(stroke|fill)\s*:\s*(?!none)[^;"]+/g, `$1:${color}`);
}

/** "Focus", "Symmetry and Focus", "Symmetry, Focus and Annotations" */
function listWords(words) {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** The themed preview card used by every tab. */
class PreviewPane {
  constructor(el) {
    this.el = el;
    this.art = el.querySelector('.preview-art');
    this.chip = el.querySelector('.preview-chip');
  }

  show(svg, chip = null) {
    this.art.innerHTML = svg;
    this.el.classList.toggle('has-art', !!svg);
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

class PluginApp {
  constructor() {
    this.tasteProfile = new TasteProfileManager('atom_taste_profile', {
      load: () => null,
      save: (data) => post({ type: 'save-profile', data })
    });

    this.history = [];
    this.historyIndex = -1;
    this.currentDesign = null;
    this.currentScene = null;
    this.theme = 'light';
    this.knockoutTimer = null;
    this.editingSelection = false;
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
    const $ = (id) => document.getElementById(id);
    const library = (id) => {
      const panel = $(id);
      return {
        panel,
        grid: panel.querySelector('[data-role="grid"]'),
        empty: panel.querySelector('[data-role="empty"]'),
        insertBtn: panel.querySelector('[data-role="insert"]'),
        pane: new PreviewPane(panel.querySelector('.preview.front')),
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

      resetProfileBtn: $('reset-profile-btn')
    };
    this.pane = new PreviewPane($('preview'));
    this.saved = library('panel-saved');
    this.preselected = library('panel-preselected');
  }

  injectIcons() {
    document.querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = ICONS[el.dataset.icon] || '';
    });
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
      const paintFill = () => {
        const pct = ((parseFloat(input.value) - parseFloat(min)) / (parseFloat(max) - parseFloat(min))) * 100;
        input.style.setProperty('--fill', `${pct}%`);
      };
      this.sliders[key] = { host, input, valEl, fmt, paintFill };

      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        valEl.textContent = fmt(v);
        paintFill();
        this.currentDesign.controls[key] = v;
        if (rebuild) this.rebuildScene({ skipKnockout: true });
        else this.render({ skipKnockout: true });
        this.renderTags();
        this.syncSaveButton();
        this.scheduleKnockoutFlush();
      });
      input.addEventListener('change', () => this.flushKnockout());
    });
  }

  bindEvents() {
    const d = this.dom;
    d.tabs.forEach((tab) => tab.addEventListener('click', () => this.showTab(tab.dataset.tab)));

    d.nextBtn.addEventListener('click', () => this.next());
    d.backBtn.addEventListener('click', () => this.back());
    d.saveBtn.addEventListener('click', () => this.toggleSave());
    d.insertBtn.addEventListener('click', () => this.insertDesign(this.currentDesign, this.editingSelection ? 'replace' : 'insert'));
    d.insertNewBtn.addEventListener('click', () => this.insertDesign(this.currentDesign, 'insert'));
    this.saved.insertBtn.addEventListener('click', () => this.insertSelectedSaved());
    this.preselected.insertBtn.addEventListener('click', () => this.insertSelectedPreset());

    d.swatches.forEach((sw) => sw.addEventListener('click', () => this.setTheme(sw.dataset.theme)));

    d.annotationsCheck.addEventListener('change', () => {
      this.currentDesign.controls.annotations = d.annotationsCheck.checked;
      this.rebuildScene();
      this.renderTags();
      this.syncSaveButton();
    });

    d.resetProfileBtn.addEventListener('click', () => {
      if (confirm('Reset your taste profile? This removes every saved pattern.')) {
        this.tasteProfile.resetProfile();
        this.renderSaved();
        this.syncSaveButton();
        post({ type: 'notify', message: 'Taste profile reset' });
      }
    });

    window.addEventListener('keydown', (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'BUTTON' || this.activeTab !== 'generator') return;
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
      const newest = this.tasteProfile.savedDesigns[this.tasteProfile.savedDesigns.length - 1];
      if (newest) this.selectSaved(newest.id);
    } else if (name === 'preselected' && this.preselected.selected === null && PRESELECTED.length) {
      this.selectPreset(0);
    }
  }

  setTheme(theme) {
    if (!THEMES[theme]) return;
    this.theme = theme;
    this.dom.app.dataset.theme = theme;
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
      this.renderSaved();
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
    const design = this.cleanDesign({ family, seed: state.seed, controls: state.controls || {} });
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
  cleanDesign({ family, seed, controls }) {
    return {
      family,
      seed,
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
        overshoot: controls.overshoot ?? 0
      }
    };
  }

  setEditing(on) {
    this.editingSelection = on;
    this.dom.insertBtn.textContent = on ? 'Replace selected' : 'Insert';
    this.dom.insertNewBtn.classList.toggle('hidden', !on);
    this.pane.setChip(on ? 'Editing selection' : null);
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
    // No locks: they only affected the next pattern, not the current preview.
    const r = this.tasteProfile.generateNext({}, this.currentDesign || {});
    const design = this.cleanDesign({ family: r.family, seed: r.seed, controls: r.controls });
    this.pushHistory(design);
    this.loadDesign(design);
  }

  back() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      this.loadDesign(this.history[this.historyIndex]);
    }
  }

  loadDesign(design) {
    if (!design) return;
    this.currentDesign = JSON.parse(JSON.stringify(design));
    this.syncControlsToUI();
    this.rebuildScene();
    this.renderTags();
    this.renderStack();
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
      s.input.value = v;
      s.valEl.textContent = s.fmt(v);
      s.paintFill();
      if (s.host.dataset.rebuild) s.host.classList.toggle('hidden', !live.includes(key));
    }
    this.dom.annotationsRow.classList.toggle('hidden', !live.includes('annotations'));
    this.dom.annotationsCheck.checked = !!c.annotations;

    // Hidden composition controls leave their space reserved; say why it's empty.
    const unused = COMPOSITION_CONTROLS.filter((k) => !live.includes(k)).map((k) => CONTROL_LABELS[k]);
    this.dom.unusedNote.textContent = unused.length
      ? `${listWords(unused)} ${unused.length === 1 ? "doesn't" : "don't"} change this pattern.`
      : '';
  }

  renderTags() {
    const c = this.currentDesign.controls;
    const tags = [];
    const sub = this.subModeLabel(this.currentDesign);
    if (sub) tags.push({ text: sub });
    if (c.annotations && getLiveControls(this.currentDesign.family, c.subMode).includes('annotations')) {
      tags.push({ text: 'Annotations' });
    }
    for (const [key, label] of FINISH_TAGS) {
      if ((c[key] ?? 0) > 0) tags.push({ text: `${label} ${c[key].toFixed(2)}` });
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
      f.family === d.family && f.seed === d.seed &&
      normalizeSubMode(f.family, f.subMode) === d.controls.subMode &&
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
      this.tasteProfile.saveDesign(this.currentDesign);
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

  exportSVG(design) {
    const scene = generateScene(design.family, createPRNG(design.seed), design.controls);
    const rendered = runFinishPipeline(scene, design.controls, { skipKnockout: false });
    const color = THEMES[this.theme].stroke;
    return writeSVG(rendered, { strokeColor: color, fillColor: color });
  }

  insertDesign(design, type = 'insert') {
    if (!design) return;
    post({
      type,
      svg: this.exportSVG(design),
      name: `Anou / ${this.patternLabel(design)}`,
      state: { family: design.family, seed: design.seed, controls: design.controls, theme: this.theme }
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

  savedById(id) {
    return this.tasteProfile.savedDesigns.find((f) => f.id === id) || null;
  }

  renderSaved() {
    const favs = this.tasteProfile.savedDesigns;
    const lib = this.saved;
    this.dom.savedCount.textContent = favs.length ? String(favs.length) : '';
    lib.empty.classList.toggle('hidden', favs.length > 0);
    this.dom.resetProfileBtn.classList.toggle('hidden', favs.length === 0);
    lib.grid.innerHTML = '';

    favs.slice().reverse().forEach((fav) => {
      const design = this.cleanDesign({ family: fav.family, seed: fav.seed, controls: fav });
      const label = this.patternLabel(design);
      const card = this.makeCard(this.designSVG(design), label, () => this.selectSaved(fav.id));
      card.dataset.id = fav.id;
      const del = document.createElement('button');
      del.className = 'card-del';
      del.title = 'Remove from Saved';
      del.setAttribute('aria-label', `Remove ${label} from Saved`);
      del.innerHTML = `<span class="icon">${ICONS['x-mark']}</span>`;
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        this.removeSaved(fav.id);
        this.syncSaveButton();
      });
      card.appendChild(del);
      lib.grid.appendChild(card);
    });

    if (lib.selected && !this.savedById(lib.selected)) lib.selected = null;
    if (lib.selected) this.selectSaved(lib.selected);
    else this.clearLibrary(lib);
  }

  selectSaved(id) {
    const fav = this.savedById(id);
    const lib = this.saved;
    if (!fav) return;
    lib.selected = id;
    const design = this.cleanDesign({ family: fav.family, seed: fav.seed, controls: fav });
    lib.design = design;
    lib.pane.show(this.designSVG(design, { full: true }), this.patternLabel(design));
    lib.insertBtn.disabled = false;
    lib.grid.querySelectorAll('.card').forEach((c) => c.classList.toggle('selected', c.dataset.id === id));
  }

  removeSaved(id) {
    const lib = this.saved;
    if (lib.selected === id) {
      // Keep the preview filled: move to the neighbour of the removed card
      const ids = this.tasteProfile.savedDesigns.slice().reverse().map((f) => f.id);
      const i = ids.indexOf(id);
      lib.selected = ids[i + 1] || ids[i - 1] || null;
    }
    this.tasteProfile.removeSavedDesign(id);
    this.renderSaved();
  }

  insertSelectedSaved() {
    if (this.saved.selected && this.saved.design) this.insertDesign(this.saved.design, 'insert');
  }

  clearLibrary(lib) {
    lib.pane.clear();
    lib.insertBtn.disabled = true;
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
