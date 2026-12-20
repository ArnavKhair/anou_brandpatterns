# Atom Pattern Generator (Prototype & Figma Plugin)

A fast, procedural, atom-themed line pattern generator built according to the **Atom Pattern Generator Prototype Plan**.

---

## 🚀 Quick Start

### 1. Web Prototype
Serve the project directory using any static HTTP server:
```bash
# Using Python 3:
python3 -m http.server 3000

# Or using npx:
npx serve .
```
Then open [http://localhost:3000](http://localhost:3000) in your browser.

### 2. Phase 1 Review Material (Contact Sheet)
Open `contact-sheet.html` directly in your browser to inspect 6 presets of every sub-style in all 16 motif families. Regenerate it with `node generate-contact-sheet.js`.

### 3. Figma Plugin
**Install (no build needed, `figma-plugin/dist/` is committed):**
1. Open Figma Desktop.
2. Go to **Plugins** → **Development** → **Import plugin from manifest...**
3. Select `figma-plugin/manifest.json` inside this repository.

The plugin runs in **Figma Design** and **Figma Slides**. In Slides, Insert places the pattern inside the selected slide (or the slide you're on), centered at 60% of the slide's shorter side; selecting a frame inside a slide fills that frame instead.

**Use** (three tabs: Generator, Saved, Pre-Selected):
- **Next** (or `Space` / `→`) generates a new, centered pattern from your taste profile. **Previous** (`←`) steps back; the last two patterns peek out behind the preview.
- The last **5 patterns** are kept. The page dots under the preview show where you are; click a dot to jump to that pattern. After going back, Next moves forward through the ones you already made, and only makes a new pattern from the newest one (the oldest then drops off). Changing a control edits that pattern in place, so the change is still there when you come back to it.
- **Focal points** (1–4, default 1). Where a family supports it, the generator draws one structure with several focal points in it, the way the Keplerian 2 reference has one orbit system with two foci. One focal point always leads (largest, glowing node); the rest are smaller. Native so far: Lemniscate (loops round each focus merge into one pinched outline), Dipole and Split (sources stacked on one shared rule, outer loops wrapping them all), Multipole (a sink per focus in one shared field), Parallel Ribbon (one bundle pinching at each focus in turn), Keplerian (one boundary, orbits round each focus and confocal orbits round pairs), Wave Band (one band with an axis and swell per focus) and Wave Frame (stripes flowing round an opening per focus). The other families still add smaller figures joined by continuing each figure's outermost geometry, and there the first figure never changes with the count. Next keeps your count. At 1, every pattern has exactly one focal point: Next never picks the Stacked or Mirrored layouts (they add a second figure), and every sub-style converges on one centre.
- The title is the pattern family; the tags show its sub-style and any finish settings in use.
- Only controls that change the current pattern are shown. Composition sliders (Complexity, Symmetry, Focus, Annotations) appear only for the families they affect; Focal points, Stroke weight and the Finish sliders always apply. Every control updates the preview live.
- Controls (in the plugin and the web app) are rows of 10 blocks: click a block (or drag across them, or use the arrow keys) to pick a step; block 1 is the lowest setting (off, for Finish controls). Next always lands on a step. Where a pattern switches structure between two blocks (e.g. a circle lattice going from square to hexagonal), a small divider marks the gap; hover the row to see what changes there.
- **Reach** (Finish) runs strokes past their ends: lines continue straight, curves keep bending (up to 60°), arcs sweep further, closed shapes open with crossing tails, and the figure's outer shape grows past the canvas edge, where it's cropped.
- **Click the preview** (any tab) to see the pattern full screen: the window keeps its size and shows only the square, centered, and an X. Click the pattern to turn on a 3x magnifier that follows the cursor, click again to turn it off. `Esc` steps back one level. In the Generator, `Space` and the arrow keys still flip through patterns while it's open.
- The three color swatches (light, amber, dark) set the preview colors **and** the stroke color of the inserted vectors.
- **Insert** puts the pattern on the canvas as vectors (named groups). If a frame is selected, the figure is scaled to fit it (a wide figure fills a wide frame), and the strokes scale with it. In an auto-layout frame the pattern is placed absolutely, so the frame's content doesn't move. Every insert and replace is its own undo step.
- Select a pattern you inserted earlier and the plugin loads its settings (and color). Change anything and click **Replace selected**. Position, size, rotation, effects, blend mode, opacity and a custom layer name stay the same. So do colors changed on the canvas (per layer group, including linked styles and variables), unless you click a swatch in the plugin first.
- **Patterns made by an earlier version are never redrawn on their own.** If the current version would draw one differently, selecting it shows its original artwork; it's redrawn (and can be replaced) only once you change a control. When a change alters what a seed draws, raise `ENGINE_VERSION` in `src/generators/index.js` (and `CLEAN_ENGINE_VERSION` if patterns without texture change), then run `node test-golden.js --update`. `npm test` fails until you do.
- **Save** (or `S`) keeps the pattern in the Saved tab (Figma clientStorage) and teaches Next your taste. Click it again to unsave. **Reset taste profile** lives in the Saved tab.
- **Saved patterns are frozen.** Save stores the finished SVG, and the Saved tab always shows that SVG, so changes to the generators never alter work someone already saved. Patterns saved before this existed are frozen the first time the plugin opens after the update. Saves are grouped by date (newest first).
- Each saved pattern has **Copy SVG** and **Download** (on the card on hover, and next to Insert). Copy puts the SVG on the clipboard: paste it anywhere in Figma (`⌘V`) for editable vectors. Download saves one file named `dec-2--Orbit Systems · Keplerian #1234.svg`. Both use the current swatch color.
- **Sharing saves with the team:** put downloaded files in `figma-plugin/user-saved/`, either loose (the `dec-2--` prefix gives the date) or in a date folder (`figma-plugin/user-saved/dec-2/Name.svg`), then run `npm run build:plugin`. They appear in everyone's Saved tab under that date, marked *Shared*, read-only.
- Figma gives each plugin about 5 MB of storage. The plugin warns when saved snapshots get close; download what you need and remove a few.
- **Pre-Selected**: hand-picked reference SVGs. Drop `.svg` files into `figma-plugin/src/pre-selected/` and run `npm run build:plugin`. Click one to preview it, then Insert. They are recolored to the current swatch, so keep them as line art without a background.

**Develop:** the plugin source is in `figma-plugin/src/` and reuses the engine in `src/`.
```bash
npm install
npm run build:plugin   # → figma-plugin/dist/{code.js, ui.html}
npm run watch:plugin   # rebuild on change
npm test               # generators, textures, fixed-seed fingerprints and the Figma side (with a stand-in for Figma)
```

---

## 🎨 Architectural Overview

### 1. The 16 Motif Families
Every family also comes in four **layouts**: single, ruled (long construction rules running off the figure), stacked (a smaller second figure below) and mirrored. Next always picks single. Ruled, stacked and mirrored remain only so older patterns reopened from the canvas render as they were (ruled added stray rules through the figure).
Every family can also have 1–4 **focal points** (`foci`). Sub-styles listed in `NATIVE_FOCI` (`src/generators/multi-focus.js`) draw them into one structure (field superposition, shared boundaries, one spine or frame); the rest fall back to `src/generators/foci.js`, which sets smaller figures of the same family around the first one and joins them by their outer geometry.
1. **Rosettes and circle lattices**: Overlapping circles on hex, square, ring, or nested lattices with center glow dots and crossing nodes.
2. **Tangent chains and spirals**: Progressively shrinking tangent circles ($r_{next} / r \in [0.55, 0.85]$) curling into epicycles and spirals with construction squares.
3. **Lobes and envelopes**: Polar orbital shapes $r = a \cos(k\theta)$ ($k \in \{1, 2, 3, 4\}$), pinched bowtie ellipse stacks, and foreshortened ellipse fans.
4. **Field lines**: Always converge on one focal point. Multipole streamlines run from 2–3 sources into a single central sink that outweighs them; ribbon bundles pinch to a point at one end or at a middle waist (Focus sets how tight).
5. **Particle bursts**: Scattering tracks fanning from origin with power-law skewed lengths, arrowheads, and broken detector arcs.
6. **Wireframes**: Spheres, ellipsoids, and tori projected from 3D rotations with far-side dotted lines (`hidden`), tick-marked axes, and rotation arrows.
7. **Orbit systems**: Keplerian field orbits sharing one focal point, emblems (2–5 tapered orbit arcs, optional dotted trail) and trajectory studies.
8. **Logarithmic spirals**: 3–8 arms (optionally with a counter-rotating set) and phyllotaxis lattices.
9. **Nested circles**: Pappus chains packed inside an arbelos, nesting a second level at high complexity; a cropped variant lets the parent circle run off the canvas.
10. **Dipole loops**: Nested closed field loops $r = k\sin^2\theta$ in two mirrored lobes, joined at the source, or held off a divider rule by a lens-shaped opening while still meeting at the one source.
11. **Stripe fields**: A frame of parallel wavy stripes (optional solid bar), a wide band of stacked waves, or a hatched / cross-hatched disc.
12. **Field plates**: Analytic field-line plates: a fan of lines and equipotential arcs out of a pole on a frame's top edge, a disk crossed by bipolar circles (pole globe), two halves of circles tangent at a pole across a bold rule, or both bipolar circle families round two poles.
13. **Bowtie caustics**: A "slinky" of same-height ellipses that each touch the centre, piling up into an hourglass that pinches there (pinched or open waist).
14. **Harmonic roses**: Outward D-shaped lobes whose every layer passes through the centre, or a train of harmonics under one envelope that closes to a point at both ends.
15. **Stacked ellipses**: Full-width ellipses tangent to the bottom of a circle, heights falling off into a band (or mirrored top and bottom as a crown).
16. **Orbit emblems**: A radiant core of rays and rings crossed by a long thin orbit, a ringed planet whose ring hides behind and in front of the body, or a planet with a wide and a tall open orbit carrying big planets.

### 2. Dual-Layer Reactive Architecture
- **Composition Controls (Rebuilds Scene Intermediate Representation)**:
  - `Complexity`: 0 to 1 (element count, curve mixing, scale).
  - `Symmetry`: 0 to 1 (asymmetry to rotational/mirror symmetry).
  - `Focus`: 0 to 1 (scattered to central focal concentration).
  - `Annotation Artifacts`: Axes, crosshairs, construction rules, ticks and callouts. Only you turn these on: Next keeps the checkbox as it is, and Reach never extends an annotation or guide line.
- **Finish Controls (Instant Restyling < 50ms)**:
  - `Rough to Clean`: Displaces paths with smooth gradient noise up to 3.5px + fine jitter (> 0.6, spaced further apart on dense patterns to keep anchors down).
  - `Line Breaks`: Cuts deterministic gaps (up to 6 per 1000px).
  - `Stroke Weight`: Hairline (0.6px) to bold (6.0px), default 1.4px; accents draw at 1.85× (always heavier than the other lines). Every line, dot, arrowhead and crossing gap follows it.
  - `Weight Variation`: Splits each line into up to 10 stretches whose widths swell along the whole line.
  - `Reach` (stored as `overshoot`): Extends strokes past their ends by up to 40% of their length (straight edges of closed shapes by up to 16%, drafting style), keeps curves bending, opens closed shapes with crossing tails, and grows the outer shape up to 1.5× past the canvas edge.

### 3. Taste Profile & Adaptive Learning
- **Statistical learning (No AI, zero API cost)**: Learns from your saves and tweaks.
- **Initial Baseline**: Pre-scored against 50 library references.
- **Smoothing**: Laplace-smoothed family weights ensure no family drops to zero.
- **Next Algorithm**:
  - Samples family and sub-style by learned weight (a save counts double a library reference; 30% of sub-style picks ignore saves so none disappears).
  - Picks up the finish (roughness, line breaks, weight variation, Reach) of a family's saves as they add up.
  - Looks at each candidate before proposing it (`src/ink-map.js`): draws again if it's nearly empty or too much like one of the last 8, and lightens the stroke if lines clog together.
  - Draws control values from Gaussian distribution around saved means ($\sigma \ge 0.12$).
  - Respects **locked sliders** (locks keep current values across generations).
  - Picks one of six moods at random (never the same one twice in a row). Four are clean; "Sparse Gesture" and "Dense Engraving" add Reach, weight variation and a little roughness.
  - Enforces **skip rule**: skips candidates within 0.1 on every control of the last 12 in the same family, sub-style and layout, and no family appears more than twice in any 5 patterns.
  - **Wildcard rule**: about 1 in 5 Nexts, at random, ignores the profile: any family, sliders anywhere from 0 to 1, and random texture (the layout stays single and annotations stay as you set them).
- **Export & Import**: Full profile and saved favorites export/import as JSON.

### 4. Figma Vector Export
- Pure black strokes (`#000000`), `fill="none"`, `stroke-linecap="round"`.
- Dots are filled circles (`fill="#000000"`, `stroke="none"`).
- Six named groups: `structure`, `accent`, `nodes`, `arrows`, `hidden`, `guides`.
- Curves are fitted, so a pattern with one focal point stays under 3000 anchor points, textured or not. Crossing gaps show with every finish.
- One-click **Copy SVG** markup for instant paste onto any Figma canvas.

---

## ⌨️ Keyboard Shortcuts
- `Space` or `→`: Next pattern
- `←`: Back to previous pattern
- Every pattern is centered; there is no off-axis framing or 3D tilt.
- `S`: Save design to favorites & update taste profile
- `C`: Copy SVG markup to clipboard
# anou_brandpatterns
