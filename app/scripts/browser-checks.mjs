// Serves a gallery build and runs the slower browser checks on it, two at a time. Build first:
//   EXPO_PUBLIC_GEO=bundled EXPO_PUBLIC_UI_GALLERY=1 npx expo export --platform web --output-dir dist-gallery
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const port = '8217';
const url = `http://localhost:${port}`;
const checks = [['keyboard-check.mjs', url], ['focus-check.mjs', url], ['pinpad-check.mjs', url], ['footer-check.mjs', url], ['gallery-shots.mjs', url, 'gallery-shots']];

const server = spawn(process.execPath, [join(here, 'serve.mjs'), port, process.argv[2] ?? 'dist-gallery'], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((done, failed) => { server.stdout.once('data', done); server.once('exit', () => failed(new Error(`Is port ${port} in use?`))); });

const failed = [];
const run = ([script, ...args]) => new Promise((done) => {
  const started = Date.now();
  let output = '';
  const child = spawn(process.execPath, [join(here, script), ...args]);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { output += text; });
  child.once('close', (code) => {
    if (code) failed.push(script);
    console.log(`${code ? 'FAIL' : 'ok  '} ${script} (${Math.round((Date.now() - started) / 1000)} s)\n${code ? output : ''}`);
    done();
  });
});
const lane = async () => { while (checks.length) await run(checks.shift()); };
await Promise.all([lane(), lane()]);
server.kill();
process.exit(failed.length ? 1 : 0);
