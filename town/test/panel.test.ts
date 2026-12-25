import { publishedAt, type Beacon } from '../src/beacons';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VoteChoice } from '@blockassist/core';
import { ids, PublicKey, sdk, sha256 } from '../src/solana';
import type { TownInput } from '../src/town';
import { openChain } from '../src/chain';
import { offline, recorded } from './beacons';
import { openPhone, START, type Phone } from './phone';

type Script = NonNullable<TownInput['script']>;
const HOUR = 3600;
const DAY = 24 * HOUR;
let phone: Phone;
afterEach(() => phone?.close());

const panel = (id: string, round = 0) => phone.panel(id, round);
const skip = (id: string) => phone.town.skip({ ride: id });

/** A ride whose problem goes to neighbors, reported four hours after the town opened. */
async function atPanel(script: Script, more: Partial<TownInput> = {}) {
  phone = await openPhone({ answers: 'counter', ...script }, 7, false, more);
  const id = await phone.takeRide();
  await phone.until(4);
  await phone.tell(id, { what: 'problem', kind: 'very_late', askedCents: 500, words: 'I missed my appointment.' });
  await phone.act(id, { call: 'open_dispute', cents: 500 });
  await phone.pass(17);
  await phone.act(id, { call: 'ask_panel' });
  const { fareCents: fare, driver, driverOfferCents: offer } = await phone.ride(id);
  return { id, fare, driver, offer: offer! };
}
const money = async (id: string, driver: string) => [await phone.cents(phone.me), await phone.cents(id), await phone.cents(driver)];
/** Skips, as somebody would who only wants to know how it ends, and notes how far the ride was each time. */
async function toTheEnd(id: string): Promise<number> {
  for (let i = 1; i < 40; i++) {
    await skip(id);
    if ((await phone.ride(id)).state === 'settled') return i;
  }
  throw new Error('it never ends');
}

