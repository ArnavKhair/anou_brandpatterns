/** `npm test`: runs every suite at the same time and prints each one's output when it finishes. */
import { spawn } from 'child_process';

const SUITES = ['test-generators.js', 'test-finish.js', 'test-golden.js', 'test-plugin.js'];

const results = await Promise.all(SUITES.map((file) => new Promise((resolve) => {
  const started = Date.now();
  const child = spawn(process.execPath, [file]);
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => {
    console.log(`\n── ${file} (${((Date.now() - started) / 1000).toFixed(1)}s)\n${out.trimEnd()}`);
    resolve({ file, ok: code === 0 });
  });
})));

const failed = results.filter((r) => !r.ok).map((r) => r.file);
console.log(failed.length ? `\n❌ Failed: ${failed.join(', ')}` : '\n✅ All suites passed.');
process.exitCode = failed.length ? 1 : 0;
