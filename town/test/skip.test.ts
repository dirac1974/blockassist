import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { termsHash } from '../../app/src/adapters/town/terms';
import type { Tapped } from '../protocol';
import { jury } from './jury';
import { openPhone, request, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());
const MINUTE = 60_000;

/** What the page shows at this moment. */
async function look(): Promise<Tapped> {
  const { n, clock } = await phone.town.news({ after: 0, wait: false });
  return { after: n, at: clock.now };
}
const now = async (): Promise<number> => (await look()).at;
const state = async (id: string): Promise<string> => (await phone.ride(id)).state;

/** The person drives, and has said yes to a request. */
async function accepted(): Promise<string> {
  const { ride, terms, salt } = await request(phone);
  expect(await phone.act(ride, { call: 'accept_ride', fareCents: terms.fareCents, termsHash: termsHash(Buffer.from(salt, 'base64'), terms) })).toEqual({ sent: 'done' });
  return ride;
}

describe('a skip counts for the page it was tapped on', () => {
  it('and does nothing if the car has arrived by itself since then, at 60 times the speed', async () => {
    phone = await openPhone();
    const id = await phone.book();
    await phone.pass(8);
    await phone.town.practice({ speed: 60 });
    const tapped = await look();
    expect(await state(id)).toBe('on_the_way');
    while (await state(id) === 'on_the_way') await phone.pass(0.1);
    const before = await now();
    expect(await phone.town.skip({ ride: id, tapped })).toEqual({ skipped: 'news' });
    expect(await state(id)).toBe('arrived'); // before, the driver waited the ten minutes in one go and left
    expect(await now() - before).toBeLessThan(MINUTE);
  });

  it('also if it arrives at the very start of the skip, when nobody has been told yet', async () => {
    let real = Date.now();
    phone = await openPhone({}, 7, false, { realNow: () => real });
    const id = await phone.book();
    real += 8000;
    expect(await state(id)).toBe('on_the_way');
    const tapped = await look();
    real += 9 * MINUTE; // the computer was busy; the next call is the skip itself
    expect(await phone.town.skip({ ride: id, tapped })).toEqual({ skipped: 'news' });
    expect(await state(id)).toBe('arrived');
  });

  it('does not let the driver leave while the phone has still to read out the digits, or to say that they are right', async () => {
    phone = await openPhone();
    const id = await phone.book();
    await phone.pass(8);
    while (await state(id) === 'on_the_way') await phone.town.skip({ ride: id });
    const before = await now();
    expect(await phone.town.skip({ ride: id, tapped: await look() })).toEqual({ skipped: 'news' }); // before, ten minutes later the ride was cancelled
    expect(await now()).toBe(before);
    await phone.tell(id, { what: 'digits', digits: '4071' });
    expect(await phone.town.skip({ ride: id, tapped: await look() })).toEqual({ skipped: 'done' });
    expect(await phone.said('digits')).toHaveLength(1);
    expect(await phone.town.skip({ ride: id, tapped: await look() })).toEqual({ skipped: 'news' });
    expect(await state(id)).toBe('arrived');
    for (let i = 0; i < 5; i += 1) await phone.tell(id, { what: 'wrong_digits' });
    while (await state(id) === 'arrived') expect(await phone.town.skip({ ride: id, tapped: await look() })).toEqual({ skipped: 'done' }); // no number can help any more
    expect(await state(id)).toBe('cancelled');
  });

  it('goes on when nothing has happened since', async () => {
    phone = await openPhone();
    const id = await phone.book();
    await phone.pass(8);
    let last: string = '';
    while (await state(id) === 'on_the_way') ({ skipped: last } = await phone.town.skip({ ride: id, tapped: await look() }));
    expect(last).toBe('done');
    expect(await state(id)).toBe('arrived');
  });

  it('counts the time too: the end of the drive is told to nobody, and the driver would lose the ride', async () => {
    phone = await openPhone();
    const ride = await accepted();
    const { at } = await look();
    while ((await phone.town.skip({ ride, tapped: await look() })).skipped !== 'done');
    const { after, at: there } = await look();
    expect(await phone.town.skip({ ride, tapped: { after, at } })).toEqual({ skipped: 'over' }); // tapped while the car was still driving
    expect(await now()).toBe(there);
    expect(await state(ride)).toBe('on_the_way');
  });

  it('the same for the ten minutes at the pickup, after which the driver may leave', async () => {
    phone = await openPhone();
    const ride = await accepted();
    await phone.town.skip({ ride });
    await phone.act(ride, { call: 'mark_arrived' });
    const arrived = (await look()).at;
    for (let i = 0; i < 9 && await now() < arrived + 10 * MINUTE; i += 1) await phone.town.skip({ ride, tapped: await look() });
    const { after, at: free } = await look();
    expect(free - arrived).toBeGreaterThanOrEqual(10 * MINUTE);
    expect(free - arrived).toBeLessThan(11 * MINUTE);
    expect(await phone.town.skip({ ride, tapped: { after, at: arrived } })).toEqual({ skipped: 'over' });
    expect(await now()).toBe(free);
    expect(await state(ride)).toBe('arrived');
  });
});

