/**
 * Tests the Figma main thread (figma-plugin/src/code.js) against a small stand-in for the Figma
 * API. It only covers what the plugin relies on; real Figma still needs a look by hand.
 */

import * as esbuild from 'esbuild';
import { ENGINE_VERSION } from './src/generators/index.js';

const bundle = await esbuild.build({
  entryPoints: ['figma-plugin/src/code.js'], bundle: true, format: 'iife', target: 'es2017', write: false, logLevel: 'warning'
});
const code = bundle.outputFiles[0].text;

function assert(condition, message) {
  if (condition) console.log(`  ✓ ${message}`);
  else {
    console.error(`  ✗ FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const rgb = (hex) => ({ r: parseInt(hex.slice(1, 3), 16) / 255, g: parseInt(hex.slice(3, 5), 16) / 255, b: parseInt(hex.slice(5, 7), 16) / 255 });
const solid = (hex, extra = {}) => ({ type: 'SOLID', color: rgb(hex), ...extra });

let nextId = 1;
class Node {
  constructor(type, props = {}) {
    Object.assign(this, {
      id: `1:${nextId++}`, type, name: type, parent: null, removed: false, x: 0, y: 0, width: 100, height: 100,
      fills: [], strokes: [], strokeStyleId: '', fillStyleId: '', effects: [], blendMode: 'PASS_THROUGH', opacity: 1,
      visible: true, locked: false, constraints: { horizontal: 'MIN', vertical: 'MIN' }, data: {}
    }, props);
    if (type !== 'VECTOR') this.children = [];
    if (type === 'FRAME') this.layoutMode = props.layoutMode || 'NONE';
    this._positioning = 'AUTO';
    this._transform = [[1, 0, 0], [0, 1, 0]];
  }
  get layoutPositioning() { return this._positioning; }
  set layoutPositioning(v) {
    // Figma only allows this on direct children of auto-layout frames
    if (!this.parent || !this.parent.layoutMode || this.parent.layoutMode === 'NONE') throw new Error('in set_layoutPositioning: parent has no auto layout');
    this._positioning = v;
  }
  get relativeTransform() { return this._transform; }
  set relativeTransform(t) { this._transform = t; this.x = t[0][2]; this.y = t[1][2]; }
  getPluginData(k) { return this.data[k] || ''; }
  setPluginData(k, v) { this.data[k] = v; }
  appendChild(n) { this.insertChild(this.children.length, n); }
  insertChild(i, n) {
    if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1);
    this.children.splice(i, 0, n);
    n.parent = this;
  }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; this.removed = true; }
  rescale(k) { this.width *= k; this.height *= k; }
  async exportAsync() { return '<svg></svg>'; }
  async setStrokeStyleIdAsync(id) { this.strokeStyleId = id; }
  async setFillStyleIdAsync(id) { this.fillStyleId = id; }
}

const GROUPS = ['secondary-detail', 'primary-structure', 'accent', 'nodes-and-markers'];

/** A fresh plugin run. Returns the page, what the UI received and helpers to act as the user. */
async function run() {
  const page = new Node('PAGE');
  let selection = [];
  const handlers = {};
  const sent = [];
  const log = { undo: 0, notify: [] };
  const figma = {
    editorType: 'figma',
    showUI() {},
    ui: { postMessage: (m) => sent.push(m) },
    on: (name, fn) => { handlers[name] = fn; },
    notify: (m, o) => log.notify.push({ m, error: !!(o && o.error) }),
    commitUndo: () => { log.undo++; },
    viewport: { center: { x: 0, y: 0 }, scrollAndZoomIntoView() {} },
    clientStorage: { getAsync: async () => null, setAsync: async () => {}, keysAsync: async () => [], deleteAsync: async () => {} },
    currentPage: {
      get selection() { return selection; },
      set selection(v) { selection = v; setTimeout(() => handlers.selectionchange(), 0); },
      appendChild: (n) => page.appendChild(n)
    },
    // Two strokes per group, in the color the SVG asks for; markers are filled dots
    createNodeFromSvg(svg) {
      const color = /stroke="(#[0-9A-F]{6})"/i.exec(svg)[1];
      const root = new Node('FRAME', { width: 1000, height: 1000, fills: [solid('#FFFFFF')] });
      const wrap = new Node('GROUP', { name: 'atom-pattern' });
      root.appendChild(wrap);
      for (const name of GROUPS) {
        const g = new Node('GROUP', { name });
        wrap.appendChild(g);
        for (let i = 0; i < 2; i++) {
          g.appendChild(new Node('VECTOR', name === 'nodes-and-markers' ? { fills: [solid(color)] } : { strokes: [solid(color)] }));
        }
      }
      return root;
    }
  };
  new Function('figma', '__html__', code)(figma, '');
  const settle = () => new Promise((r) => setTimeout(r, 5));
  await settle();
  return {
    page, sent, log,
    last: (type) => sent.filter((m) => m.type === type).pop(),
    selected: () => selection[0],
    select: async (...nodes) => { figma.currentPage.selection = nodes; await settle(); },
    send: async (msg) => { await figma.ui.onmessage(msg); await settle(); }
  };
}

const state = (extra = {}, engine = ENGINE_VERSION) => ({ family: 'rosettes', seed: 1, engine, theme: 'light', controls: { subMode: 'tangent_rings', ...extra } });
const message = (type, color, extra = {}) => ({
  type, svg: `<svg><circle stroke="${color}"/></svg>`, name: 'Anou / Rosettes #1', figure: { width: 740, height: 740 }, state: state(), ...extra
});
const shapes = (node) => (node.children ? node.children.flatMap(shapes) : [node]);
const inGroup = (node, name) => shapes(node).filter((s) => s.parent.name === name);
const hexOf = (shape) => {
  const { r, g, b } = (shape.strokes[0] || shape.fills[0]).color;
  return `#${[r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};

// Insert
{
  const p = await run();
  const auto = new Node('FRAME', { width: 600, height: 400, layoutMode: 'VERTICAL' });
  const plain = new Node('FRAME', { width: 600, height: 400 });
  p.page.appendChild(auto);
  p.page.appendChild(plain);
  await p.select(auto);
  await p.send(message('insert', '#C7BDB6'));
  const a = auto.children[0];
  assert(a && a.layoutPositioning === 'ABSOLUTE' && Math.abs(a.x + a.width / 2 - 300) < 0.01 && Math.abs(a.y + a.height / 2 - 200) < 0.01,
    'In an auto-layout frame a pattern stays out of the flow, centered');
  await p.select(plain);
  await p.send(message('insert', '#C7BDB6'));
  assert(plain.children.length === 1 && plain.children[0].layoutPositioning === 'AUTO' && !p.log.notify.some((n) => n.error),
    'A plain frame takes a pattern as before');
  assert(p.log.undo === 2, 'Every insert is its own undo step');
  assert(p.last('selection-atom').own === true, "The plugin's own insert is marked in the selection message");
  await p.select(a);
  assert(p.last('selection-atom').own === false, 'A pattern the user selects is not');
  await p.select(plain.children[0]);
  assert(p.last('selection-atom').own === false, 'Nor is an inserted one selected again later');
}

// Replace
{
  const p = await run();
  const frame = new Node('FRAME', { width: 600, height: 400, layoutMode: 'HORIZONTAL' });
  p.page.appendChild(frame);
  await p.select(frame);
  await p.send(message('insert', '#C7BDB6'));
  const old = p.selected();
  frame.insertChild(1, new Node('VECTOR'));
  Object.assign(old, {
    opacity: 0.5, blendMode: 'MULTIPLY', visible: false, locked: true, name: 'Hero background',
    effects: [{ type: 'LAYER_BLUR', radius: 4 }], constraints: { horizontal: 'SCALE', vertical: 'SCALE' }, fills: [solid('#F6F5F5')]
  });
  old.relativeTransform = [[0.8, -0.6, 40], [0.6, 0.8, 70]];
  inGroup(old, 'accent').forEach((s) => { s.strokes = [solid('#4BA2B1')]; s.strokeStyleId = 'S:teal'; });
  inGroup(old, 'nodes-and-markers').forEach((s) => { s.fills = [solid('#F4863F', { boundVariables: { color: { id: 'V:1' } } })]; });
  await p.send(message('replace', '#6C625B'));
  const now = p.selected();
  assert(old.removed && frame.children[0] === now && frame.children.length === 2, 'Replace takes the old pattern\'s place in the layer order');
  assert(now.layoutPositioning === 'ABSOLUTE' && now.relativeTransform === old.relativeTransform && Math.abs(now.width - old.width) < 0.01,
    'Replace keeps absolute position, rotation and size');
  assert(['opacity', 'blendMode', 'visible', 'locked', 'name', 'effects', 'constraints', 'fills'].every((k) => now[k] === old[k]),
    'Replace keeps opacity, blend mode, visibility, lock, custom name, effects, constraints and background');
  assert(inGroup(now, 'accent').every((s) => hexOf(s) === '#4BA2B1' && s.strokeStyleId === 'S:teal') &&
    inGroup(now, 'nodes-and-markers').every((s) => hexOf(s) === '#F4863F' && s.fills[0].boundVariables.color.id === 'V:1' && !s.strokes.length),
    'Replace keeps each recolored group, with its style or variable');
  assert(inGroup(now, 'primary-structure').every((s) => hexOf(s) === '#6C625B'), 'Groups left alone take the current swatch');
  assert(p.log.undo === 2, 'Replace is its own undo step');

  await p.send(message('replace', '#6C2B00', { recolor: true }));
  assert(shapes(p.selected()).every((s) => hexOf(s) === '#6C2B00' && !s.strokeStyleId), 'A swatch picked in the plugin overrides canvas colors');
}
{
  const p = await run();
  await p.send(message('insert', '#DDD5CF'));
  await p.send(message('replace', '#C7BDB6'));
  assert(shapes(p.selected()).every((s) => hexOf(s) === '#C7BDB6'), 'The earlier light color counts as not recolored');
  assert(p.selected().name === 'Anou / Rosettes #1', 'A name the plugin gave follows the pattern');
  shapes(p.selected()).forEach((s) => { if (s.strokes.length) s.strokes = [solid('#2D727E')]; else s.fills = [solid('#2D727E')]; });
  inGroup(p.selected(), 'accent').forEach((s) => s.remove());
  await p.send(message('replace', '#C7BDB6'));
  assert(shapes(p.selected()).every((s) => hexOf(s) === '#2D727E'), 'One color throughout also goes to groups the old pattern lacked');
}

// Older patterns
{
  const p = await run();
  const original = async (st) => {
    await p.send(message('insert', '#C7BDB6', { state: st }));
    return p.last('selection-atom').original !== null;
  };
  assert(!(await original(state({}, 2))), 'An older clean pattern opens as current');
  assert(await original(state({ roughness: 0.4 }, 2)), 'An older textured pattern opens as its original artwork');
  assert(await original(state({}, 1)), 'A pattern from engine 1 opens as its original artwork');
}
