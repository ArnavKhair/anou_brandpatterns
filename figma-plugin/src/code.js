/**
 * Anou Pattern Generator — Figma main thread.
 *
 * - Inserts generated SVGs as vector layers (named groups kept intact)
 * - Stores each pattern's generator state (incl. color theme) on the node (pluginData)
 *   so selecting it later reloads its settings in the UI and enables "Replace selected"
 * - Inserts pre-selected reference SVGs (no generator state, never replaced)
 * - Persists the personal taste profile (saved patterns) in figma.clientStorage
 */

const PROFILE_KEY = 'atom_taste_profile';
const STATE_KEY = 'atomState';
const PRESET_KEY = 'atomPreset';
const CANVAS_SIZE = 1000;

figma.showUI(__html__, { width: 756, height: 459, themeColors: false, title: 'Anou Pattern Generator' });

async function init() {
  let profile = null;
  try {
    profile = await figma.clientStorage.getAsync(PROFILE_KEY);
  } catch (e) {
    profile = null;
  }
  figma.ui.postMessage({ type: 'init-profile', data: profile || null });
  postSelection();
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

function postSelection() {
  const node = selectedAtomNode();
  if (node) {
    figma.ui.postMessage({ type: 'selection-atom', state: readAtomState(node), name: node.name });
  } else {
    figma.ui.postMessage({ type: 'selection-none' });
  }
}

function buildNode(msg) {
  // <metadata> is only for the web app's drag-and-drop restore; state lives in pluginData here.
  const svg = String(msg.svg).replace(/<metadata[^>]*\/>\s*/g, '');
  const node = figma.createNodeFromSvg(svg);
  node.name = msg.name || 'Anou Pattern';
  node.clipsContent = false;
  node.fills = [];
  if (msg.state) node.setPluginData(STATE_KEY, JSON.stringify(msg.state));
  if (msg.preset) node.setPluginData(PRESET_KEY, String(msg.preset));
  return node;
}

function isOwnPattern(node) {
  return !!(readAtomState(node) || node.getPluginData(PRESET_KEY));
}

function isContainer(node) {
  return node && (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'SECTION') && !isOwnPattern(node);
}

function insertPattern(msg) {
  const node = buildNode(msg);
  const sel = figma.currentPage.selection;
  const target = sel.length === 1 && isContainer(sel[0]) ? sel[0] : null;

  if (target) {
    // rescale (not resize) so stroke weights scale with the artwork and match the preview
    // Generated patterns share a square CANVAS_SIZE; pre-selected SVGs come in any size and aspect, so fit them by their own bounds
    const scale = msg.preset
      ? Math.min(target.width / node.width, target.height / node.height)
      : Math.min(target.width, target.height) / CANVAS_SIZE;
    node.rescale(scale);
    target.appendChild(node);
    node.x = (target.width - node.width) / 2;
    node.y = (target.height - node.height) / 2;
  } else {
    figma.currentPage.appendChild(node);
    const c = figma.viewport.center;
    node.x = Math.round(c.x - node.width / 2);
    node.y = Math.round(c.y - node.height / 2);
    figma.viewport.scrollAndZoomIntoView([node]);
  }

  figma.currentPage.selection = [node];
  figma.notify(`Inserted ${node.name}`);
}

function replacePattern(msg) {
  const old = selectedAtomNode();
  if (!old) {
    insertPattern(msg);
    return;
  }
  const parent = old.parent;
  const index = parent.children.indexOf(old);
  const node = buildNode(msg);

  node.rescale(old.width / node.width);
  parent.insertChild(index, node);
  // Same size after rescale, so copying the transform keeps position + rotation
  node.relativeTransform = old.relativeTransform;
  if (old.locked) node.locked = true;
  if (old.opacity !== 1) node.opacity = old.opacity;
  old.remove();

  figma.currentPage.selection = [node];
  figma.notify(`Replaced with ${node.name}`);
}

figma.on('selectionchange', postSelection);

figma.ui.onmessage = async (msg) => {
  if (!msg || !msg.type) return;
  try {
    if (msg.type === 'insert' || msg.type === 'insert-svg') {
      insertPattern(msg);
    } else if (msg.type === 'replace') {
      replacePattern(msg);
    } else if (msg.type === 'save-profile') {
      await figma.clientStorage.setAsync(PROFILE_KEY, msg.data);
    } else if (msg.type === 'notify') {
      figma.notify(msg.message);
    }
  } catch (err) {
    figma.notify(`Anou Pattern error: ${err && err.message ? err.message : err}`, { error: true });
  }
};

init();
