/**
 * Anou Pattern Generator — Figma main thread.
 *
 * - Inserts generated SVGs as vector layers (named groups kept intact)
 * - Stores each pattern's generator state (incl. color theme) on the node (pluginData)
 *   so selecting it later reloads its settings in the UI and enables "Replace selected"
 * - Patterns the current engine would draw differently are sent to the UI as they look on the
 *   canvas, so selecting one never redraws it
 * - Replacing keeps what was done to the old pattern on the canvas: colors, effects, position
 * - Every insert and replace is its own undo step
 * - Inserts pre-selected reference SVGs (no generator state, never replaced)
 * - Persists the personal taste profile (saved patterns) in figma.clientStorage
 * - Keeps a frozen SVG snapshot of every saved pattern (one clientStorage key each), so later
 *   generator changes never alter what someone saved
 * - Runs in Figma Design and Figma Slides (in Slides, patterns go inside a slide)
 */

import { drawsAsMade } from '../../src/generators/index.js';

const PROFILE_KEY = 'atom_taste_profile';
const SNAPSHOT_PREFIX = 'atom_saved_svg:';
/** clientStorage holds about 5 MB per plugin: warn before snapshots fill it. */
const SNAPSHOT_WARN_BYTES = 4 * 1024 * 1024;
const STATE_KEY = 'atomState';
const PRESET_KEY = 'atomPreset';
const CANVAS_SIZE = 1000;
/** Share of the frame a figure's longer side fills (the generators frame figures at the same share). */
const FIGURE_SHARE = 0.74;
const IS_SLIDES = figma.editorType === 'slides';
/** In Slides a pattern dropped into an empty slide fills this share of the slide's shorter side. */
const SLIDE_FIT = 0.6;

const WINDOW = { width: 756, height: 485 };

/** Layer groups written by src/svg-writer.js. */
const PATTERN_GROUPS = ['secondary-detail', 'back-faces-dotted', 'primary-structure', 'accent', 'nodes-and-markers', 'annotations'];
/** Every color the plugin has ever inserted (#DDD5CF was light before gray 40): not a recolor. */
const PLUGIN_COLORS = ['#DDD5CF', '#C7BDB6', '#6C2B00', '#6C625B'];
const PLUGIN_NAME = /^Anou( \/ | Pattern$)/;

/** The pattern the plugin itself just put on the canvas and selected. */
let ownInsertId = null;

figma.showUI(__html__, { ...WINDOW, themeColors: false, title: 'Anou Pattern Generator' });

async function init() {
  let profile = null;
  try {
    profile = await figma.clientStorage.getAsync(PROFILE_KEY);
  } catch (e) {
    profile = null;
  }
  const snapshots = await loadSnapshots();
  figma.ui.postMessage({ type: 'init-profile', data: profile || null, snapshots });
  postSelection();
}

/** { [savedId]: { svg, savedAt } } for every stored snapshot. */
async function loadSnapshots() {
  const out = {};
  try {
    const keys = await figma.clientStorage.keysAsync();
    for (const key of keys) {
      if (key.indexOf(SNAPSHOT_PREFIX) !== 0) continue;
      const value = await figma.clientStorage.getAsync(key);
      if (value && value.svg) out[key.slice(SNAPSHOT_PREFIX.length)] = value;
    }
  } catch (e) {
    // Storage unavailable: the UI falls back to rendering
  }
  return out;
}

async function snapshotBytes() {
  let total = 0;
  const keys = await figma.clientStorage.keysAsync();
  for (const key of keys) {
    if (key.indexOf(SNAPSHOT_PREFIX) !== 0) continue;
    const value = await figma.clientStorage.getAsync(key);
    if (value && value.svg) total += value.svg.length;
  }
  return total;
}

async function saveSnapshot(msg) {
  await figma.clientStorage.setAsync(SNAPSHOT_PREFIX + msg.id, { svg: msg.svg, savedAt: msg.savedAt });
  if ((await snapshotBytes()) > SNAPSHOT_WARN_BYTES) {
    figma.notify('Saved patterns are nearly filling the plugin\'s storage. Download the ones you need and remove a few.', { timeout: 8000 });
  }
}

async function clearSnapshots() {
  const keys = await figma.clientStorage.keysAsync();
  for (const key of keys) {
    if (key.indexOf(SNAPSHOT_PREFIX) === 0) await figma.clientStorage.deleteAsync(key);
  }
}

