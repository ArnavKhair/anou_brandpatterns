/**
 * Builds the Figma plugin into figma-plugin/dist/.
 *   - dist/code.js : main thread (bundled, ES2017 for Figma's sandbox)
 *   - dist/ui.html : index.html with ui.css + bundled plugin-app.js inlined (Figma loads one file)
 *   - Every *.svg in figma-plugin/src/pre-selected/ is bundled into the UI (Pre-Selected tab)
 *
 * Usage: node build-plugin.mjs [--watch]
 */

import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const ROOT = 'figma-plugin';
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const PRESELECTED = path.join(SRC, 'pre-selected');
const watch = process.argv.includes('--watch');

fs.mkdirSync(DIST, { recursive: true });

const common = { bundle: true, format: 'iife', target: 'es2017', logLevel: 'warning', write: false };

/** `import PRESELECTED from 'virtual:preselected'` -> [{ name, svg }] from the pre-selected folder. */
const preselectedPlugin = {
  name: 'preselected',
  setup(build) {
    build.onResolve({ filter: /^virtual:preselected$/ }, () => ({ path: 'preselected', namespace: 'virtual' }));
    build.onLoad({ filter: /.*/, namespace: 'virtual' }, () => {
      const files = fs.existsSync(PRESELECTED)
        ? fs.readdirSync(PRESELECTED).filter((f) => f.toLowerCase().endsWith('.svg'))
            // natural order on the name, so "Sphere", "Sphere 2" … "Sphere 10" (plain sort puts "Sphere 2.svg" before "Sphere.svg")
            .sort((a, b) => a.replace(/\.svg$/i, '').localeCompare(b.replace(/\.svg$/i, ''), 'en', { numeric: true }))
        : [];
      const items = files.map((f) => ({
        name: f.replace(/\.svg$/i, '').replace(/[-_]+/g, ' ').trim(),
        svg: fs.readFileSync(path.join(PRESELECTED, f), 'utf8')
          .replace(/<\?xml[^>]*>\s*/g, '')
          .replace(/<!DOCTYPE[^>]*>\s*/gi, '')
      }));
      return { contents: `export default ${JSON.stringify(items)};`, loader: 'js' };
    });
  }
};

async function buildAll() {
  const t0 = Date.now();

  const code = await esbuild.build({ ...common, entryPoints: [path.join(SRC, 'code.js')] });
  fs.writeFileSync(path.join(DIST, 'code.js'), code.outputFiles[0].text);

  const ui = await esbuild.build({
    ...common,
    entryPoints: [path.join(SRC, 'ui', 'plugin-app.js')],
    minify: true,
    loader: { '.svg': 'text' },
    plugins: [preselectedPlugin]
  });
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
