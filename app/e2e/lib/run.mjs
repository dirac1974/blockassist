// A small test runner: each journey gets its own browser context, a few run side by side, and a failure leaves a picture.
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Person } from './person.mjs';
import { preparePage } from './phone.mjs';
import { compareWithChain } from './chain.mjs';
import { chooseTown, startTown } from './town.mjs';
import { privateIn } from './words.mjs';

Error.stackTraceLimit = 40; // so that a failure names the line of the journey
const PATIENCE = 12_000; // for one step
const LONGEST = 150_000; // for one journey
const UMC = { latitude: 36.16029, longitude: -115.16774, accuracy: 20 }; // the hospital downtown

export async function runAll({ launch, journeys, url, shots, seed, atOnce, bundled, town = null }) {
  mkdirSync(shots, { recursive: true });
  const require = createRequire(createRequire(import.meta.url).resolve('@axe-core/playwright'));
  const shared = { url, bundled, town, seen: new Set(), pictures: new Set(), axeSource: readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8') };
  const waiting = [...journeys];
  const results = [];
  const worker = async () => {
    const browser = await launch(); // one each: a browser draws all its pages in one process, so sharing it makes everybody wait
    for (let journey = waiting.shift(); journey; journey = waiting.shift()) {
      const result = await runOne({ browser, journey, shared, shots, seed });
      results.push(result);
      report(result);
    }
    // Not closed here: Chrome can take half a minute to leave. Playwright ends it when this script exits.
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, journeys.length) }, worker));
  return { results, screens: shared.pictures.size };
}

async function runOne({ browser, journey, shared, shots, seed }) {
  const started = performance.now();
  const wrong = [];
  const outside = new Set();
  const contexts = [];
  const pages = [];
  const people = [];
  const person1 = () => people[0];
  let step = 'start';
  const town = shared.town && await startTown({ ...shared.town, port: shared.town.port + shared.town.started++, offline: journey.offline, twoGroups: journey.twoGroups });
  const url = town ? town.url : shared.url;

  const run = {
    url,
    town, // null: plain practice
    axeSource: shared.axeSource,
    step(name) { step = name; },
    wrong(text) { wrong.push(text); },
    firstLook(key) { return !shared.seen.has(key) && Boolean(shared.seen.add(key)); },
    async picture(page, name, way) {
      const key = `${name} ${way}`;
      if (shared.pictures.has(key)) return;
      shared.pictures.add(key);
      const folder = /^phone en$|^large$/.test(way) ? '' : `${way.replace(' ', '-')}/`;
      const path = join(shots, `${folder}${name}.png`);
      mkdirSync(dirname(path), { recursive: true });
      await page.screenshot({ path });
    },
    /** A new phone with nothing on it. `home`: the app as if it were published at this address. */
    async person({ home = url, lang = 'en', way = 'phone', location = UMC, motion = 'reduce', names, clock = 'held', chosen = true } = {}) {
      const context = await browser.newContext({
        viewport: way === 'wide' ? { width: 1280, height: 800 } : way === 'small' ? { width: 360, height: 640 } : { width: 390, height: 844 },
        hasTouch: way !== 'wide', colorScheme: way === 'dark' ? 'dark' : 'light', reducedMotion: motion, locale: lang === 'es' ? 'es-US' : 'en-US', timezoneId: 'America/Los_Angeles',
        permissions: location ? ['geolocation'] : [], ...(location ? { geolocation: location } : {}),
      });
      contexts.push(context);
      context.setDefaultTimeout(PATIENCE);
      await context.addInitScript(preparePage, { seed: seed + contexts.length * 7919 + journey.name.length * 104729, startHeld: clock === 'held' });
      if (town && chosen) await context.addInitScript(chooseTown);
      if (home !== url) await context.route((to) => to.origin === home, async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace(home, url) }) }));
      await context.route((to) => to.origin !== url && to.origin !== home, (route) => { outside.add(new URL(route.request().url()).origin); return route.abort(); });
      const tab = async () => {
        const page = await context.newPage();
        pages.push(page);
        watch(page);
        const person = new Person(page, { run, home, lang, look: way, names, motion });
        people.push(person);
        return person;
      };
      const person = await tab();
      person.secondTab = tab;
      person.context = context;
      return person;
    },
  };

  function watch(page) {
    const blocked = (text, from) => !shared.bundled && /ERR_FAILED|Failed to fetch/.test(text) && !from.startsWith(url); // we block these ourselves
    const unreachable = (text) => town?.away() && /ERR_(CONNECTION|EMPTY_RESPONSE|INCOMPLETE)/.test(text);
    page.on('console', (message) => { if (message.type() === 'error' && !unreachable(message.text()) && !blocked(message.text(), message.location().url)) wrong.push(`console error: ${message.text().slice(0, 300)}`); });
    page.on('pageerror', (error) => wrong.push(`page error: ${String(error.stack ?? error).slice(0, 400)}`));
    page.on('response', (answer) => { if (answer.status() >= 400) wrong.push(`${answer.status()} for ${answer.url()}`); });
    page.on('framenavigated', (frame) => { // also when the app only changes the address
      const found = frame === page.mainFrame() && privateIn(frame.url());
      if (found) wrong.push(`${found} in the address ${frame.url()}`);
    });
    page.on('popup', (popup) => wrong.push(`opened another window: ${popup.url()}`));
  }

  let stopped = null;
  let timer;
  try {
    await Promise.race([
      journey.go(run).then(async () => { if (town && !town.away()) await compareWithChain(person1(), town, run); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`took longer than ${LONGEST / 1000} seconds`)), LONGEST); }),
    ]);
  } catch (error) {
    stopped = error;
  }
  clearTimeout(timer);
  if (shared.bundled && outside.size) wrong.push(`asked the outside world, although this build is offline: ${[...outside].join(', ')}`);

  const pictures = [];
  if (stopped) {
    mkdirSync(join(shots, `failed-${seed}`), { recursive: true });
    for (const [i, page] of pages.entries()) {
      const path = join(shots, `failed-${seed}`, `${journey.name.replace(/\W+/g, '-').toLowerCase()}${i ? `-${i + 1}` : ''}.png`);
      await page.screenshot({ path, timeout: 5000 }).then(() => pictures.push(`${path} (${new URL(page.url()).pathname})`), () => {});
    }
  }
  await Promise.all(contexts.map((c) => c.close().catch(() => {})));
  if (town) {
    await town.stop();
    if (town.broke()) wrong.push(`the town stopped: ${town.broke()}`);
  }
  return { name: journey.name, step, stopped, wrong: [...new Set(wrong)], pictures, seconds: (performance.now() - started) / 1000 };
}

function report({ name, step, stopped, wrong, pictures, seconds }) {
  const ok = !stopped && wrong.length === 0;
  const lines = [`${ok ? 'ok  ' : 'FAIL'} ${name} (${seconds.toFixed(1)} s)`];
  if (stopped) {
    const where = String(stopped.stack).split('\n').find((line) => line.includes('/journeys/'))?.trim() ?? '';
    lines.push(`     stopped at "${step}": ${String(stopped.message).replace(/\x1b\[\d+m/g, '').trim().replaceAll('\n', '\n       ')}`, `     ${where}`, ...pictures.map((p) => `     picture: ${p}`));
  }
  for (const problem of wrong) lines.push(`     - ${problem}`);
  console.log(lines.join('\n'));
}
