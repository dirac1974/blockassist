import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { ids, PublicKey, sdk, sha256 } from '../src/solana';
import type { TownInput } from '../src/town';
import { offline, recorded } from './beacons';
import { jury } from './jury';
import { openPhone, START, type Phone } from './phone';

type Script = NonNullable<TownInput['script']>;
const HOUR = 3600;
/** So many that the person is drawn for twelve of them without waiting for new ones: about one draw in five. */
const MANY = 120;
let phone: Phone;
afterEach(() => phone?.close());

const open = async (script: Script = {}, seed = 7, more: Partial<TownInput> = {}): Promise<void> => { phone = await openPhone(script, seed, false, { problems: 12, ...more }); };
/** What still counts towards the person's limits. */
async function openClaims() {
  const { accounts: [account] } = await phone.town.accounts({ keys: [String(sdk.claimsPda(ids, phone.key.publicKey))] });
  return sdk.decodeClaims(Buffer.from(account!.data, 'base64')).latest;
}
/** Asks until the person is drawn, going on to the next draws if need be. */
async function invitation(): Promise<{ ride: string; draws: number }> {
  for (let draws = 0, i = 0; i < 10; i++) {
    const found = await phone.town.findCase();
    draws += found.draws;
    if (found.ride) return { ride: found.ride, draws };
    if (found.nextAt === null) throw new Error(`no draw: ${found.why}`);
    await phone.town.skip({ ride: null });
  }
  throw new Error('never drawn');
}
/** Two riders come and all drivers: with the person that makes three riders, and everybody on the list of riders gets a seat. */
const roomForMe: Script = { saysYes: (place) => place >= 5 && place < 7, opens: () => true };