describe('the same for a problem of others, when the person is the neighbor', () => {
  let opened = 0;
  const only = async (id: string) => (await phone.town.accounts({ keys: [id] })).accounts[0]!.data;
  /** Asked, and has said yes. Nobody else hurries. */
  async function promised(): Promise<string> {
    phone = await openPhone({ saysYes: (place) => place >= 5 && place < 7, votes: () => 5000, opens: () => true }, 7, false, { problems: 12 });
    opened = await phone.now();
    for (let i = 0; i < 10; i += 1) {
      const { ride } = await phone.town.findCase();
      if (ride) {
        expect(await jury(phone, ride).claim()).toEqual({ sent: 'done' });
        return ride;
      }
      await phone.town.skip({ ride: null });
    }
    throw new Error('never drawn');
  }

  it('does nothing if the seats have been given out by themselves since the tap', async () => {
    const ride = await promised();
    const tapped = await look();
    const { claimDeadline } = (await phone.panel(ride))!;
    await phone.until((Number(claimDeadline) - opened) / 3600);
    expect(await jury(phone, ride).seat()).toBeGreaterThanOrEqual(0);
    const before = await look();
    expect(await phone.town.skip({ ride, tapped })).toEqual({ skipped: 'news' }); // before, it took the two days for the answer away
    expect(await look()).toEqual({ ...before, after: before.after + 1 });
  });

  it('nor if the time to answer has run out, which is on no account and told to nobody', async () => {
    const ride = await promised();
    while (await jury(phone, ride).seat() < 0) await phone.town.skip({ ride });
    const { commitDeadline } = (await phone.panel(ride))!;
    const { at } = await look();
    while (await now() < Number(commitDeadline) * 1000) await phone.town.skip({ ride, tapped: await look() });
    const before = await look();
    const account = await only(ride);
    expect(await phone.town.skip({ ride, tapped: { after: before.after, at } })).toEqual({ skipped: 'over' });
    expect([await now(), await only(ride)]).toEqual([before.at, account]);
    expect(await phone.town.skip({ ride, tapped: await look() })).toEqual({ skipped: 'done' }); // tapped on the page of now
    expect(await now()).toBeGreaterThan(before.at);
  });

  it('nor when it waits for the next problems, and there is something new', async () => {
    phone = await openPhone({}, 7, false, { problems: 12 });
    while ((await phone.town.findCase()).ride);
    const tapped = await look();
    await phone.town.addDollars({ cents: 1 });
    const { at } = await look();
    expect(await phone.town.skip({ ride: null, tapped })).toEqual({ skipped: 'news' });
    expect(await now()).toBe(at);
    expect(await phone.town.skip({ ride: null, tapped: await look() })).toEqual({ skipped: 'done' });
    expect(await now()).toBeGreaterThan(at);
  });
});

describe('TOWN_MOST', () => {
  it.each([
    ...['many', '0', '-3', '1.5', ''].map((most) => [most, `TOWN_MOST must be a whole number, 1 or more, not "${most}"`]),
    ...['101', '900'].map((most) => [most, `TOWN_MOST can be 100 at most, not ${most}: every town runs a chain program of its own`]),
  ])('"%s" ends the start with a sentence that says what is wrong', (most, sentence) => {
    const { status, stderr, stdout } = spawnSync(process.execPath, ['--import', 'tsx', 'src/main.ts', '4398'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)), env: { ...process.env, TOWN_MOST: most }, encoding: 'utf8', timeout: 30_000,
    });
    expect(status).toBe(1);
    expect(stderr).toContain(sentence);
    expect(stderr).not.toContain('    at ');
    expect(stdout).not.toContain('running');
  });
});
