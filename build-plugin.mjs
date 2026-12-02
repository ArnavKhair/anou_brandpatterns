/**
 * Builds the Figma plugin into figma-plugin/dist/.
 *   - dist/code.js : main thread (bundled, ES2017 for Figma's sandbox)
 *   - dist/ui.html : index.html with ui.css + bundled plugin-app.js inlined (Figma loads one file)
 *   - Every *.svg in figma-plugin/src/pre-selected/ is bundled into the UI (Pre-Selected tab)
 *   - Every *.svg in figma-plugin/user-saved/ is bundled into the Saved tab, grouped by save date:
 *     either in a date folder (user-saved/dec-2/Name.svg) or loose with a date prefix
 *     (user-saved/dec-2--Name.svg, the name the plugin's Download button gives)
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
const USER_SAVED = path.join(ROOT, 'user-saved');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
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

/** "dec-2" -> "Dec 2"; anything else is shown as written. */
function dateLabel(date) {
  const m = /^([a-z]{3})-(\d{1,2})$/i.exec(date);
  if (!m || !MONTHS.includes(m[1].toLowerCase())) return date;
  return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${Number(m[2])}`;
}

const readSvg = (file) => fs.readFileSync(file, 'utf8')
  .replace(/<\?xml[^>]*>\s*/g, '')
  .replace(/<!DOCTYPE[^>]*>\s*/gi, '');

/** `import USER_SAVED from 'virtual:usersaved'` -> [{ date, label, name, svg, mtime }], newest first. */
const userSavedPlugin = {
  name: 'usersaved',
  setup(build) {
    build.onResolve({ filter: /^virtual:usersaved$/ }, () => ({ path: 'usersaved', namespace: 'virtual-usersaved' }));
    build.onLoad({ filter: /.*/, namespace: 'virtual-usersaved' }, () => {
      const items = [];
      const add = (file, date, name) => items.push({
        date,
        label: dateLabel(date),
        name: name.replace(/\.svg$/i, '').trim(),
        svg: readSvg(file),
        mtime: fs.statSync(file).mtimeMs
      });
      if (fs.existsSync(USER_SAVED)) {
        for (const entry of fs.readdirSync(USER_SAVED, { withFileTypes: true })) {
          const full = path.join(USER_SAVED, entry.name);
          if (entry.isDirectory()) {
            for (const f of fs.readdirSync(full)) {
              if (f.toLowerCase().endsWith('.svg')) add(path.join(full, f), entry.name, f);
            }
          } else if (entry.name.toLowerCase().endsWith('.svg')) {
            const m = /^(.+?)--(.+)$/.exec(entry.name);
            add(full, m ? m[1] : 'undated', m ? m[2] : entry.name);
          }
        }
      }
      items.sort((a, b) => b.mtime - a.mtime);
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
    plugins: [preselectedPlugin, userSavedPlugin]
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
  fs.mkdirSync(USER_SAVED, { recursive: true });
  fs.watch(USER_SAVED, { recursive: true }, rebuild);
}
