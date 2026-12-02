/**
 * Block controls, shared by the Figma plugin and the web app.
 *
 * Each control is a row of clickable blocks instead of a slider: click a block (or drag across
 * them, or use the arrow keys / Home / End) to pick a step. Blocks up to the chosen one fill in.
 * Where a pattern switches structure between two steps (STEP_POINTS), a divider marks the gap.
 */

/** Blocks per control. 10 gives Complexity etc. enough range; 5 also works (one change here). */
export const STEP_COUNT = 10;

/** Stroke weight steps in px (1.4px, the default, is block 5). */
const STROKE_STEPS = [0.6, 0.8, 1, 1.2, 1.4, 1.7, 2.1, 2.8, 4, 6];

/** Focal points: 1 to 4 figures joined by connecting motifs. */
const FOCI_STEPS = [1, 2, 3, 4];

/** The value each block stands for. 0–1 controls: block 1 = 0 (off for finish controls), block N = 1. */
export function stepValues(key) {
  if (key === 'strokeWeight') return STROKE_STEPS;
  if (key === 'foci') return FOCI_STEPS;
  return Array.from({ length: STEP_COUNT }, (_, i) => i / (STEP_COUNT - 1));
}

export function nearestStepIndex(values, v) {
  let best = 0;
  values.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(values[best] - v)) best = i; });
  return best;
}

const STEPPED_KEYS = ['complexity', 'symmetry', 'focus', 'foci', 'strokeWeight', 'weightVariation', 'roughness', 'lineBreaks', 'overshoot'];

/** Lands every block-controlled value exactly on a step (used for Next). */
export function snapControlsToSteps(controls) {
  for (const key of STEPPED_KEYS) {
    if (typeof controls[key] === 'number') {
      const values = stepValues(key);
      controls[key] = values[nearestStepIndex(values, controls[key])];
    }
  }
  return controls;
}

/**
 * Renders a block row into `host`.
 * @param {HTMLElement} host element to fill (its content is replaced)
 * @param {object} opts
 *   key, label (accessible name), labelledBy (id of a visible label, optional), hint (tooltip),
 *   format(index, value) -> display text, onChange(value, { final }) called on user changes
 * @returns {{ el, values, index, setValue(v), setSwitches(points) }}
 */
export function createStepBlocks(host, { key, label, labelledBy = null, hint = '', format = null, onChange }) {
  const values = stepValues(key);
  const fmt = format || ((i) => `${i + 1}`);
  host.classList.add('steps');
  host.setAttribute('role', 'slider');
  host.tabIndex = 0;
  if (labelledBy) host.setAttribute('aria-labelledby', labelledBy);
  else host.setAttribute('aria-label', label);
  host.setAttribute('aria-valuemin', '1');
  host.setAttribute('aria-valuemax', String(values.length));
  host.style.setProperty('--n', String(values.length));
  host.innerHTML = values.map((_, i) => `<span class="step" data-i="${i}"></span>`).join('');
  const blocks = [...host.querySelectorAll('.step')];

  const ctl = { el: host, values, index: 0, hint, notes: [] };

  const paint = (i) => {
    ctl.index = i;
    blocks.forEach((el, j) => el.classList.toggle('on', j <= i));
    host.setAttribute('aria-valuenow', String(i + 1));
    host.setAttribute('aria-valuetext', `${label} ${fmt(i, values[i])}`);
  };

  const choose = (i, final) => {
    i = Math.max(0, Math.min(values.length - 1, i));
    const changed = i !== ctl.index || ctl.offStep;
    ctl.offStep = false;
    if (changed) paint(i);
    if (changed || final) onChange(values[i], { final, changed, index: i, text: fmt(i, values[i]) });
  };

  const indexAt = (clientX) => {
    const r = host.getBoundingClientRect();
    return Math.floor(((clientX - r.left) / Math.max(1, r.width)) * values.length);
  };
  let dragging = false;
  host.addEventListener('pointerdown', (e) => {
    dragging = true;
    host.setPointerCapture(e.pointerId);
    choose(indexAt(e.clientX), false);
  });
  host.addEventListener('pointermove', (e) => {
    if (dragging) choose(indexAt(e.clientX), false);
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    choose(ctl.index, true);
  };
  host.addEventListener('pointerup', endDrag);
  host.addEventListener('pointercancel', endDrag);
  host.addEventListener('keydown', (e) => {
    const moves = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
    if (e.key in moves) choose(ctl.index + moves[e.key], true);
    else if (e.key === 'Home') choose(0, true);
    else if (e.key === 'End') choose(values.length - 1, true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  /** Shows `v` (designs made before blocks may sit between steps: the nearest block lights up). */
  ctl.setValue = (v) => {
    const i = nearestStepIndex(values, v);
    paint(i);
    ctl.offStep = Math.abs(values[i] - v) > 1e-6;
    return fmt(i, values[i]);
  };

  /** Marks the gaps where the pattern switches structure: points = [{ at, label }]. */
  ctl.setSwitches = (points = []) => {
    const notes = [];
    blocks.forEach((el, i) => {
      const p = i > 0 && points.find((pt) => values[i - 1] < pt.at && pt.at <= values[i]);
      el.classList.toggle('switch', !!p);
      if (p) notes.push(`Blocks ${i} → ${i + 1}: ${p.label}`);
    });
    host.title = [hint, ...notes].filter(Boolean).join('\n');
  };
  ctl.setSwitches([]);

  return ctl;
}
