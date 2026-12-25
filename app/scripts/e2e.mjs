// Browser journeys through an exported web build. Usage: npm run e2e [words from a journey's name]
// Build first, with offline maps and an address to hand out: EXPO_PUBLIC_GEO=bundled EXPO_PUBLIC_APP_LINK=https://blockassist.example npm run build:web
//   E2E_DIST=folder     another build            E2E_GEO=live   the build may ask map services (they are blocked here)
//   --town              the app connected to the real programs, each journey with a town of its own (folder town/)
//   E2E_SEED=number     the same dice again      E2E_AT_ONCE=1  one journey at a time
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { NOT_YET } from '../e2e/lib/notYet.mjs';
import { runAll } from '../e2e/lib/run.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const dist = resolve(process.env.E2E_DIST ?? join(app, 'dist'));
const port = Number(process.env.E2E_PORT ?? 8215);
const seed = Number(process.env.E2E_SEED ?? Date.now() % 1_000_000);
const withTown = process.argv.includes('--town');
const only = process.argv.slice(2).filter((a) => a !== '--town').join(' ').toLowerCase();

if (!existsSync(join(dist, 'index.html'))) {
  console.error(`There is no build in ${dist}. Run: EXPO_PUBLIC_GEO=bundled EXPO_PUBLIC_APP_LINK=https://blockassist.example npm run build:web`);
  process.exit(1);
}
const files = readdirSync(join(app, 'e2e/journeys')).sort();
const all = (await Promise.all(files.map(async (f) => (await import(`../e2e/journeys/${f}`)).default))).flat();
const asked = all.filter((j) => j.name.toLowerCase().includes(only) && (withTown || !j.town)); // `town`: about the town itself
// With the town a few journeys have no counterpart yet. They are named with the reason, and the list may only get shorter.
const unknown = Object.keys(NOT_YET).filter((name) => !all.some((j) => j.name === name));
if (unknown.length) throw new Error(`No journey has the name ${unknown.join(', ')} (e2e/lib/notYet.mjs)`);
const skipped = withTown && !process.env.E2E_ALL ? asked.filter((j) => NOT_YET[j.name]) : [];
const journeys = asked.filter((j) => !skipped.includes(j));
if (asked.length === 0) {
  console.error(`No journey is called "${only}". There are:\n${all.map((j) => `  ${j.name}`).join('\n')}`);
  process.exit(1);
}

const server = spawn(process.execPath, [join(app, 'scripts/serve.mjs'), String(port), dist], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((done, failed) => {
  server.stdout.once('data', done);
  server.once('exit', (code) => failed(new Error(`The web server stopped (${code}). Is port ${port} in use?`)));
});
const started = performance.now();
let bad = 1;
const live = process.env.E2E_GEO === 'live';
// Only the real map needs 3D drawing, done here by the processor.
const launch = () => chromium.launch({ channel: 'chrome', args: live ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu'] });
try {
  const { results, screens } = await runAll({
    launch, journeys, seed, url: `http://127.0.0.1:${port}`, shots: join(app, withTown ? 'e2e/shots/town' : 'e2e/shots'), atOnce: Math.min(4, Number(process.env.E2E_AT_ONCE ?? 4)), bundled: !live,
    town: withTown ? { folder: join(app, '../town'), dist, port: port + 20, started: 0 } : null,
  });
  bad = results.filter((r) => r.stopped || r.wrong.length).length;
  console.log(`\n${results.length - bad} of ${results.length} journeys passed, ${screens} pictures, ${((performance.now() - started) / 1000).toFixed(0)} seconds, dice ${seed}`);
  if (skipped.length) console.log(`\nNot with the town yet:\n${skipped.map((j) => `  ${j.name}: ${NOT_YET[j.name]}`).join('\n')}`);
  if (bad) console.log(`To repeat: E2E_SEED=${seed} npm run e2e`);
} finally {
  server.kill();
}
process.exit(bad ? 1 : 0);
