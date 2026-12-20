(() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));

  // src/generators/index.js
  var ENGINE_VERSION = 3;
  var CLEAN_ENGINE_VERSION = 2;
  function drawsAsMade(engine, controls = {}) {
    const made = engine || 1;
    if (made === ENGINE_VERSION) return true;
    const textured = (controls.roughness || 0) > 0.01 || (controls.lineBreaks || 0) > 0.01 || (controls.weightVariation || 0) > 0.05;
    return made < ENGINE_VERSION && made >= CLEAN_ENGINE_VERSION && !textured;
  }

  // figma-plugin/src/code.js
  var PROFILE_KEY = "atom_taste_profile";
  var SNAPSHOT_PREFIX = "atom_saved_svg:";
  var SNAPSHOT_WARN_BYTES = 4 * 1024 * 1024;
  var STATE_KEY = "atomState";
  var PRESET_KEY = "atomPreset";
  var CANVAS_SIZE = 1e3;
  var FIGURE_SHARE = 0.74;
  var IS_SLIDES = figma.editorType === "slides";
  var SLIDE_FIT = 0.6;
  var WINDOW = { width: 756, height: 485 };
  var PATTERN_GROUPS = ["secondary-detail", "back-faces-dotted", "primary-structure", "accent", "nodes-and-markers", "annotations"];
  var PLUGIN_COLORS = ["#DDD5CF", "#C7BDB6", "#6C2B00", "#6C625B"];
  var PLUGIN_NAME = /^Anou( \/ | Pattern$)/;
  var ownInsertId = null;
  figma.showUI(__html__, __spreadProps(__spreadValues({}, WINDOW), { themeColors: false, title: "Anou Pattern Generator" }));
  async function init() {
    let profile = null;
    try {
      profile = await figma.clientStorage.getAsync(PROFILE_KEY);
    } catch (e) {
      profile = null;
    }
    const snapshots = await loadSnapshots();
    figma.ui.postMessage({ type: "init-profile", data: profile || null, snapshots });
    postSelection();
  }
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
    if (await snapshotBytes() > SNAPSHOT_WARN_BYTES) {
      figma.notify("Saved patterns are nearly filling the plugin's storage. Download the ones you need and remove a few.", { timeout: 8e3 });
    }
  }
  async function clearSnapshots() {
    const keys = await figma.clientStorage.keysAsync();
    for (const key of keys) {
      if (key.indexOf(SNAPSHOT_PREFIX) === 0) await figma.clientStorage.deleteAsync(key);
    }
  }
  function readAtomState(node) {
    if (!node || typeof node.getPluginData !== "function") return null;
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
          original = await node.exportAsync({ format: "SVG_STRING" });
        } catch (e) {
          original = null;
        }
        const now = selectedAtomNode();
        if (!now || now.id !== node.id) return;
      }
      figma.ui.postMessage({ type: "selection-atom", state, name: node.name, original, own: node.id === ownInsertId });
    } else {
      figma.ui.postMessage({ type: "selection-none" });
    }
  }
  function buildNode(msg) {
    const svg = String(msg.svg).replace(/<metadata[^>]*\/>\s*/g, "");
    const node = figma.createNodeFromSvg(svg);
    node.name = msg.name || "Anou Pattern";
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
  var CONTAINER_TYPES = ["FRAME", "COMPONENT", "SECTION", "SLIDE"];
  function isContainer(node) {
    return node && CONTAINER_TYPES.includes(node.type) && !isOwnPattern(node);
  }
  function currentSlide() {
    for (const node of figma.currentPage.selection) {
      for (let n = node; n; n = n.parent) {
        if (n.type === "SLIDE") return n;
      }
    }
    if (figma.currentPage.focusedSlide) return figma.currentPage.focusedSlide;
    try {
      const grid = figma.getSlideGrid();
      for (const row of grid) {
        if (row && row.length) return row[0];
      }
    } catch (e) {
    }
    return null;
  }
  function hasAutoLayout(node) {
    return "layoutMode" in node && node.layoutMode !== "NONE";
  }
  function fitInto(node, target, msg, share = 1) {
    const fig = msg.figure || { width: CANVAS_SIZE * FIGURE_SHARE, height: CANVAS_SIZE * FIGURE_SHARE };
    const scale = msg.preset || msg.original ? Math.min(target.width / node.width, target.height / node.height) * share : Math.min(target.width / fig.width, target.height / fig.height) * FIGURE_SHARE * share;
    node.rescale(scale);
    target.appendChild(node);
    if (hasAutoLayout(target)) node.layoutPositioning = "ABSOLUTE";
    node.x = (target.width - node.width) / 2;
    node.y = (target.height - node.height) / 2;
  }
  function insertPattern(msg) {
    const node = buildNode(msg);
    const sel = figma.currentPage.selection;
    const selected = sel.length === 1 && isContainer(sel[0]) ? sel[0] : null;
    const slide = IS_SLIDES && !selected ? currentSlide() : null;
    if (selected) {
      fitInto(node, selected, msg, selected.type === "SLIDE" ? SLIDE_FIT : 1);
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
  function selectOwn(node) {
    ownInsertId = node.id;
    figma.currentPage.selection = [node];
    figma.commitUndo();
  }
  function eachShape(node, fn, group = null) {
    for (const child of node.children) {
      const name = PATTERN_GROUPS.includes(child.name) ? child.name : group;
      if ("children" in child) eachShape(child, fn, name);
      else fn(child, name);
    }
  }
  function shapeColor(shape) {
    if (Array.isArray(shape.strokes) && shape.strokes.length) {
      return { paints: shape.strokes, styleId: shape.strokeStyleId };
    }
    if (Array.isArray(shape.fills) && shape.fills.length) {
      return { paints: shape.fills, styleId: shape.fillStyleId };
    }
    return null;
  }
  var toHex = (c) => `#${[c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  function isPluginColor({ paints, styleId }) {
    const p = paints[0];
    return !styleId && paints.length === 1 && p.type === "SOLID" && p.visible !== false && (p.opacity === void 0 || p.opacity === 1) && !(p.boundVariables && p.boundVariables.color) && PLUGIN_COLORS.includes(toHex(p.color));
  }
  function canvasColors(node) {
    const tally = {};
    eachShape(node, (shape, group) => {
      const color = shapeColor(shape);
      if (!color) return;
      const key = JSON.stringify([color.paints, color.styleId || ""]);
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
      for (const side of ["stroke", "fill"]) {
        const own = shape[`${side}s`];
        if (!Array.isArray(own) || !own.length) continue;
        shape[`${side}s`] = paints;
        if (styleId && typeof styleId === "string") {
          try {
            await (side === "stroke" ? shape.setStrokeStyleIdAsync(styleId) : shape.setFillStyleIdAsync(styleId));
          } catch (e) {
          }
        }
      }
    }
  }
  function keep(node, old, prop) {
    try {
      node[prop] = old[prop];
    } catch (e) {
    }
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
    if (!msg.recolor) await applyColors(node, canvasColors(old));
    if (old.removed) {
      node.remove();
      return;
    }
    parent.insertChild(parent.children.indexOf(old), node);
    if (hasAutoLayout(parent)) node.layoutPositioning = old.layoutPositioning;
    keep(node, old, "constraints");
    node.relativeTransform = old.relativeTransform;
    for (const prop of ["fills", "effects", "blendMode", "opacity", "visible", "locked"]) keep(node, old, prop);
    if (!PLUGIN_NAME.test(old.name)) node.name = old.name;
    old.remove();
    selectOwn(node);
    figma.notify(`Replaced with ${msg.name || node.name}`);
  }
  figma.on("selectionchange", postSelection);
  figma.ui.onmessage = async (msg) => {
    if (!msg || !msg.type) return;
    try {
      if (msg.type === "insert" || msg.type === "insert-svg") {
        insertPattern(msg);
      } else if (msg.type === "replace") {
        await replacePattern(msg);
      } else if (msg.type === "save-profile") {
        await figma.clientStorage.setAsync(PROFILE_KEY, msg.data);
      } else if (msg.type === "save-snapshot") {
        await saveSnapshot(msg);
      } else if (msg.type === "delete-snapshot") {
        await figma.clientStorage.deleteAsync(SNAPSHOT_PREFIX + msg.id);
      } else if (msg.type === "clear-snapshots") {
        await clearSnapshots();
      } else if (msg.type === "notify") {
        figma.notify(msg.message);
      }
    } catch (err) {
      figma.notify(`Anou Pattern error: ${err && err.message ? err.message : err}`, { error: true });
    }
  };
  init();
})();
