// Walks the main pages with the Tab key alone: every control must be reached, and Enter must work it (Space too, unless it is a link).
// Usage, with a build served: node scripts/keyboard-check.mjs http://localhost:8201 [part of a page name]
import { chromium } from 'playwright-core';
import { signIn } from './sign-in.mjs';

const [base = 'http://localhost:8201', only = ''] = process.argv.slice(2);
const AT_ONCE = 4;
const DOWNTOWN = { latitude: 36.16029, longitude: -115.16774 };
const CONTROLS = 'a[href], button, [role=button], [role=link], [role=radio], [role=switch], [role=checkbox], [role=tab]';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** A phone that holds these saved things again each time a page is loaded. */
async function phone(saved = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', permissions: ['geolocation'], geolocation: DOWNTOWN });
  context.setDefaultTimeout(30_000);
  await context.route((to) => to.origin !== new URL(base).origin, (route) => route.abort());
  await context.addInitScript((all) => { sessionStorage.clear(); localStorage.clear(); for (const [k, v] of Object.entries(all)) localStorage.setItem(k, v); }, saved);
  return context;
}
const tap = (page, name) => page.getByRole('button', { name }).or(page.getByRole('link', { name })).filter({ visible: true }).first().click();
const saved = (page) => page.evaluate(() => ({ ...localStorage }));
const heading = (page, name) => page.getByRole('heading', { name }).filter({ visible: true }).first().waitFor();

/** Goes through the app once as each kind of person and keeps what the phone holds on the way. */
async function people() {
  const start = async (role) => {
    const page = await (await phone()).newPage();
    await page.goto(base);
    await tap(page, 'Continue in English');
    await signIn(page);
    await page.getByRole('textbox', { name: 'First name' }).fill('Rosa');
    await tap(page, 'Continue');
    await tap(page, role);
    if (role === 'I need rides') await tap(page, 'Skip for now');
    await tap(page, 'Start practicing');
    return page;
  };
  const rider = await start('I need rides');
  await heading(rider, 'Where to?');
  const fresh = await saved(rider);
  await tap(rider, /^Home/);
  await tap(rider, 'Yes, pick me up here');
  await tap(rider, 'Book this ride');
  for (const next of [/away$|almost here$/, /is here$/, /^On the way/, 'You have arrived.']) { await tap(rider, 'Skip ahead'); await heading(rider, next); }
  const id = new URL(rider.url()).pathname.split('/').pop();
  const arrived = await saved(rider);
  await tap(rider, 'All good, pay the driver');
  await heading(rider, /^Thank you/);
  const paid = await saved(rider);
  await rider.context().close();
  const driver = await start('I drive');
  await heading(driver, 'You are offline');
  const offline = await saved(driver);
  await driver.context().close();
  return { fresh, arrived, paid, offline, id };
}

const who = await people();
const PAGES = [
  ['welcome', {}, '/welcome'],
  ['where to', who.fresh, '/ride'],
  ['pickup', who.fresh, '/ride', [/^Home/], 'Pick you up here?'],
  ['price', who.fresh, '/ride', [/^Home/, 'Yes, pick me up here'], 'Your ride home'],
  ['where to, ride waiting', who.arrived, '/ride'],
  ['done', who.arrived, `/ride/done/${who.id}`],
  ['problem', who.arrived, `/problem/${who.id}`],
  ['safety', who.arrived, `/safety/${who.id}`],
  ['my rides', who.paid, '/rides'],
  ['receipt', who.paid, `/receipt/${who.id}`],
  ['me', who.paid, '/me'],
  ['my places', who.fresh, '/me/places'],
  ['my people', who.fresh, '/me/people'],
  ['my needs', who.fresh, '/me/needs'],
  ['my money', who.fresh, '/me/money'],
  ['help', who.paid, '/help'],
  ['community', who.fresh, '/community'],
  ['review', who.fresh, '/review'],
  ['drive', who.offline, '/drive'],
  ['earnings', who.offline, '/drive/earnings'],
  ['drive setup', who.offline, '/drive-setup'],
  ['me, driving', who.offline, '/me'],
].filter(([name]) => name.includes(only));

/** Runs in the page: the controls people can see, in page order. */
function controlsHere(selector) {
  const list = [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert], [aria-hidden=true]') && el.getClientRects().length > 0);
  window.controls = list;
  return list.map((el) => {
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') ?? (tag === 'a' ? 'link' : tag);
    const checked = el.getAttribute('aria-checked') === 'true';
    const group = role === 'radio' ? [...el.closest('[role=radiogroup]').querySelectorAll('[role=radio]')] : [];
    return {
      role, name: (el.getAttribute('aria-label') || el.innerText || tag).trim().replace(/\s+/g, ' ').slice(0, 50), href: el.getAttribute('href'), outside: el.getAttribute('target') === '_blank' || /^(tel|sms|mailto):/.test(el.getAttribute('href') ?? ''),
      off: el.getAttribute('aria-disabled') === 'true' || el.disabled === true,
      // The page we are on, the answer already given, and answers that the arrow keys reach.
      settled: el.getAttribute('aria-current') === 'page' || (role === 'radio' && checked),
      arrows: role === 'radio' && !checked && (el.tabIndex < 0 || group.some((x) => x.getAttribute('aria-checked') === 'true')),
    };
  });
}