describe('neighbors decide', () => {
  it('a split vote: the middle answer divides the fare', async () => {
    const votes: VoteChoice[] = [0, 10_000, 2500, 7500, 2500];
    const { id, fare, driver } = await atPanel({ saysYes: () => true, votes: (seat) => votes[seat]!, opens: () => true });
    const disputedAt = (await phone.ride(id)).disputedAt!;
    await skip(id);
    expect(await phone.now()).toBe(disputedAt + 25 * HOUR);
    const drawn = (await panel(id))!;
    expect(drawn.invited.filter((k) => k !== null)).toHaveLength(10);
    expect(drawn.invited.map(String)).not.toContain(phone.me);
    expect(drawn.invited.map(String)).not.toContain(driver);

    // The phone can repeat the draw with what the town has told it.
    const { signature, round } = (await phone.said('drawn'))[0]!;
    const pool = sdk.decodePool(Buffer.from((await phone.town.accounts({ keys: [sdk.poolPda(ids, drawn.pool).toBase58()] })).accounts[0]!.data, 'base64'));
    const again = sdk.repeatDraw(sha256, {
      signature: Buffer.from(signature, 'base64'), ride: new PublicKey(id), disputedAt: BigInt(disputedAt), pool, firstRound: null,
      parties: { rider: new PublicKey(phone.me), driver: new PublicKey(driver), payer: new PublicKey(phone.info.payer) },
    });
    expect(round).toBe(0);
    expect(again.invited.map(String)).toEqual(drawn.invited.map(String));

    await skip(id);
    expect(await phone.now()).toBe(disputedAt + 37 * HOUR);
    expect((await panel(id))!.claimed).toEqual(Array(10).fill(true));
    expect((await panel(id))!.reviewers.filter((k) => k !== null)).toHaveLength(5);
    await skip(id);
    const sealed = (await panel(id))!;
    expect(sealed.commitments.every((c) => c !== null)).toBe(true);
    expect(sealed.votes).toEqual(Array(5).fill(null)); // all sealed, none open
    expect((await phone.ride(id)).state).toBe('panel');
    await skip(id);
    expect((await panel(id))!.votes).toEqual([0, 4, 1, 3, 1]);
    const back = Math.round(fare / 4);
    expect(await phone.settledBy(id)).toEqual([`panel ${back} ${fare - back}`]);
    expect(await money(id, driver)).toEqual([100_00 - fare + back, 0, fare - back]);
  });

  it('one never answers: an even number of votes takes the middle of the middle two', async () => {
    const votes: (VoteChoice | null)[] = [0, 5000, null, 10_000, 2500];
    const { id, fare, driver } = await atPanel({ saysYes: () => true, votes: (seat) => votes[seat]!, opens: () => true });
    const disputedAt = (await phone.ride(id)).disputedAt!;
    await toTheEnd(id);
    expect((await panel(id))!.commitments.map((c) => c !== null)).toEqual([true, true, false, true, true]);
    const over = (await phone.ride(id)).settledAt! - disputedAt - 85 * HOUR; // 25 to the draw, 12 for the seats, 48 for the votes
    expect(over).toBeGreaterThan(0); // only when nobody can vote any more
    expect(over).toBeLessThan(HOUR); // and then nobody waits for the one who did not
    const [, held, theirs] = await money(id, driver);
    expect(held).toBe(0);
    expect(Math.abs(fare - theirs! - fare * 0.375)).toBeLessThanOrEqual(1);
  });

  it('fewer than three are opened: ten others are asked, and they decide', async () => {
    const { id, fare, driver } = await atPanel({ saysYes: () => true, votes: (_, round) => (round === 0 ? 0 : 5000), opens: (seat, round) => round === 1 || seat < 2 });
    const disputedAt = (await phone.ride(id)).disputedAt!;
    await toTheEnd(id);
    const [first, second] = [(await panel(id, 0))!, (await panel(id, 1))!];
    expect(first.votes).toEqual([0, 0, null, null, null]);
    expect(second.beacon).toBe(first.redrawBeacon);
    expect(second.claimDeadline).toBe(BigInt(disputedAt + (25 + 66 + 1 + 12) * HOUR));
    const both = [...first.invited, ...second.invited].filter((k) => k !== null).map(String);
    expect(new Set(both).size).toBe(both.length); // nobody twice
    expect((await phone.said('drawn')).map((d) => d.round)).toEqual([0, 1]);
    expect(await money(id, driver)).toEqual([100_00 - fare / 2, 0, fare / 2]);
  });

  it('three cannot tell: that is no decision either', async () => {
    const { id } = await atPanel({ saysYes: () => true, votes: (seat, round) => (round === 0 && seat < 3 ? 'cannot_tell' : 2500), opens: () => true });
    await toTheEnd(id);
    expect((await panel(id, 1))!.votes).toEqual([1, 1, 1, 1, 1]);
    expect((await phone.settledBy(id))[0]).toMatch(/^panel /);
  });

  it('nobody comes, twice: after 7 days the rule decides', async () => {
    const { id, fare, driver, offer } = await atPanel({ saysYes: () => false });
    const disputedAt = (await phone.ride(id)).disputedAt!;
    await toTheEnd(id);
    expect((await phone.ride(id)).settledAt).toBe(disputedAt + 7 * DAY);
    expect(await panel(id, 1)).not.toBeNull();
    expect(await phone.said('no_draw')).toEqual([]); // there were draws, but no panel
    expect(await phone.settledBy(id)).toEqual([`fallback ${offer} ${fare - offer}`]);
    expect(await money(id, driver)).toEqual([100_00 - fare + offer, 0, fare - offer]);
  });

  it('two come: that is too few', async () => {
    const { id } = await atPanel({ saysYes: (place, round) => round === 1 || place < 2 });
    await skip(id);
    await skip(id);
    expect((await panel(id))!.claimed.filter(Boolean)).toHaveLength(2);
    expect((await panel(id))!.reviewers).toEqual(Array(5).fill(null));
    await toTheEnd(id);
    expect((await panel(id, 1))!.reviewers.filter((k) => k !== null)).toHaveLength(5);
  });

  it('without internet the town says so, and after 7 days the rule decides', async () => {
    const { id, offer, fare } = await atPanel({}, { beacons: offline });
    await skip(id);
    expect(await phone.said('no_draw')).toMatchObject([{ ride: id, why: 'offline' }]);
    expect(await panel(id)).toBeNull();
    await skip(id);
    expect(await phone.settledBy(id)).toEqual([`fallback ${offer} ${fare - offer}`]);
  });

  it('a wrong answer instead of the beacon decides nothing', async () => {
    const wrong = { get: async () => ({ signature: Buffer.alloc(64, 7) }), forget: () => {} };
    const { id } = await atPanel({}, { beacons: wrong });
    await skip(id);
    expect(await phone.said('no_draw')).toMatchObject([{ why: 'offline' }]);
    expect(await panel(id)).toBeNull();
  });

  it('a wrong answer first and the right one after it, or none first: the draw is made', async () => {
    let wrong = true;
    const mended = { get: async (round: number) => (wrong ? { signature: Buffer.alloc(64, 7) } : recorded.get(round)), forget: () => { wrong = false; } };
    let { id } = await atPanel({}, { beacons: mended });
    await skip(id);
    expect(await panel(id)).not.toBeNull();
    phone.close();

    let asked = 0;
    const slow = { get: async (round: number) => ((asked += 1) <= 2 ? { missing: 'offline' as const } : recorded.get(round)), forget: () => {} };
    ({ id } = await atPanel({}, { beacons: slow })); // asked once beforehand, once at the draw, and once more
    await skip(id);
    expect(await panel(id)).not.toBeNull();
  });

  /** Numbers that come only when the test lets them, or say that they do not come. */
  function held() {
    const open: ((comes: boolean) => void)[] = [];
    const get = (round: number): Promise<Beacon> => new Promise((done) => { open.push((comes) => { done(comes ? recorded.get(round) : { missing: 'offline' }); }); });
    return { beacons: { get, forget: () => {} }, asked: () => open.length, answer: (comes: boolean) => { open.splice(0).forEach((f) => f(comes)); } };
  }
  /** It must not take longer than a town without draws would. */
  async function quickly<T>(work: Promise<T>, most = 1500): Promise<T> {
    const began = Date.now();
    const got = await work;
    expect(Date.now() - began).toBeLessThan(most);
    return got;
  }

  it('while the number is on its way only this draw waits: another ride goes on, and then the draw is made', async () => {
    const drand = held();
    const { id } = await atPanel({}, { beacons: drand.beacons });
    const { n, clock } = await phone.town.news({ after: 0, wait: false });
    const skipping = phone.town.skip({ ride: id, tapped: { after: n, at: clock.now } });
    const other = await quickly(phone.takeRide());
    expect((await phone.ride(other)).state).toBe('ended');
    await quickly(phone.act(other, { call: 'confirm' }));
    await quickly(phone.town.addDollars({ cents: 100 }));
    expect([(await phone.ride(id)).state, await panel(id), await phone.said('no_draw')]).toEqual(['panel', null, []]);
    drand.answer(true);
    expect(await skipping).toEqual({ skipped: 'done' }); // what others do in the meantime does not make the tap too late
    expect(await panel(id)).not.toBeNull();
  });

  it('the draw is made as soon as the number is there, although nobody asks the town for anything', async () => {
    const drand = held();
    const { id } = await atPanel({}, { beacons: drand.beacons });
    skip(id).catch(() => {});
    await phone.town.blockhash();
    await phone.town.skip({ ride: id }); // both give up after some seconds
    const { n } = await phone.town.news({ after: 0, wait: false });
    const news = phone.town.news({ after: n, wait: true });
    drand.answer(true);
    expect((await quickly(news)).items.map((i) => i.what)).toContain('drawn');
  }, 20_000);

  it('a number that does not come is asked for once more, and then the rule decides', async () => {
    const drand = held();
    const { id } = await atPanel({}, { beacons: drand.beacons });
    const skipping = skip(id);
    await quickly(phone.town.blockhash());
    drand.answer(false);
    await phone.pass(1);
    expect([drand.asked(), await phone.said('no_draw')]).toEqual([1, []]);
    drand.answer(false);
    await skipping;
    expect(await phone.said('no_draw')).toMatchObject([{ ride: id, why: 'offline' }]);
  });

  it('a skip answers after a few seconds although no number has come, and decides nothing', async () => {
    const drand = held();
    const { id } = await atPanel({}, { beacons: drand.beacons });
    await quickly(skip(id), 7500); // the app gives up after 8 seconds
    await quickly(skip(id), 7500);
    expect([(await phone.ride(id)).state, await panel(id), await phone.said('no_draw')]).toEqual(['panel', null, []]);
    drand.answer(true);
    await phone.pass(1);
    expect(await panel(id)).not.toBeNull(); // by itself
  }, 20_000);

  it('no skip for other rides passes over the last moment for a draw whose number is on its way', async () => {
    const drand = held();
    const { id } = await atPanel({}, { beacons: drand.beacons });
    skip(id).catch(() => {});
    const reportedAt = Number((await phone.ride(id)).disputedAt);
    await phone.town.addDollars({ cents: 200_00 });
    for (let day = 0; day < 4; day++) { // each time a day passes, until the ride counts as fine by itself
      const other = await phone.takeRide();
      const skipping = phone.town.skip({ ride: other });
      if (day === 3) drand.answer(true);
      await skipping;
    }
    expect(await phone.now()).toBeGreaterThan(reportedAt + 90 * HOUR);
    expect(await phone.said('no_draw')).toEqual([]);
    expect(await panel(id)).not.toBeNull();
  }, 20_000);

  it('neighbors can still be drawn after twenty rides that nobody said a word about', async () => {
    const published = { get: async (round: number) => (publishedAt(round) * 1000 > START ? { missing: 'not_published' as const } : recorded.get(round)), forget: () => {} };
    phone = await openPhone({ answers: 'counter' }, 7, false, { beacons: published });
    await phone.town.addDollars({ cents: 1000_00 });
    for (let i = 0; i < 20; i++) await skip(await phone.takeRide());
    const id = await phone.takeRide();
    await phone.act(id, { call: 'open_dispute', cents: 500 });
    await phone.act(id, { call: 'ask_panel' });
    await skip(id);
    expect(await phone.said('no_draw')).toEqual([]);
    expect(await panel(id)).not.toBeNull();
  }, 60_000);

  it('stops at once if the panel on the chain is not what the rules say', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Where each part begins in the account: pool, beacon, redraw, invited, claimed, fifth seat, seats, sealed, opened, the three times.
    for (const at of [81, 89, 97, 105, 425, 435, 436, 596, 756, 761, 769, 777]) {
      const chain = openChain();
      let key = '';
      const changed: typeof chain = {
        ...chain,
        accounts: async (keys) => (await chain.accounts(keys)).map((a, i) => {
          if (!a || keys[i] !== key) return a;
          const data = Buffer.from(a.data, 'base64');
          data[at]! ^= 1;
          return { ...a, data: data.toString('base64') };
        }),
      };
      const { id } = await atPanel({}, { chain: changed });
      ({ key } = await phone.address(id));
      await expect(skip(id), `byte ${at}`).rejects.toMatchObject({ code: 'broken' });
      phone.close();
    }
    silent.mockRestore();
  });

  it('the person gives in while neighbors are at work', async () => {
    const { id, fare, driver } = await atPanel({ saysYes: () => true });
    await skip(id);
    await skip(id);
    expect(await phone.act(id, { call: 'concede' })).toEqual({ sent: 'done' });
    expect(await money(id, driver)).toEqual([100_00 - fare, 0, fare]);
    await phone.until(4 * 24);
    expect((await panel(id))!.votes).toEqual(Array(5).fill(null));
  });
});