function readAtomState(node) {
  if (!node || typeof node.getPluginData !== 'function') return null;
  const raw = node.getPluginData(STATE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function selectedAtomNode() {
  const sel = figma.currentPage.selection;
  if (sel.length !== 1) return null;
  return readAtomState(sel[0]) ? sel[0] : null;
}

async function postSelection() {
  const node = selectedAtomNode();
  if (!node || node.id !== ownInsertId) ownInsertId = null;
  if (node) {
    const state = readAtomState(node);
    let original = null;
    if (!drawsAsMade(state.engine, state.controls)) {
      try {
        original = await node.exportAsync({ format: 'SVG_STRING' });
      } catch (e) {
        original = null;
      }
      // The selection may have moved on while exporting
      const now = selectedAtomNode();
      if (!now || now.id !== node.id) return;
    }
    figma.ui.postMessage({ type: 'selection-atom', state, name: node.name, original, own: node.id === ownInsertId });
  } else {
    figma.ui.postMessage({ type: 'selection-none' });
  }
}

function buildNode(msg) {
  // <metadata> is only for the web app's drag-and-drop restore; state lives in pluginData here.
  const svg = String(msg.svg).replace(/<metadata[^>]*\/>\s*/g, '');
  const node = figma.createNodeFromSvg(svg);
  node.name = msg.name || 'Anou Pattern';
  // Reach grows outer shapes past the canvas edge: crop them to the pattern's square
  const reach = msg.state && msg.state.controls ? msg.state.controls.overshoot || 0 : 0;
  node.clipsContent = reach > 0.01;
  node.fills = [];
  if (msg.state) node.setPluginData(STATE_KEY, JSON.stringify(msg.state));
  if (msg.preset) node.setPluginData(PRESET_KEY, String(msg.preset));
  return node;
}

function isOwnPattern(node) {
  return !!(readAtomState(node) || node.getPluginData(PRESET_KEY));
}

const CONTAINER_TYPES = ['FRAME', 'COMPONENT', 'SECTION', 'SLIDE'];

function isContainer(node) {
  return node && CONTAINER_TYPES.includes(node.type) && !isOwnPattern(node);
}

/** Slides: the slide that holds the selection, the slide in focus, or the first slide. */
function currentSlide() {
  for (const node of figma.currentPage.selection) {
    for (let n = node; n; n = n.parent) {
      if (n.type === 'SLIDE') return n;
    }
  }
  if (figma.currentPage.focusedSlide) return figma.currentPage.focusedSlide;
  try {
    const grid = figma.getSlideGrid();
    for (const row of grid) {
      if (row && row.length) return row[0];
    }
  } catch (e) {
    // No slide grid available
  }
  return null;
}

function hasAutoLayout(node) {
  return 'layoutMode' in node && node.layoutMode !== 'NONE';
}

function fitInto(node, target, msg, share = 1) {
  // rescale (not resize) so stroke weights scale with the artwork and match the preview
  // Generated patterns share a square CANVAS_SIZE; pre-selected SVGs come in any size and aspect, so fit them by their own bounds
  // Generated figures fit by the figure itself, so a wide one fills a wide frame
  const fig = msg.figure || { width: CANVAS_SIZE * FIGURE_SHARE, height: CANVAS_SIZE * FIGURE_SHARE };
  const scale = msg.preset || msg.original
    ? Math.min(target.width / node.width, target.height / node.height) * share
    : Math.min(target.width / fig.width, target.height / fig.height) * FIGURE_SHARE * share;
  node.rescale(scale);
  target.appendChild(node);
  // Out of the auto-layout flow, so the frame's own content doesn't move
  if (hasAutoLayout(target)) node.layoutPositioning = 'ABSOLUTE';
  node.x = (target.width - node.width) / 2;
  node.y = (target.height - node.height) / 2;
}

function insertPattern(msg) {
  const node = buildNode(msg);
  const sel = figma.currentPage.selection;
  const selected = sel.length === 1 && isContainer(sel[0]) ? sel[0] : null;
  const slide = IS_SLIDES && !selected ? currentSlide() : null;

  if (selected) {
    // A selected slide is filled like a frame, minus a margin so the pattern doesn't touch the edges
    fitInto(node, selected, msg, selected.type === 'SLIDE' ? SLIDE_FIT : 1);
  } else if (slide) {
    fitInto(node, slide, msg, SLIDE_FIT);
  } else {
    figma.currentPage.appendChild(node);
    const c = figma.viewport.center;
    node.x = Math.round(c.x - node.width / 2);
    node.y = Math.round(c.y - node.height / 2);
    figma.viewport.scrollAndZoomIntoView([node]);
  }

  selectOwn(node);
  figma.notify(`Inserted ${node.name}`);
}

/** Selects a pattern the plugin just made and closes the undo step, so one undo removes just it. */
function selectOwn(node) {
  ownInsertId = node.id;
  figma.currentPage.selection = [node];
  figma.commitUndo();
}

/** Calls fn(shape, groupName) for every shape in a pattern. */
function eachShape(node, fn, group = null) {
  for (const child of node.children) {
    const name = PATTERN_GROUPS.includes(child.name) ? child.name : group;
    if ('children' in child) eachShape(child, fn, name);
    else fn(child, name);
  }
}

/** What colors a shape: its stroke, or its fill if it has none (dots, filled arrowheads). */
function shapeColor(shape) {
  if (Array.isArray(shape.strokes) && shape.strokes.length) {
    return { paints: shape.strokes, styleId: shape.strokeStyleId };
  }
  if (Array.isArray(shape.fills) && shape.fills.length) {
    return { paints: shape.fills, styleId: shape.fillStyleId };
  }
  return null;
}

const toHex = (c) => `#${[c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** Still the plain color the plugin gave it: no style, variable, gradient, opacity or new color. */
function isPluginColor({ paints, styleId }) {
  const p = paints[0];
  return !styleId && paints.length === 1 && p.type === 'SOLID' && p.visible !== false && (p.opacity === undefined || p.opacity === 1) &&
    !(p.boundVariables && p.boundVariables.color) && PLUGIN_COLORS.includes(toHex(p.color));
}

/** The main color of each group that was recolored on the canvas: { [group]: { paints, styleId } } */
function canvasColors(node) {
  const tally = {};
  eachShape(node, (shape, group) => {
    const color = shapeColor(shape);
    if (!color) return;
    const key = JSON.stringify([color.paints, color.styleId || '']);
    const seen = tally[group] || (tally[group] = {});
    if (!seen[key]) seen[key] = { color, count: 0 };
    seen[key].count++;
  });
  const out = {};
  let uniform = null;
  let first = true;
  for (const group of Object.keys(tally)) {
    const main = Object.entries(tally[group]).sort((a, b) => b[1].count - a[1].count)[0];
    if (!isPluginColor(main[1].color)) out[group] = main[1].color;
    if (first) uniform = { key: main[0], color: main[1].color };
    else if (uniform && uniform.key !== main[0]) uniform = null;
    first = false;
  }
  // One color throughout also goes to groups the old pattern didn't have
  if (uniform && !isPluginColor(uniform.color)) out.other = uniform.color;
  return out;
}

async function applyColors(node, colors) {
  const jobs = [];
  eachShape(node, (shape, group) => {
    const color = colors[group] || colors.other;
    if (color) jobs.push([shape, color]);
  });
  for (const [shape, { paints, styleId }] of jobs) {
    for (const side of ['stroke', 'fill']) {
      const own = shape[`${side}s`];
      if (!Array.isArray(own) || !own.length) continue;
      shape[`${side}s`] = paints;
      if (styleId && typeof styleId === 'string') {
        // A style that can't be loaded (a removed library) still leaves its color behind
        try {
          await (side === 'stroke' ? shape.setStrokeStyleIdAsync(styleId) : shape.setFillStyleIdAsync(styleId));
        } catch (e) { /* color already applied */ }
      }
    }
  }
}

/** Copies a property; one that doesn't apply where the pattern sits must not stop the replace. */
function keep(node, old, prop) {
  try {
    node[prop] = old[prop];
  } catch (e) { /* not available here */ }
}

async function replacePattern(msg) {
  const old = selectedAtomNode();
  if (!old) {
    insertPattern(msg);
    return;
  }
  const parent = old.parent;
  const node = buildNode(msg);

  node.rescale(old.width / node.width);
  // A color picked in the plugin since selecting the pattern wins over the canvas
  if (!msg.recolor) await applyColors(node, canvasColors(old));
  if (old.removed) {
    node.remove();
    return;
  }

  parent.insertChild(parent.children.indexOf(old), node);
  if (hasAutoLayout(parent)) node.layoutPositioning = old.layoutPositioning;
  keep(node, old, 'constraints');
  // Same size after rescale, so copying the transform keeps position + rotation
  node.relativeTransform = old.relativeTransform;
  for (const prop of ['fills', 'effects', 'blendMode', 'opacity', 'visible', 'locked']) keep(node, old, prop);
  if (!PLUGIN_NAME.test(old.name)) node.name = old.name;
  old.remove();

  selectOwn(node);
  figma.notify(`Replaced with ${msg.name || node.name}`);
}

figma.on('selectionchange', postSelection);

figma.ui.onmessage = async (msg) => {
  if (!msg || !msg.type) return;
  try {
    if (msg.type === 'insert' || msg.type === 'insert-svg') {
      insertPattern(msg);
    } else if (msg.type === 'replace') {
      await replacePattern(msg);
    } else if (msg.type === 'save-profile') {
      await figma.clientStorage.setAsync(PROFILE_KEY, msg.data);
    } else if (msg.type === 'save-snapshot') {
      await saveSnapshot(msg);
    } else if (msg.type === 'delete-snapshot') {
      await figma.clientStorage.deleteAsync(SNAPSHOT_PREFIX + msg.id);
    } else if (msg.type === 'clear-snapshots') {
      await clearSnapshots();
    } else if (msg.type === 'notify') {
      figma.notify(msg.message);
    }
  } catch (err) {
    figma.notify(`Anou Pattern error: ${err && err.message ? err.message : err}`, { error: true });
  }
};

init();