/** Runs in the page: everything a press could change. */
function pageState() {
  const marks = [...document.querySelectorAll('[aria-checked], [aria-expanded], [aria-pressed], [role=dialog]')].map((el) => `${el.getAttribute('role')}${el.getAttribute('aria-checked')}${el.getAttribute('aria-expanded')}${el.getAttribute('aria-pressed')}`);
  return JSON.stringify([location.href, document.body.innerText, marks, { ...localStorage }]);
}

const problems = [];
let pressed = 0;

async function open([, keep, path, taps = [], title]) {
  const page = await (await phone(keep)).newPage();
  await page.goto(base + path);
  await page.waitForSelector('[role=main]');
  for (const name of taps) await tap(page, name);
  if (title) await heading(page, title);
  await page.evaluate(() => document.fonts.ready);
  // Lists and maps arrive a little later: start when the controls have stayed the same for a while.
  for (let last = '', same = 0; same < 3;) {
    await page.waitForTimeout(250);
    const now = JSON.stringify(await page.evaluate(controlsHere, CONTROLS));
    same = now === last ? same + 1 : 0;
    last = now;
  }
  return page;
}

/** Presses Tab until it has been round once. Stops early at control number `target`. */
async function walk(page, target) {
  const reached = new Set();
  for (let i = 0; i < 90; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => window.controls.indexOf(document.activeElement));
    if (at === target) return reached.add(at);
    if (target === undefined && at >= 0 && reached.has(at)) break;
    if (at >= 0) reached.add(at);
  }
  return reached;
}

/** On a phone of its own, so that nothing an earlier press did is left. */
async function pressIt(job, index, control, key) {
  const where = `${job[0]}: ${control.role} "${control.name}"`;
  const page = await open(job);
  let elsewhere = false;
  page.on('popup', (other) => { elsewhere = true; void other.close(); });
  try {
    await page.evaluate(controlsHere, CONTROLS);
    if (!(await walk(page, index)).has(index)) { problems.push(`${where} is not reached with Tab`); return; }
    await page.evaluate(() => {
      window.sameDocument = true;
      const had = document.activeElement;
      window.keys = []; // what the key met, for a press that does nothing
      for (const what of ['keydown', 'keyup', 'click']) document.addEventListener(what, (e) => window.keys.push(`${what} on ${e.target === had ? 'it' : e.target.tagName}${had.isConnected ? '' : ', which was gone'}`), true);
    });
    const before = await page.evaluate(pageState);
    await page.keyboard.press(key);
    pressed += 1;
    const acted = async () => elsewhere || (await page.evaluate(pageState)) !== before;
    for (let i = 0; i < 60 && !(await acted()); i++) await page.waitForTimeout(100);
    if (!(await acted())) problems.push(`${where}: ${key} does nothing (${(await page.evaluate(() => window.keys)).join(', ') || 'no key arrived'})`);
    else if (control.role === 'link' && !control.outside && !(await page.evaluate(() => window.sameDocument === true))) problems.push(`${where}: ${key} loads the whole app again`);
  } catch (e) {
    problems.push(`${where}, ${key}: ${e.message.split('\n')[0]}`);
  } finally { await page.context().close(); }
}

async function check(job) {
  const page = await open(job);
  const controls = await page.evaluate(controlsHere, CONTROLS);
  const reached = await walk(page);
  await page.context().close();
  const tries = [];
  controls.forEach((control, i) => {
    const where = `${job[0]}: ${control.role} "${control.name}"`;
    if (control.role === 'link' && !control.href) problems.push(`${where} has no address`);
    if (control.arrows) return;
    if (!reached.has(i)) { problems.push(`${where} is not reached with Tab`); return; }
    if (control.settled || control.off || /^(tel|sms|mailto):/.test(control.href ?? '')) return; // a call would leave the browser
    if (control.role !== 'radio' && control.role !== 'switch') tries.push([i, control, 'Enter']);
    if (control.role !== 'link') tries.push([i, control, 'Space']);
  });
  for (const [i, control, key] of tries) await pressIt(job, i, control, key);
  console.log(`${job[0]}: ${controls.length} controls, ${tries.length} presses`);
}

const waiting = [...PAGES];
await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let job = waiting.shift(); job; job = waiting.shift()) await check(job).catch((e) => problems.push(`${job[0]}: ${e.message.split('\n')[0]}`)); }));
for (const problem of problems) console.log(`FAIL ${problem}`);
console.log(problems.length ? `${problems.length} problems` : `Every control on ${PAGES.length} pages is reached with Tab and answers its keys (${pressed} presses)`);
process.exit(problems.length ? 1 : 0); // ends Chrome too; here browser.close() sometimes never answers
