// What axe cannot see: where the focus goes when a page moves on by itself, what is read out, and what Back does. About a minute.
// Usage, with a build served: node scripts/focus-check.mjs http://localhost:8201
import { chromium } from 'playwright-core';
import { signIn } from './sign-in.mjs';

const [base = 'http://localhost:8201'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];
const check = (ok, what, seen = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !seen ? '' : `: ${seen}`}`); if (!ok) problems.push(what); };

async function phone() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', permissions: ['geolocation'], geolocation: { latitude: 36.16029, longitude: -115.16774 } });
  context.setDefaultTimeout(30_000);
  await context.route((to) => to.origin !== new URL(base).origin, (route) => route.abort());
  // Keeps what enters a live region that was already on the page. Browsers skip a region that is born with its words.
  await context.addInitScript(() => {
    window.said = [];
    const known = new WeakSet();
    new MutationObserver((changes) => {
      const regions = new Set(changes.map(({ target }) => (target.nodeType === 1 ? target : target.parentElement)?.closest('[aria-live]')).filter(Boolean));
      for (const region of regions) if (known.has(region) && region.textContent) window.said.push(region.textContent);
      for (const region of document.querySelectorAll('[aria-live]')) known.add(region);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  const page = await context.newPage();
  const control = (name) => page.getByRole('button', { name }).or(page.getByRole('link', { name })).filter({ visible: true }).first();
  return {
    page,
    control,
    async press(name) { await control(name).focus(); await page.keyboard.press('Enter'); },
    /** Somebody or something else acts: the focus stays where it was. */
    happens: (name) => control(name).evaluate((el) => el.click()),
    heading: (name) => page.getByRole('heading', { name }).filter({ visible: true }).first().waitFor(),
    focus: () => page.evaluate(() => { const el = document.activeElement; return el === document.body ? 'nothing' : `${el.getAttribute('role') ?? el.tagName} "${(el.getAttribute('aria-label') ?? el.textContent).slice(0, 40)}"`; }),
    async atHeading(what) {
      await page.waitForTimeout(400);
      const focus = await this.focus();
      check(focus.startsWith('heading'), what, `the focus is on ${focus}`);
    },
    async says(words, what) {
      const heard = await page.waitForFunction((w) => window.said.some((text) => text.includes(w)), words, { timeout: 15_000 }).then(() => true, () => false);
      check(heard, what, heard ? '' : JSON.stringify(await page.evaluate(() => window.said)));
    },
    async start(role) {
      await page.goto(base);
      await this.heading(/^A ride at one/);
      await this.press('Continue in English');
      await this.heading('What is your cell phone number?');
      await this.atHeading('after choosing the language');
      await signIn(page);
      await this.heading('What is your first name?');
      await this.atHeading('after signing in');
      await page.getByRole('textbox', { name: 'First name' }).fill('Rosa');
      await this.press('Continue');
      await this.press(role);
      if (role === 'I need rides') await this.press('Skip for now');
      await this.press('Start practicing');
    },
  };
}

async function rider() {
  const p = await phone();
  await p.start('I need rides');
  await p.heading('Where to?');
  const book = async () => { await p.press(/^Home/); await p.press('Yes, pick me up here'); await p.press('Book this ride'); await p.heading('Looking for a driver'); };
  await book();
  await p.press('Cancel this ride');
  await p.press('Yes, cancel the ride');
  await p.heading('You cancelled this ride');
  await p.atHeading('after confirming a cancellation');
  await p.press('Back to the start');
  await p.heading('Where to?');

  // The map for choosing a spot: its ring must be seen over the map's own layers.
  await p.press(/^Home/);
  await p.heading('Pick you up here?');
  await p.press('Choose another place');
  await p.press('Point to it on the map');
  const map = p.page.getByRole('group', { name: /arrow keys/ }).filter({ visible: true });
  const box = await map.boundingBox();
  const edge = () => p.page.screenshot({ clip: { x: box.x, y: box.y + 120, width: 7, height: 60 } });
  await p.page.waitForTimeout(1500);
  const before = await edge();
  for (let i = 0; i < 12 && !(await map.evaluate((el) => el === document.activeElement)); i++) await p.page.keyboard.press('Tab');
  await p.page.waitForTimeout(200);
  check(await map.evaluate((el) => el === document.activeElement) && !before.equals(await edge()), 'the map shows its focus ring');
  await p.page.goto(`${base}/ride`);
  await p.heading('Where to?');

  await book();
  await p.control('Cancel this ride').focus();
  for (const next of [/away$|almost here$/, /is here$/]) { await p.happens('Skip ahead'); await p.heading(next); }
  await p.says('Tell your driver this number', 'the number is read out');
  const old = () => p.page.evaluate(() => [...document.querySelectorAll('[aria-live]')].some((el) => el.textContent.includes('Tell your driver this number')));
  await p.page.waitForTimeout(5500);
  check(!(await old()), 'old news leaves the page after a few seconds');
  // The driver types the number after 8 to 12 seconds anyway. On a slow computer that has happened by now, and one more skip would pass over the whole trip.
  await p.page.evaluate(() => {
    const seen = (selector, words) => [...document.querySelectorAll(selector)].find((el) => words.test(el.textContent) && el.checkVisibility());
    if (seen('[role=heading], h1', /is here$/)) seen('[role=button], button', /^Skip ahead$/)?.click();
  });
  await p.heading(/^On the way/);
  await p.atHeading('when the ride starts and its button is gone');
  await p.page.context().close();
}

async function driver() {
  const p = await phone();
  await p.start('I drive');
  await p.press('Go online');
  await p.control('No thanks').waitFor();
  await p.says('New ride, open for', 'an offer says first how long it is open');
  await p.press('No thanks');
  await p.says('There is no penalty', 'a notice that just appeared is read out');
  await p.press('Accept this ride');
  await p.press('Skip ahead');
  await p.says('You are at the pickup', 'arriving at the pickup is read out');
  await p.press('I’m here');
  await p.press(/is here$/);
  await p.control('1').waitFor();
  const pin = (await p.page.locator('[role=img]').filter({ visible: true, hasText: /\d{4}/ }).first().innerText()).match(/\d{4}/)[0];
  for (const digit of pin === '1234' ? '4321' : '1234') await p.press(digit);
  await p.page.getByRole('alert').filter({ hasText: 'did not match' }).waitFor();
  const focus = await p.focus();
  check(/^button "\d"$/.test(focus), 'the focus stays on the pad after a wrong number', `it is on ${focus}`);
  for (const digit of pin) await p.press(digit);
  await p.heading(/to go$/);
  await p.atHeading('when the right number starts the ride');
  await p.press('Skip ahead');
  await p.says('You are at the drop-off', 'arriving at the drop-off is read out');
  await p.page.context().close();
}

/** The browser's Back closes what lies over the page, and only that; after it Back leads where it always led. */
async function back() {
  const p = await phone();
  await p.start('I need rides');
  await p.heading('Where to?');
  const goBack = async () => { await p.page.evaluate(() => window.history.back()); await p.page.waitForTimeout(700); };
  // The address and what is drawn are two things: the router can leave a page while its address stays.
  const seen = async () => {
    const titles = await p.page.locator('h1').filter({ visible: true }).allInnerTexts();
    return `${await p.page.getByRole('dialog').filter({ visible: true }).count()} sheets, "${titles.join('|').replaceAll('\n', ' ')}" at ${new URL(p.page.url()).pathname}`;
  };
  const expect = async (wanted, what) => { const now = await seen(); check(now === wanted, what, `${now} instead of ${wanted}`); };

  // A view that takes the place of a page, then a page that was reached from another one.
  await p.press(/^Home/);
  await p.heading('Pick you up here?');
  await p.press('Choose another place');
  await p.press('Point to it on the map');
  await p.heading('Move the map to your spot');
  await goBack();
  await expect('0 sheets, "Where should we pick you up?" at /ride/pickup', 'Back closes the map view');
  await goBack();
  await expect('0 sheets, "Pick you up here?" at /ride/pickup', 'Back closes the list of places');
  await goBack();
  await expect('0 sheets, "Where to?" at /ride', 'then Back goes back one page');

  for (const how of ['reached from another page', 'opened as the first page']) {
    if (how === 'opened as the first page') { await p.page.goto('about:blank'); await p.page.goto(`${base}/me`); } else await p.page.getByRole('link', { name: 'Me', exact: true }).click();
    await p.heading('Rosa');
    const me = await seen();
    for (const time of ['first', 'second']) {
      await p.press(/^Language/);
      await p.page.getByRole('dialog').waitFor();
      await goBack();
      await expect(me, `Back closes a sheet and stays (${how}, ${time} time)`);
    }
  }
  const me = await seen();
  await p.press(/^My places/);
  await p.page.waitForURL('**/me/places');
  await goBack();
  await expect(me, 'after that, Back still goes back one page');
  await goBack();
  check(p.page.url() === 'about:blank', 'and from the first page it leaves', p.page.url());
  await p.page.context().close();
}

const WAYS = { rider, driver, back };
for (const [i, end] of (await Promise.allSettled(Object.values(WAYS).map((way) => way()))).entries()) if (end.status === 'rejected') check(false, `the whole way of "${Object.keys(WAYS)[i]}"`, String(end.reason).split('\n').slice(0, 3).join(' '));
console.log(problems.length ? `${problems.length} problems` : 'Focus and announcements are right');
process.exit(problems.length ? 1 : 0); // ends Chrome too; browser.close() sometimes never answers
