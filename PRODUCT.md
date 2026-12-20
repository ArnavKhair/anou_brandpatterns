# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

The shipped surface is a Figma plugin UI (HTML/CSS/JS rendered in Figma's plugin iframe, Figma Desktop). It is web technology inside a fixed-size plugin window, not a standalone site.

## Users

The Anou brand team: designers producing Anou brand deliverables (posters, hero images, look book, social media, animation) in Figma. Their job is to fill frames with on-brand line patterns quickly and consistently, without hand-drawing each one, while still steering the result toward the team's taste.

## Product Purpose

Atom Pattern Generator draws monochrome, atom-themed line patterns from code and places them directly on the Figma canvas as editable, recolorable vectors. It exists so the team can produce unlimited, consistent brand patterns at zero per-image cost and with exact, repeatable control. Success: with a frame selected, one action inserts a correctly sized pattern with its named layer groups intact, and over time "Next" proposes patterns the team actually wants to keep.

## Positioning

Seeded procedural geometry, not an image model. Every pattern is a family + seed + about ten control values, so any pattern is exactly reproducible, re-editable after insertion, and free to generate. A taste profile learns from the team's pins and tweaks using plain statistics (no AI, no network), so the generator drifts toward the house style instead of producing generic output.

## Operating Context

- Used inside Figma Desktop on the team's brand files (e.g. the "Brand Deliverables" file, which has a "Pattern Plugin" page).
- Core loop: press Next (or Space) to flip through generated patterns, stop on one, adjust finish and composition controls, then Insert onto the canvas or into a selected frame.
- Selecting a previously inserted pattern loads its settings back into the plugin; "Replace selected" updates it in place, keeping position, size, rotation, effects and any recoloring done on the canvas.
- Pins (★ / S) save favorites to Figma clientStorage and teach the taste profile.
- The web prototype (`index.html`) and `contact-sheet.html` are development and QA harnesses for the shared engine in `src/`, not products.

## Capabilities and Constraints

- Sixteen motif families: rosettes and circle lattices, tangent chains, lobes and envelopes, field lines, particle bursts, wireframes, orbit systems, spirals, nested circles, dipole loops, stripe fields, field plates, bowtie caustics, harmonic roses, stacked ellipses, orbit emblems. Next always draws the single layout; ruled, stacked and mirrored remain only for older saved patterns.
- Composition controls (rebuild scene, same seed): Complexity, Symmetry, Focus, Annotation artifacts. They respond gradually; the few remaining step changes are marked with ticks on the slider.
- Finish controls (instant restyle): Rough to Clean, Line breaks, Stroke weight, Weight variation, Reach (stored as `overshoot`).
- Runs in Figma Design and Figma Slides (patterns insert into the current slide).
- Web app only: locks on Family, Sub-style and sliders keep them fixed across Next; picking a family by hand locks it.
- Click a preview to see the pattern full screen; click again for a magnifier.
- Output: strokes in the chosen swatch color (light `#C7BDB6`, amber `#6C2B00`, dark `#6C625B`), round caps, filled dots, six named groups (`structure`, `accent`, `nodes`, `arrows`, `hidden`, `guides`), under ~3000 anchor points.
- No network access (`allowedDomains: none`); everything runs locally in the plugin.
- Plugin UI source lives in `figma-plugin/src/` and is built with esbuild to `figma-plugin/dist/`.
- Open: the user is designing a rudimentary version of the plugin UI in Figma and will hand it off for implementation; the current UI is provisional until then.

## Brand Commitments

- The plugin is an Anou brand tool. The user has made Anou's identity binding for the plugin UI: the Anou palette, type styles and effects (imported from the "Anou" Figma Slides deck into the "Brand Deliverables" file as the `Anou Primitives`, `Anou Color`, `Anou Radius` variable collections and the Title/H1–H3/B1–B3/Note text styles). Anou's typeface is Hiragino Sans.
- Pattern output stays monochrome black so designers recolor it per deliverable.
- Why atoms: atomic bonds are among the strongest bonds there are, and that is the strength of bond Anou wants to build for everyone involved with it. This meaning is brand rationale, not a generation rule: the generator does not need to encode it unless the raw pattern output is later improved toward it.

## Evidence on Hand

- `Atom Pattern Generator Prototype Plan.pdf`: the full spec (families, control mapping, taste loop, phases).
- `src/initial-references.js`: the library references scored against the controls; the reference images themselves are not in the repo.
- `figma-plugin/src/pre-selected/`: reference plates (SVG) the generators were extended to match.
- The "Anou" Figma Slides deck and "Brand Deliverables" design file (Figma).
- No user testimonials, usage data or published listing exist; do not invent them.

## Product Principles

1. Exact and repeatable: same seed and controls always give the same pattern; nothing is lost on insert.
2. The tool proposes, the designer decides: Next does the browsing work, but every pattern stays editable and the designer's pins steer it.
3. Built for Figma, not for export: native vectors, named groups, fit-to-frame, round-trip editing of inserted patterns.
4. Family resemblance, not clones: original compositions in the spirit of the references, never literal atom icons.
5. Local and free: no network, no API cost, no account.
