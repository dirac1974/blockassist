// Things many journeys do on the way to what they are about.
import assert from 'node:assert/strict';
import { cents } from './person.mjs';

export const DAY = 86_400_000;
/** So long after a ride the driver is paid if nobody says anything. */
export const PAID_AFTER = 3 * DAY;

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

/** The page of a ride that was just booked. With the town a driver says yes after a few seconds, so by now one may be coming. */
export const booked = (p) => p.heading(p.run.town ? /^Looking for a driver$|minutes? away$|is almost here$/ : 'Looking for a driver').waitFor();

/** The question is about the ride as it is, so it closes when a driver says yes meanwhile, and the person asks again. */
export const cancelRide = (p) => p.unlessItGoesOn(async () => {
  await p.tap('Cancel this ride');
  await p.tap('Yes, cancel the ride');
});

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

/** Everything this browser keeps for the app, as it is: with the town and without. */
const kept = (p) => p.page.evaluate(() => ({ ...localStorage, ...Object.fromEntries(Object.entries(sessionStorage).map(([k, v]) => [`this tab: ${k}`, v])) }));
const worldIn = (all) => JSON.parse(all['blockassist-town.world'] ?? all['blockassist.practice']);

/** What a driver's phone knows about the rider of the ride under way, to look for it afterwards with `forgot`. */
export async function whoRides(p) {
  const { id, ride, terms, rider } = worldIn(await kept(p)).entries.findLast((e) => e.side === 'driver');
  const { pickup, dropoff } = terms ?? ride;
  const name = (rider ?? ride.rider).firstName;
  assert.ok(name && pickup.name && dropoff.name, 'the driver does not know who rides, or where');
  return { id: id ?? ride.id, name, places: [pickup.name, pickup.detail, dropoff.name, dropoff.detail].filter(Boolean), spots: [pickup.at, dropoff.at].map((at) => at.join(',')) };
}

/** After a ride: no page of the driver and nothing the browser keeps says who the rider was or where they went. */
export async function forgot(p, { id, name, places, spots }) {
  const all = await kept(p);
  const world = worldIn(all);
  const next = world.request?.id === id ? null : world.request?.id; // the next offer has places of its own, sometimes the same ones
  const drives = JSON.stringify([world.entries.filter((e) => e.side === 'driver' && (e.id ?? e.ride.id) !== next), next ? null : world.request ?? null]);
  for (const secret of [`"${name}"`, ...places, ...spots]) assert.ok(!drives.includes(secret), `still saved after the ride: ${secret}`);
  for (const [key, text] of Object.entries(all)) if (key.startsWith('this tab')) assert.ok(!new RegExp(`\\b${name}\\b`).test(text), `still in ${key}: ${name}`);
  for (const path of ['/drive', '/drive/earnings', '/me/balance', '/help', `/problem/${id}`, `/safety/${id}`, `/receipt/${id}`, `/ride/live/${id}`, `/ride/done/${id}`]) {
    await p.knowing(() => p.open(path));
    await p.heading(/./).first().waitFor();
    await p.still();
    const [shown, besideMap] = await p.page.evaluate(() => {
      const page = document.body.cloneNode(true);
      for (const map of page.querySelectorAll('[data-testid="ride-map"]')) map.remove(); // a map of the town names its best-known places
      return [[document.title, document.body.innerHTML].join(), page.innerHTML];
    });
    assert.ok(!new RegExp(`\\b${name}\\b`).test(shown), `${path} names the rider ${name}: ${await p.allText()}`);
    for (const place of places) assert.ok(!besideMap.includes(place), `${path} says where: ${place}: ${await p.allText()}`);
    assert.ok(!/^\/(receipt|ride)\//.test(p.path()), `${path} opens a page of the rider for the driver`);
  }
}

/** Opening the app erases riders from what the mode it is not in has saved, also if that cannot be read any more. */
export async function cleansTheOther(p) {
  const key = (await kept(p))['blockassist-town.world'] ? 'blockassist.practice' : 'blockassist-town.world';
  const text = '{"entries":[{"side":"driver","id":"ride-1","rider":{"id":"rider-1","firstName":"Rosalinda"},"salt":"abc"}],"half":';
  const before = await p.page.evaluate(([k, t]) => { const was = localStorage.getItem(k); localStorage.setItem(k, t); return was; }, [key, text]);
  await p.open('/me');
  await p.page.waitForFunction((k) => !localStorage.getItem(k)?.includes('Rosalinda'), key, { timeout: 5000 });
  await p.page.evaluate(([k, was]) => (was === null ? localStorage.removeItem(k) : localStorage.setItem(k, was)), [key, before]);
}

/** A driver: from "You are offline" to the end of a ride, at the drop-off or right after it began. Returns what the phone knew about the rider on the way. */
export async function driveOne(p, { early = false } = {}) {
  await p.tap('Go online');
  await nextOffer(p);
  await p.tap(/^Accept/); // a small phone has room for one word
  await p.tap('Skip ahead');
  await p.heading('You are at the pickup').waitFor(); // before that, the app asks whether it is true
  await p.tap('I’m here');
  await type(p, await hearNumber(p));
  await p.heading(/minutes? to go$/).waitFor();
  const rider = await whoRides(p);
  if (!early) {
    await p.tap('Skip ahead');
    await p.heading('You are at the drop-off').waitFor();
  }
  await p.tap('We have arrived');
  if (early) await p.tap('Yes, end it here');
  await p.heading('You earned').waitFor();
  return rider;
}

/** What somebody can read on these pages, with the names of the buttons, in their order. The clock must be held. */
export async function everyPage(p, paths) {
  const said = {};
  for (const path of paths) {
    await p.knowing(() => p.open(path));
    await p.heading(/./).waitFor();
    await p.still();
    said[path] = [p.path(), await p.allText(), await p.page.getByRole('main').filter({ visible: true }).last().ariaSnapshot()];
  }
  return said;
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
