/**
 * Builds the Figma plugin into figma-plugin/dist/.
 *   - dist/code.js : main thread (bundled, ES2017 for Figma's sandbox)
 *   - dist/ui.html : index.html with ui.css + bundled plugin-app.js inlined (Figma loads one file)
 *
 * Usage: node build-plugin.mjs [--watch]
 */

import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const ROOT = 'figma-plugin';
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const watch = process.argv.includes('--watch');

fs.mkdirSync(DIST, { recursive: true });

const common = { bundle: true, format: 'iife', target: 'es2017', logLevel: 'warning', write: false };

async function buildAll() {
  const t0 = Date.now();

  const code = await esbuild.build({ ...common, entryPoints: [path.join(SRC, 'code.js')] });
  fs.writeFileSync(path.join(DIST, 'code.js'), code.outputFiles[0].text);

  const ui = await esbuild.build({ ...common, entryPoints: [path.join(SRC, 'ui', 'plugin-app.js')], minify: true });
  const css = fs.readFileSync(path.join(SRC, 'ui', 'ui.css'), 'utf8');
  const html = fs.readFileSync(path.join(SRC, 'ui', 'index.html'), 'utf8')
    // function replacers so `$` sequences in the bundle are not treated as patterns
    .replace('/*__CSS__*/', () => css)
    .replace('/*__JS__*/', () => ui.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'));
  fs.writeFileSync(path.join(DIST, 'ui.html'), html);

  console.log(`✓ Built figma-plugin/dist in ${Date.now() - t0}ms`);
}

await buildAll();

if (watch) {
  console.log('Watching for changes…');
  let timer = null;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(() => buildAll().catch((e) => console.error(e.message)), 80);
  };
  fs.watch(SRC, { recursive: true }, rebuild);
  fs.watch('src', { recursive: true }, rebuild);
}
