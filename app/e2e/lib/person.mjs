// Somebody using the app in one tab: finds things by what they say, as a person does, and looks at every screen.
import assert from 'node:assert/strict';
import { look, outOfSight, SMALL_ON_PURPOSE, still, wordsOnScreen } from './look.mjs';
import { savedFromTown } from './town.mjs';
import { bannedWords, englishLeftovers } from './words.mjs';

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const CONTROLS = ['button', 'link', 'radio', 'switch'];
const MONEY = /\$\d[\d,]*(?:\.\d\d)?/g;
const LARGE = { width: 360, height: 740 };

export const cents = (text) => Math.round(Number(text.replace(/[$,]/g, '')) * 100);

/** The headings that count down while a car is on its way: way.title, trip.title, live.away and live.minutesLeft. */
const COUNTDOWNS = [/^()(\d+) minutes?( to .+)$/, /^(.+ is )(\d+) minutes?( away)$/, /^(A )(\d+) minutos?( de .+)$/, /^(.+ llega en )(\d+) minutos?()$/, /^(Falta)n? (\d+) minutos?()$/];

/** A page with a mark in the place of each time, and its times in minutes. */
function timesOf(text) {
  const minutes = [];
  const rest = text.split(' | ').map((part) => {
    const down = COUNTDOWNS.map((c) => part.match(c)).find(Boolean);
    if (down) minutes.push(Number(down[2]));
    return (down ? `${down[1]}~${down[3]}` : part).replace(/(\d{1,2}):(\d\d)/g, (_, h, m) => {
      minutes.push((Number(h) % 12) * 60 + Number(m));
      return '~'; // so that a time that is gone, or in another place, is noticed
    });
  }).join(' | ');
  return { rest, minutes };
}

/** The app reads its clock once a second, and with the town a car drives on: a time or a countdown can be one minute apart. Everything else has to be equal. */
export function sameToTheMinute(a, b) {
  const [{ rest: ofA, minutes: one }, { rest: ofB, minutes: two }] = [timesOf(a), timesOf(b)];
  if (ofA !== ofB) return false;
  return one.every((minute, i) => [0, 1, 719].includes(Math.abs(minute - two[i])));
}

export class Person {
  taps = 0;

  constructor(page, { run, home, lang = 'en', names = [], look: way, motion }) {
    Object.assign(this, { page, run, home, lang, names, way, motion });
  }

  // --- Finding and doing ---

  /** A control with these words, whatever kind it is. */
  control(name, role) {
    const [first, ...rest] = (role ? [role] : CONTROLS).map((r) => this.page.getByRole(r, { name }));
    return rest.reduce((any, next) => any.or(next), first).filter({ visible: true });
  }

  async tap(name, role) {
    this.run.step(`tap ${name} on ${this.path()}`);
    await this.control(name, role).click();
    this.taps += 1;
  }

