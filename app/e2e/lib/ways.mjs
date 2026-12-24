// Things many journeys do on the way to what they are about.
import assert from 'node:assert/strict';
import { cents } from './person.mjs';

export const DAY = 86_400_000;

export const ON_THE_WAY = /minutes? away$|is almost here$/;
export const HERE = /is here$/;
/** How a panel's decision is titled. With $0 back there is no "decided", only what it means. */
export const DECIDED = /^Your neighbors decided$|^No money goes back$|^A fixed rule settled it$/;

/** From "What is your cell phone number?" to signed in, or to the first name for somebody new. */
export async function signIn(p, { phone = '702 555 0134', email = null } = {}) {
  if (email) await p.tap('Use my email instead');
  await p.write(email ? 'Email address' : 'Cell phone number', email ?? phone);
  await p.tap('Continue');
  await typeCode(p, await readCode(p));
}

/** The code that only practice shows on the page. */
export async function readCode(p) {
  const said = await p.page.getByRole('img', { name: /^(Your code|Su código): / }).filter({ visible: true }).getAttribute('aria-label');
  return said.match(/\d/g).join('');
}

export async function typeCode(p, code) {
  await p.write('Your code', code);
  await p.tap('Continue');
}

/** First visit, without looking around. Ends on the first page of a rider or a driver. */
export async function moveIn(p, { name = 'Ana', drives = false, ...contact } = {}) {
  await p.open('/');
  await p.tap('Continue in English');
  await signIn(p, contact);
  await p.write('First name', name);
  await p.tap('Continue');
  await p.tap(drives ? 'I drive' : 'I need rides');
  if (!drives) await p.tap('Skip for now');
  await p.tap('Start practicing');
  await p.heading(drives ? 'You are offline' : 'Where to?').waitFor();
}

/** From "Where to?" to a booked ride home. Returns the ride's id. */
export async function bookHome(p) {
  await p.tap(/^Home/);
  await p.tap('Yes, pick me up here');
  await p.tap('Book this ride');
  await p.at(/^\/ride\/live\/[^/]+$/); // not its heading: when time goes faster, a driver may have said yes before anybody looks
  return p.path().split('/').at(-1);
}

/**
 * Presses "Skip ahead" until the ride shows this heading. It looks and presses in one go: with the town a ride also goes on
 * by itself, and one more skip would pass over the whole trip.
 */
export async function skipTo(p, heading) {
  for (let i = 0; i < 6; i++) {
    await p.changes(() => p.skipUnless(heading));
    if (await p.heading(heading).count()) return;
  }
  throw new Error(`Skipping ahead never led to "${heading}"`);
}

/** Books a ride home and skips to its end. Returns the ride's id. */
export async function rideHome(p, end = 'You have arrived.') {
  const id = await bookHome(p);
  await skipTo(p, end);
  return id;
}

export const OFFER = 'You earn';
export const ASK = /^Ask .*for the number$/;

/** A driver: lets time pass until the next ride is offered. */
export async function nextOffer(p) {
  await p.release();
  await p.heading(OFFER).waitFor();
  await p.hold();
  return (await p.amounts())[0];
}

/** From "You are at the pickup" to the four numbers the rider reads out. */
export async function hearNumber(p) {
  await p.tap(HERE);
  await p.heading(ASK).waitFor();
  await p.release();
  const said = await p.page.getByRole('img', { name: /my number is/ }).getAttribute('aria-label');
  await p.hold();
  return said.match(/\d/g).join('');
}

export async function type(p, digits) {
  for (const digit of digits) await p.page.getByRole('button', { name: digit, exact: true }).click();
}

/** On the Me page: what the next practice ride will be like. */
export async function nextRide(p, kind) {
  await p.tab('Me');
  await p.tap(/^Your next ride/);
  await p.tap(kind, 'radio');
  await p.tap('Close');
  await p.tab('Ride');
  await p.heading('Where to?').waitFor();
}

/** Opens My money and checks that its lines add up to what can be spent. */
export async function myMoney(p) {
  await p.knowing(() => p.open('/me/balance'));
  await p.heading('My money').waitFor();
  while (await p.has('Show older ones')) await p.changes(() => p.tap('Show older ones'));
  const text = await p.allText();
  const [, free, held] = text.match(/You can spend \| (\$[\d,.]+) \| Set aside for rides \| (\$[\d,.]+)/) ?? assert.fail(`no balance in: ${text}`);
  const changes = [...text.matchAll(/([+−])(\$[\d,.]+)/g)].map(([, sign, amount]) => (sign === '+' ? 1 : -1) * cents(amount));
  assert.equal(changes.reduce((a, b) => a + b, 0), cents(free), `the lines do not add up to ${free}: ${text}`);
  return { free: cents(free), held: cents(held), text };
}

export async function signOut(p) {
  await p.open('/me');
  await p.tap('Sign out');
  await p.tap('Yes, sign out');
  await p.at('/welcome');
  await p.heading('What is your cell phone number?').waitFor();
}

export const ASKED = 'Your neighbors need a fair decision';

/** The list with a case on it. With the town one comes only when the lot falls on this person; "Skip ahead" goes on to the next draw. */
export async function untilAsked(p) {
  await p.open('/review');
  for (let i = 0; p.run.town && i < 60; i += 1) {
    await p.control('Skip ahead').or(p.heading(ASKED)).first().waitFor();
    if (await p.heading(ASKED).count()) break;
    await p.skipUnless(ASKED); // the invitation may come at this very moment
    await Promise.race([p.heading(ASKED).waitFor().catch(() => {}), new Promise((done) => { setTimeout(done, 700); })]);
  }
  await p.heading(ASKED).waitFor();
}