describe('the person is the neighbor', () => {
  it('is really drawn, says yes, votes, opens the vote, and the middle answer divides the fare', async () => {
    await open({ ...roomForMe, votes: (seat) => (seat === 0 ? 0 : 10_000) });
    await phone.town.addDollars({ cents: 1 });
    const mine = [phone.info.mint, String(sdk.usdcAta(new PublicKey(phone.info.mint), phone.key.publicKey))];
    expect((await phone.town.news({ after: 0, wait: false })).changed.filter((key) => !mine.includes(key))).toEqual([]); // twelve disputes of others, and not a word
    const { ride, draws } = await invitation();
    expect(draws).toBeGreaterThan(0);
    const { fareCents: fare, rider, driver } = await phone.ride(ride);
    const { invited, claimDeadline } = (await phone.panel(ride))!;
    expect(invited.map(String)).toContain(phone.me);
    expect(Number(claimDeadline)).toBe(await phone.now() + 12 * HOUR);
    const { file } = (await phone.said('invited'))[0]!;
    expect(Object.keys(file).sort()).toEqual(['actual', 'askedCents', 'kind', 'pickupLateMinutes', 'planned', 'plannedSketch', 'sketch', 'statements', 'when']);

    expect(phone.town.hasOpenRides()).toBe(false); // asked, but nothing promised yet
    expect(await jury(phone, ride).claim()).toEqual({ sent: 'done' });
    expect(await jury(phone, ride).claim()).toMatchObject({ sent: 'refused' });
    expect(phone.town.hasOpenRides()).toBe(true); // others count on this person, so the town may not end
    await phone.town.skip({ ride });
    const seat = await jury(phone, ride).seat();
    expect(seat).toBeGreaterThanOrEqual(0);

    const salt = randomBytes(32);
    expect(await jury(phone, ride).open(seat, 2, salt)).toMatchObject({ sent: 'refused' }); // nothing sealed yet
    expect(await jury(phone, ride).seal(2, salt)).toEqual({ sent: 'done' });
    expect(await jury(phone, ride).seal(3, salt)).toMatchObject({ sent: 'refused' }); // once and for all
    await phone.pass(61); // the others answer now as well
    expect((await phone.panel(ride))!.commitments.filter((c) => c !== null)).toHaveLength(3);
    expect(await jury(phone, ride).open(seat, 3, salt)).toMatchObject({ sent: 'refused' }); // not what was sealed
    expect(await jury(phone, ride).open(seat, 2, salt)).toEqual({ sent: 'done' });
    await phone.pass(61);
    const votes = (await phone.panel(ride))!.votes.filter((v) => v !== null).sort();
    const middle = votes[1]! * 0.25;
    const back = Math.round(fare * middle);
    expect(votes).toContain(2);
    expect(await phone.settledBy(ride)).toEqual([`panel ${back} ${fare - back}`]);
    expect([await phone.cents(ride), await phone.cents(phone.me), driver === rider]).toEqual([0, 100_01, false]);
    expect(await openClaims()).toEqual([]);
    expect(phone.town.hasOpenRides()).toBe(false);
  });

  it('says yes and gets no seat, when enough others were drawn before', async () => {
    let seats = 0;
    for (let seed = 1; seed <= 12; seed++) {
      await open({ saysYes: () => true }, seed);
      const { ride } = await invitation();
      await jury(phone, ride).claim();
      await phone.town.skip({ ride });
      const seat = await jury(phone, ride).seat();
      if (seat >= 0) seats += 1;
      else {
        expect((await phone.panel(ride))!.reviewers.filter((k) => k !== null)).toHaveLength(5);
        expect(await openClaims()).toEqual([]); // that yes no longer counts
        expect(await jury(phone, ride).seal(1, randomBytes(32))).toMatchObject({ sent: 'refused' });
        return;
      }
      phone.close();
    }
    throw new Error(`a seat ${seats} times`);
  });

  it('does not answer: the others decide without them', async () => {
    await open({ saysYes: () => true, votes: () => 5000, opens: () => true });
    const { ride } = await invitation();
    await phone.town.skip({ ride });
    expect(await jury(phone, ride).seat()).toBe(-1);
    await phone.until(6 * 24);
    expect((await phone.settledBy(ride))[0]).toMatch(/^panel /);
  });

  it('has a seat and never votes', async () => {
    await open({ saysYes: (place) => place >= 5, votes: () => 5000, opens: () => true });
    const { ride } = await invitation();
    await jury(phone, ride).claim();
    await phone.town.skip({ ride });
    const seat = await jury(phone, ride).seat();
    await phone.town.skip({ ride });
    const { commitments, commitDeadline } = (await phone.panel(ride))!;
    expect(commitments[seat]).toBeNull();
    expect(await phone.now()).toBe(Number(commitDeadline));
    expect(await jury(phone, ride).seal(1, randomBytes(32))).toMatchObject({ sent: 'refused' }); // too late
    await phone.town.skip({ ride });
    expect((await phone.settledBy(ride))[0]).toMatch(/^panel /);
  });

  it('all have answered early: a skip still stops when the time for answers is over, and only then the phone opens', async () => {
    await open({ ...roomForMe, votes: () => 7500 });
    const { ride } = await invitation();
    await jury(phone, ride).claim();
    await phone.town.skip({ ride });
    const seat = await jury(phone, ride).seat();
    const salt = randomBytes(32);
    await jury(phone, ride).seal(2, salt);
    await phone.pass(61);
    const { commitments, commitDeadline } = (await phone.panel(ride))!;
    expect(commitments.filter((c) => c !== null)).toHaveLength(3);
    await phone.pass(61); // the others open at once, as the program allows
    expect((await phone.panel(ride))!.votes.filter((v) => v !== null)).toHaveLength(2);
    expect(await phone.now()).toBeLessThan(Number(commitDeadline));
    const { n } = await phone.town.news({ after: 0, wait: false });
    for (let i = 0; i < 5 && await phone.now() < Number(commitDeadline); i += 1) await phone.town.skip({ ride });
    expect(await phone.now()).toBe(Number(commitDeadline)); // before, a day later, when no vote could be opened any more
    expect((await phone.town.news({ after: 0, wait: false })).n).toBeGreaterThan(n);
    expect(await jury(phone, ride).open(seat, 2, salt)).toEqual({ sent: 'done' });
    expect((await phone.settledBy(ride))[0]).toMatch(/^panel /);
  });

  it('the others end the round before the phone may open: a skip still stops for it, and the vote is taken', async () => {
    await open({ saysYes: (place, round) => round === 1 || (place >= 5 && place < 7), opens: () => true, votes: (_, round) => (round === 0 ? 'cannot_tell' : 7500) });
    const { ride } = await invitation();
    await jury(phone, ride).claim();
    await phone.town.skip({ ride });
    const [seat, salt] = [await jury(phone, ride).seat(), randomBytes(32)];
    await jury(phone, ride).seal(2, salt);
    await phone.pass(122);
    const { votes, commitDeadline } = (await phone.panel(ride))!;
    expect(votes.filter((v) => v !== null)).toHaveLength(1); // of three, so three amounts cannot come together any more
    expect(await phone.now()).toBeLessThan(Number(commitDeadline));
    const { n } = await phone.town.news({ after: 0, wait: false });
    for (let i = 0; i < 5 && await phone.now() < Number(commitDeadline); i += 1) await phone.town.skip({ ride });
    expect(await phone.now()).toBe(Number(commitDeadline));
    expect((await phone.town.news({ after: 0, wait: false })).n).toBeGreaterThan(n);
    expect(await jury(phone, ride).open(seat, 2, salt)).toEqual({ sent: 'done' });
    expect((await phone.panel(ride))!.votes[seat]).toBe(2);
    for (let i = 0; i < 20 && (await phone.settledBy(ride)).length === 0; i += 1) await phone.town.skip({ ride });
    expect((await phone.settledBy(ride))[0]).toMatch(/^panel /); // the next ten decide
  });

  it('after the computer was asleep the town does not pass over what the phone has to do', async () => {
    let real = START;
    await open({ ...roomForMe, votes: () => 7500 }, 7, { realNow: () => real });
    const { ride } = await invitation();
    await jury(phone, ride).claim();
    const { claimDeadline } = (await phone.panel(ride))!;
    await phone.town.practice({ speed: 60 });
    const sleep = async (): Promise<number> => {
      real += 3 * 3600_000; // more than a week of town time
      await phone.town.blockhash();
      return phone.now();
    };
    expect(await sleep()).toBe(Number(claimDeadline));
    const [seat, salt] = [await jury(phone, ride).seat(), randomBytes(32)];
    expect(await jury(phone, ride).seal(2, salt)).toEqual({ sent: 'done' });
    expect(await sleep()).toBe(Number((await phone.panel(ride))!.commitDeadline));
    expect(await jury(phone, ride).open(seat, 2, salt)).toEqual({ sent: 'done' });
    await sleep();
    expect((await phone.settledBy(ride))[0]).toMatch(/^panel /);
  });

  it('voted and never opened it: when the time is over the others count', async () => {
    await open({ saysYes: (place) => place >= 5, votes: () => 7500, opens: () => true });
    const { ride } = await invitation();
    await jury(phone, ride).claim();
    await phone.town.skip({ ride });
    await jury(phone, ride).seal(0, randomBytes(32));
    await phone.pass(200);
    expect((await phone.ride(ride)).state).toBe('panel'); // it waits for the person's vote
    const { commitDeadline, openingDeadline } = (await phone.panel(ride))!;
    await phone.town.skip({ ride });
    expect(await phone.now()).toBe(Number(commitDeadline)); // the time to open it
    await phone.town.skip({ ride });
    expect(await phone.now()).toBe(Number(openingDeadline));
    expect((await phone.settledBy(ride))[0]).toMatch(/^panel /);
  });

  it('nothing the town answers or writes down shows a choice before it is opened', async () => {
    const written: string[] = [];
    const spies = (['log', 'error', 'warn', 'info'] as const).map((how) => vi.spyOn(console, how).mockImplementation((...what) => { written.push(what.map(String).join(' ')); }));
    await open({ saysYes: (place) => place >= 5, votes: () => 7500, opens: () => true });
    const { ride } = await invitation();
    await jury(phone, ride).claim();
    await phone.town.skip({ ride });
    const seat = await jury(phone, ride).seat();
    // Two people who sealed different votes. To the town they look the same but for the seal itself.
    const salt = randomBytes(32);
    await jury(phone, ride).seal(4, salt);
    await phone.pass(100);
    const { key } = await phone.address(ride);
    const sealedOnly = JSON.stringify([
      await phone.town.info(), await phone.town.news({ after: 0, wait: false }), await phone.town.history({ ride }), await phone.town.accounts({ keys: [ride, key] }), written,
    ]);
    for (const how of ['hex', 'base64', 'base64url'] as const) expect(sealedOnly).not.toContain(salt.toString(how));
    expect((await phone.panel(ride))!.votes[seat]).toBeNull();
    const items = (await phone.town.news({ after: 0, wait: false })).items.filter((i) => i.ride === ride);
    expect([...new Set(items.map((i) => i.what))].sort()).toEqual(['drawn', 'invited']);
    // Every way the seal could have been made without the salt gives something else, so it gives nothing away.
    const { disputedAt } = await phone.ride(ride);
    const by = { ride: new PublicKey(ride), disputedAt: BigInt(disputedAt!), round: 0, reviewer: phone.key.publicKey };
    const seen = Buffer.from((await phone.panel(ride))!.commitments[seat]!).toString('hex');
    for (let vote = 0; vote <= 5; vote++) expect(sha256(sdk.voteCommitmentBytes(ids, { ...by, vote, salt: new Uint8Array(32) })).toString('hex')).not.toBe(seen);
    // The played neighbors' choices stay closed as well while the person could still be told of them.
    expect(written).toEqual([]);
    spies.forEach((s) => s.mockRestore());
  });

  it('a case drawn late, and nobody votes: no time for another ten, so the rule decides', async () => {
    await open({ saysYes: () => true, votes: () => null });
    await phone.until(40);
    const { ride } = await invitation();
    const { disputedAt } = await phone.ride(ride);
    for (let i = 0; i < 5 && (await phone.ride(ride)).state === 'panel'; i++) await phone.town.skip({ ride });
    const { commitDeadline } = (await phone.panel(ride))!;
    expect((await phone.said('no_draw')).filter((i) => i.ride === ride)).toMatchObject([{ why: 'too_late', at: Number(commitDeadline) * 1000 }]); // at once
    expect((await phone.said('no_draw')).map((i) => i.ride)).toEqual([ride]); // nothing about problems the person was not asked about
    expect(await phone.panel(ride, 1)).toBeNull();
    expect((await phone.settledBy(ride))[0]).toMatch(/^fallback /);
    expect((await phone.ride(ride)).settledAt).toBe(disputedAt! + 7 * 24 * HOUR);
  });

  it('is first asked in the second round: hears of both draws, because the first ten are passed over', async () => {
    for (let seed = 1; seed <= 8; seed++) {
      await open({ saysYes: () => false }, seed);
      await phone.town.findCase();
      const before = new Set((await phone.said('invited')).map((i) => i.ride));
      await phone.until(4 * 24);
      const later = (await phone.said('invited')).find((i) => !before.has(i.ride));
      if (later) {
        expect(later.round).toBe(1);
        const drawn = (await phone.said('drawn')).filter((i) => i.ride === later.ride);
        expect(drawn.map((d) => d.round)).toEqual([0, 1]);
        const [first, second] = [(await phone.panel(later.ride, 0))!, (await phone.panel(later.ride, 1))!];
        const { rider, driver } = await phone.ride(later.ride);
        const { accounts: [pool] } = await phone.town.accounts({ keys: [String(sdk.poolPda(ids, second.pool))] });
        const again = sdk.repeatDraw(sha256, {
          signature: Buffer.from(drawn[1]!.signature, 'base64'), ride: new PublicKey(later.ride), disputedAt: second.disputedAt, firstRound: first.invited,
          pool: sdk.decodePool(Buffer.from(pool!.data, 'base64')), parties: { rider: new PublicKey(rider), driver: new PublicKey(driver), payer: new PublicKey(phone.info.payer) },
        });
        expect(again.invited.map(String)).toEqual(second.invited.map(String));
        expect(second.invited.map(String)).toContain(phone.me);
        return;
      }
      phone.close();
    }
    throw new Error('never asked in a second round');
  });

  it('all draws are used up: new problems come, and their draws wait for their time', async () => {
    await open({ saysYes: () => false }, 7, { problems: 2 });
    let found = await phone.town.findCase();
    for (let i = 0; found.ride !== null && i < 3; i++) found = await phone.town.findCase();
    expect(found).toMatchObject({ ride: null, why: null });
    const opened = await phone.now();
    const hours = (found.nextAt! / 1000 - opened) / HOUR;
    expect(hours).toBeGreaterThan(25); // a ride, a report, and a day and an hour
    expect(hours).toBeLessThan(31);
    await phone.until(hours - 0.5); // these wait for neighbors already, but their number does not exist yet
    expect(await phone.town.findCase()).toEqual({ draws: 0, ride: null, nextAt: found.nextAt, why: null });
    await phone.town.skip({ ride: null });
    expect(await phone.now()).toBe(found.nextAt! / 1000);
    expect((await phone.town.findCase()).draws).toBeGreaterThan(0);
  });

  it('six at once, and no more', async () => {
    await open({ saysYes: (place) => place >= 5 }, 7, { problems: MANY });
    for (let i = 0; i < 6; i++) expect(await jury(phone, (await invitation()).ride).claim()).toEqual({ sent: 'done' });
    await expect(phone.town.findCase()).rejects.toMatchObject({ code: 'not_now' });
  });

  it('twelve that are not settled, and no more, until they are', async () => {
    // Two riders and two drivers say yes, so with the person there are five at most and everybody gets a seat. One or two of them may have six already.
    await open({ saysYes: (place) => [0, 1, 5, 6].includes(place), votes: () => null }, 7, { problems: MANY });
    const rides: string[] = [];
    for (const hours of [0, 67]) {
      await phone.until(hours); // the first six panels have failed by then, but their rides wait for the seventh day
      for (let i = 0; i < 6; i++) {
        const { ride } = await invitation();
        expect(await jury(phone, ride).claim()).toEqual({ sent: 'done' });
        rides.push(ride);
      }
    }
    await phone.until(134);
    expect(await openClaims()).toHaveLength(12);
    await expect(phone.town.findCase()).rejects.toMatchObject({ code: 'not_now' });
    await phone.until(144);
    expect(await Promise.all(rides.map(async (ride) => (await phone.ride(ride)).state))).toEqual(Array(12).fill('settled'));
    expect(await openClaims()).toEqual([]);
    expect((await phone.town.findCase()).why).not.toBe('not_now');
  });

  it('a search whose number is on its way: everything else is answered, and the search goes on with the number', async () => {
    let comes: (() => void) | null = null;
    const gate = new Promise<void>((done) => { comes = done; });
    await open({}, 7, { beacons: { get: (round) => gate.then(() => recorded.get(round)), forget: () => {} } });
    const search = phone.town.findCase();
    const began = Date.now();
    await phone.town.addDollars({ cents: 100 });
    await phone.takeRide();
    expect(Date.now() - began).toBeLessThan(1500);
    comes!();
    expect((await search).draws).toBeGreaterThan(0);
  });

  it('without internet: says so, and the problems stay ready', async () => {
    await open({}, 7, { beacons: offline });
    expect(await phone.town.findCase()).toEqual({ draws: 0, ride: null, nextAt: null, why: 'offline' });
    expect(await phone.town.findCase()).toMatchObject({ why: 'offline' });
  });

  it('others can neither vote nor say yes for a case they were not asked about', async () => {
    await open();
    const { ride } = await invitation();
    await expect(jury(phone, ride, 1).claim()).rejects.toMatchObject({ code: 'not_now' });
    await expect(phone.act(ride, { call: 'concede' })).rejects.toMatchObject({ code: 'not_now' });
    await expect(phone.tell(ride, { what: 'words', text: 'Hello' })).rejects.toMatchObject({ code: 'not_now' });
  });
});