  /** Presses "Skip ahead", unless this heading is already there: then false. */
  async skipUnless(heading, skip = 'Skip ahead') {
    await this.control(skip).or(this.heading(heading)).first().waitFor();
    this.run.step(`skip ahead to ${heading} on ${this.path()}`);
    const [source, flags] = heading instanceof RegExp ? [heading.source, heading.flags] : [`^${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, ''];
    const pressed = await this.page.evaluate(([words, how, button]) => {
      const seen = (selector, text) => [...document.querySelectorAll(selector)].findLast((el) => text.test(el.textContent.trim()) && el.checkVisibility());
      if (seen('[role=heading], h1, h2', new RegExp(words, how))) return false;
      seen('[role=button], button', new RegExp(`^${button}$`))?.click();
      return true;
    }, [source, flags, skip]);
    if (pressed) this.taps += 1;
    return pressed;
  }

  /** Taps a button that says it cannot be used yet, to see what it answers. */
  tapUnready(name) { return this.control(name, 'button').click({ force: true }); }

  /** One of the pages at the bottom of the screen. */
  tab(name) { return this.page.getByRole('navigation').getByRole('link', { name, exact: true }).filter({ visible: true }).click(); }

  async write(label, text) {
    this.run.step(`write in ${label} on ${this.path()}`);
    await this.page.getByLabel(label, { exact: true }).and(this.page.locator('input, textarea')).filter({ visible: true }).fill(text);
  }

  has(name, role) { return this.control(name, role).count().then((n) => n > 0); }

  text(words) { return this.page.getByText(words).filter({ visible: true }).first(); }

  async reads(words) { await this.text(words).waitFor(); }

  heading(words) { return this.page.getByRole('heading', { name: words }).filter({ visible: true }).first(); }

  /** Everything written on this page, without the map. */
  allText() {
    return this.page.evaluate(() => {
      const main = [...document.querySelectorAll('[role=main]')].findLast((el) => el.checkVisibility());
      const dialog = document.querySelector('[role=dialog]');
      if (!main) return ''; // between two pages
      const walker = document.createTreeWalker(dialog ?? main, NodeFilter.SHOW_TEXT);
      const parts = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.data.trim() && node.parentElement.checkVisibility({ visibilityProperty: true }) && !node.parentElement.closest('[data-testid="ride-map"], style')) parts.push(node.data.trim());
      }
      return parts.join(' | ');
    });
  }

  /** Does something and waits until the page says something else. */
  async changes(act) {
    const before = await this.allText();
    if (await act() === false) return; // nothing had to be done
    for (const end = Date.now() + 10_000; Date.now() < end;) {
      await this.still();
      const after = await this.allText();
      if (after && after !== before) return;
    }
    assert.fail(`nothing changed on ${this.path()}: ${before.slice(0, 200)}`);
  }

  /**
   * For a check that looks or taps more than once. With the town a ride goes on by itself, however slow this computer is, and
   * somebody may ask this person for help. Then the first look says nothing about the second, and the check is done again.
   * Only if the chain or the cases have really changed meanwhile: otherwise it is the app that is wrong.
   */
  async unlessItGoesOn(check) {
    const { town } = this.run;
    const chain = () => this.page.evaluate(() => {
      const { entries = [], cases = [] } = JSON.parse(localStorage.getItem('blockassist-town.world')) ?? {};
      return JSON.stringify([entries.map(({ id, account }) => [id, account]), cases]);
    });
    for (let again = 2; ; again -= 1) {
      const before = town && await chain();
      try {
        return await check();
      } catch (error) {
        if (!town || again === 0 || await chain() === before) throw error;
      }
    }
  }

  /** Reloads and checks that the page says exactly the same as before. The clock must be held. */
  reloadsTheSame(what) { return this.unlessItGoesOn(() => this.reloadsOnce(what)); }

  async reloadsOnce(what) {
    this.run.step(`reload: ${what}`);
    await this.still();
    const [before, path] = [await this.allText(), this.path()];
    await this.page.reload();
    let after = '';
    for (const end = Date.now() + 8000; Date.now() < end && !sameToTheMinute(after, before);) {
      await this.page.evaluate(() => new Promise(requestAnimationFrame));
      after = await this.allText().catch(() => '');
    }
    if (!sameToTheMinute(after, before)) assert.equal(after, before, `after a reload while "${what}" the page is not the same`);
    assert.equal(this.path(), path, `after a reload while "${what}" the address is not the same`);
  }

  async amounts() { return ((await this.allText()).match(MONEY) ?? []).map(cents); }

  open(path) { return this.page.goto(this.home + path); }

  path() { return new URL(this.page.url()).pathname; }

  async at(path) { await this.page.waitForURL((url) => (path instanceof RegExp ? path.test(url.pathname) : url.pathname === path)); }

  // --- The clock. It is held from the start, so that nothing happens while nobody looks; release it to let things happen by themselves. ---

  hold() { return this.page.evaluate(() => window.e2e.hold()); }
  release() { return this.page.evaluate(() => window.e2e.release()); }

  /** Closes the app and opens it again after this long. */
  async comeBackAfter(ms) {
    if (this.run.town) await this.townGoesOn(ms);
    await this.page.evaluate((x) => window.e2e.later(x), ms);
    await this.knowing(() => this.page.reload());
  }

  /** Opens a page and, with the town, waits until the app has read every ride and the money again: then it asks for news. */
  async knowing(open) {
    const { town } = this.run;
    const knows = town && !town.away() && this.page.waitForRequest((r) => r.url().endsWith('/town') && (r.postData() ?? '').includes('"news"')).catch(() => null);
    await open();
    await knows;
    if (knows) await this.still();
  }

  /** The town has a clock of its own. A skip ends whenever there is something to tell, so it can take a few. */
  async townGoesOn(ms) {
    const { town, entries } = await this.page.evaluate(() => JSON.parse(localStorage.getItem('blockassist-town.world'))) ?? { entries: [] };
    if (!town) return;
    const now = async () => (await this.run.town.ask('news', { town: town.number, after: 0, wait: false })).clock.now;
    const start = await now();
    for (const { id: ride } of entries.filter((e) => e.account && !e.announced.settled)) {
      for (let i = 0; i < 8 && await now() < start + ms - 120_000; i += 1) await this.run.town.ask('skip', { town: town.number, ride });
    }
  }

  /** What the app keeps on this phone. Only to check facts that no screen shows. */
  async saved() {
    if (!this.run.town) return this.page.evaluate(() => JSON.parse(localStorage.getItem('blockassist.practice')));
    return savedFromTown(await this.page.evaluate(() => JSON.parse(localStorage.getItem('blockassist-town.world'))));
  }

  // --- Looking ---

  /** Movement starts a moment after a page opens, so where there is any, watch a little longer. */
  still() { return this.page.evaluate(still, this.motion === 'reduce' ? 4 : 16); }

  /** Where a control is, in whole pixels. */
  async box(name) {
    const { x, y, width, height } = await this.control(name).first().boundingBox();
    return [x, y, width, height].map(Math.round);
  }

  /** Fails unless each of these is completely on the screen, with nothing over it and without scrolling. */
  async inSight(things) {
    for (const [what, where] of Object.entries(things)) {
      this.run.step(`in sight: ${what} on ${this.path()}`);
      const why = await where.filter({ visible: true }).first().evaluate(outOfSight);
      const { width, height } = this.page.viewportSize();
      assert.equal(why, null, `${what} is not in sight at ${width}x${height}: ${why}`);
    }
  }

  /** Waits for the screen with this heading, then looks at it closely. */
  async see(name, heading, options = {}) {
    this.run.step(`see ${name}`);
    await this.heading(heading).waitFor();
    await this.inspect(name, options);
  }

  async inspect(name, { money = false } = {}) {
    const { run, page, way, lang } = this;
    if (!run.firstLook(`${name} ${way} ${lang}`)) return;
    const held = await page.evaluate(() => window.e2e.held());
    await this.hold();
    await this.still();
    const small = SMALL_ON_PURPOSE.map((s) => s.selector);
    const wrong = await page.evaluate(look, { small, large: false });
    wrong.push(...await this.axe());
    const said = await page.evaluate(wordsOnScreen);
    wrong.push(...bannedWords(said, { money }), ...(lang === 'es' ? englishLeftovers(said, this.names) : []));
    await run.picture(page, name, `${way} ${lang}`);
    wrong.push(...await this.inLargeText(name, small));
    if (!held) await this.release();
    for (const problem of wrong) run.wrong(`${name} (${way}, ${lang}): ${problem}`);
  }

  async axe() {
    const { page, run } = this;
    if (!(await page.evaluate(() => Boolean(window.axe)))) await page.evaluate(run.axeSource);
    const found = await page.evaluate(async (tags) => {
      const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'], rules: { 'target-size': { enabled: true }, 'label-content-name-mismatch': { enabled: false } } });
      return violations.map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.map((n) => n.html.replace(/ class="[^"]*"| style="[^"]*"/g, '').slice(0, 110)) }));
    }, AXE_TAGS);
    return found.map((v) => `axe ${v.id} (${v.help}) x${v.nodes.length}: ${v.nodes[0]}`);
  }

  /** The same screen on a narrow phone with the text at 200%. */
  async inLargeText(name, small) {
    const { page, run } = this;
    const usual = page.viewportSize();
    const resize = async (size, font) => {
      await page.setViewportSize(size);
      await page.evaluate((px) => { document.documentElement.style.fontSize = px; window.dispatchEvent(new Event('resize')); }, font);
      await this.still();
    };
    await resize(LARGE, '32px');
    const wrong = await page.evaluate(look, { small, large: true });
    await run.picture(page, `large-text/${name}`, 'large');
    await resize(usual, '');
    return wrong;
  }

  /** How long the message is depends on the driver, and only some lengths were cut off. So try several, not the one the dice gave. */
  async showsWholeMessage(label) {
    const message = await this.page.getByLabel(label, { exact: true }).inputValue();
    for (const more of ['', ' Please.', ' Please call me.', ' Please call me when you can.', ' Please call me when you can, or come to the door.']) {
      await this.write(label, message + more);
      const wrong = await this.inLargeText('help-message', SMALL_ON_PURPOSE.map((s) => s.selector));
      assert.deepEqual(wrong, [], `with ${message.length + more.length} letters in "${label}"`);
    }
  }

  // --- Keyboard ---

  /** Presses Tab until the control with these words has the focus. Every stop on the way must show where it is. */
  async tabTo(name, role) {
    const target = this.control(name, role);
    await target.waitFor();
    const stops = [];
    for (let i = 0; i < 60; i++) {
      await this.page.keyboard.press('Tab');
      const stop = await this.page.evaluate(focusStop);
      stops.push(stop.name);
      if (stop.body) continue; // the browser's own bar, before it starts again at the top
      assert.ok(stop.ring, `no visible focus at "${stop.name}" on ${this.path()}`);
      assert.ok(stop.onScreen, `the focus is off the screen at "${stop.name}" on ${this.path()}`);
      if (await target.evaluate((el) => el === document.activeElement)) return;
    }
    assert.fail(`Tab never reached "${name}" on ${this.path()}. Stops: ${stops.join(' > ')}`);
  }

  async pressOn(name, role) {
    await this.tabTo(name, role);
    await this.page.keyboard.press('Enter');
  }
}

/** Runs in the page: where the keyboard is, and whether anybody can see it. */
function focusStop() {
  const el = document.activeElement;
  if (!el || el === document.body) return { body: true, name: '(page)' };
  const box = el.getBoundingClientRect();
  // A text field draws the ring round its frame, one level up.
  const ring = [el, el.parentElement].some((x) => {
    const at = getComputedStyle(x);
    return at.outlineStyle !== 'none' && parseFloat(at.outlineWidth) >= 3 && !/, 0\)$|transparent/.test(at.outlineColor);
  });
  const x = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2));
  const y = box.top + Math.min(box.height / 2, 20);
  const top = document.elementFromPoint(x, y);
  return {
    name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40), ring,
    onScreen: box.bottom > 0 && box.top < innerHeight && Boolean(top) && (el.contains(top) || top.contains(el)),
  };
}

