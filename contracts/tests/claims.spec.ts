// jury program: when a claim stops counting towards a reviewer's limits. What it takes to get a seat
// is in draw.spec.ts.

import { Keypair, PublicKey } from '@solana/web3.js';
import { expect } from 'chai';
import { DAY, FARE, RideRef } from './ride-bench';
import { BOOKED_AT, DISPUTED_AT, FIRST, JuryBench, OPENING, SEATING, VOTING } from './jury-bench';

const name = (kp: Keypair) => kp.publicKey.toBase58();

describe('claims', () => {
  const b = new JuryBench();
  const { rider, driver } = b;

  before(() => b.start());
  afterEach(async () => {
    await b.check();
    await b.forgetClaims();
  });

  const refused = (call: Promise<unknown>, error: string) => b.refusedByJury(call, error);
  const counted = async (who: Keypair): Promise<string[]> => {
    const { latest } = await b.jury.account.claims.fetch(b.claims(who.publicKey));
    return latest.map((c: { panel: PublicKey }) => c.panel).filter((key: PublicKey) => !key.equals(PublicKey.default)).map(String);
  };

  it('a claim counts as long as the ride waits for its panel, whatever ride is named; then it goes, once', async () => {
    const r = await b.drawn();
    const [panel, five] = [b.panel(r), await b.seat(r)];
    const ended = await b.drawn();
    await b.act('concede', driver, ended);
    const stays = async () => {
      await refused(b.release(panel, five[0].publicKey, r.key), 'NothingToRelease');
      // A ride that waits for nobody, and an account that is no ride.
      for (const other of [ended.key, b.nextKeypair().publicKey]) await refused(b.release(panel, five[0].publicKey, other), 'RideNotWaiting');
      expect(await counted(five[0])).to.deep.equal([panel.toBase58()]);
    };
    await b.at(FIRST.time + SEATING);
    await stays();
    for (const s of await b.castAll(panel, [2, 2, 2, 2, 2], five)) await b.openVote(panel, s);
    // The votes are open, but the ride still waits for the verdict.
    await stays();
    await b.finalize(r);

    await b.release(panel, five[0].publicKey, r.key);
    expect(await counted(five[0])).to.deep.equal([]);
    await refused(b.release(panel, five[0].publicKey, r.key), 'NothingToRelease');
    // The panel's account is gone: any account may stand for the ride.
    await b.closePanel(panel, r.key);
    await b.release(panel, five[1].publicKey, PublicKey.default);
    await refused(b.release(panel, five[1].publicKey, PublicKey.default), 'NothingToRelease');
    await refused(b.release(PublicKey.default, five[2].publicKey, r.key), 'NothingToRelease');
    expect(await counted(five[2])).to.deep.equal([panel.toBase58()]);
  });

  it('a ride booked again at the same address: the claim on its old panel goes, the one on the new panel stays', async () => {
    // Two disputes a second apart belong to the same beacon. Somebody who is invited to both panels:
    const later = DISPUTED_AT - 1;
    const both = (key: PublicKey) => b.reference(key, 0, later).invited.find((k) => b.reference(key).invited.some((o) => o.equals(k)));
    const roles = [b.admin, b.operator].map(name);
    const r = await b.drawn(FARE, b.rideRef(FARE, (key) => !!both(key) && !roles.includes(both(key)!.toBase58())));
    const person = b.invited(r).find((kp) => kp.publicKey.equals(both(r.key)!))!;
    const old = b.panel(r);
    await b.claim(old, person);
    await b.act('concede', driver, r);
    await b.settles(r, FARE, 0);

    await b.at(BOOKED_AT);
    await b.book(r);
    await b.accept(r);
    await b.act('markArrived', driver, r);
    await b.act('startTrip', rider, r);
    await b.act('endTrip', driver, r);
    await b.at(later);
    await b.dispute(rider, r);
    await b.act('askPanel', rider, r);
    await b.at(FIRST.time);
    await b.draw(r, { disputedAt: later });
    const panel = b.panel(r, 0, later);
    await b.claim(panel, person);
    expect(await counted(person)).to.have.members([old, panel].map(String));

    await refused(b.release(panel, person.publicKey, r.key), 'NothingToRelease');
    await b.release(old, person.publicKey, r.key);
    await b.closePanel(old, r.key);
    await refused(b.release(old, person.publicKey, r.key), 'NothingToRelease');
    await refused(b.release(panel, person.publicKey, r.key), 'NothingToRelease');
    expect(await counted(person)).to.deep.equal([panel.toBase58()]);
  });

  it('six at once and twelve unsettled; the first entry that is 30 days old makes room', async () => {
    const roles = [b.admin, b.operator, b.twice, rider, driver, b.payer].map(name);
    const person = b.riders.find((kp) => !roles.includes(name(kp)))!;
    const invites = (key: PublicKey) => b.reference(key).invited.some((k) => k.equals(person.publicKey));
    const rides: RideRef[] = [];
    for (let i = 0; i < 14; i++) rides.push(await b.disputed(FARE, b.rideRef(FARE, invites)));
    const panels = rides.map((r) => b.panel(r));
    const claimed: number[] = [];
    const claim = async (i: number) => claimed.push((await b.claim(panels[i], person)).units);
    const full = (i: number) => refused(b.claim(panels[i], person), 'TooManySeats');

    await b.at(FIRST.time);
    for (const r of [...rides.slice(0, 6), rides[12]]) await b.draw(r);
    for (let i = 0; i < 6; i++) await claim(i);
    await full(12);
    // Their panels run out of time, but the rides still wait for neighbors.
    const second = FIRST.time + SEATING + VOTING + OPENING;
    await b.at(second - 1);
    for (const r of [...rides.slice(6, 12), rides[13]]) await b.draw(r);
    await full(6);
    await b.at(second);
    for (let i = 6; i < 12; i++) await claim(i);
    await full(13);
    expect(await counted(person)).to.deep.equal(panels.slice(0, 12).map(String));

    // Every recorded beacon belongs to one second, so other times are written into the record.
    const rewrite = async (entry: number, field: 'claimedAt' | 'busyUntil', time: number) => {
      const address = b.claims(person.publicKey);
      const account = (await b.context.banksClient.getAccount(address))!;
      const data = Buffer.from(account.data);
      data.writeBigInt64LE(BigInt(time), 8 + 64 + 48 * entry + (field === 'claimedAt' ? 32 : 40));
      b.context.setAccount(address, { ...account, data });
    };
    for (let i = 6; i < 12; i++) await rewrite(i, 'busyUntil', second);
    await full(13);
    for (const i of [4, 9]) await rewrite(i, 'claimedAt', second - 30 * DAY + 1);
    await full(13);
    await b.wait(1);
    await claim(13);
    expect(await counted(person)).to.deep.equal(panels.slice(0, 12).map((key, i) => String(i === 4 ? panels[13] : key)));

    // Each claim goes by itself, in any order: the first six because too few came, the others once their dispute ends.
    const [held, released] = [[5, 0, 11, 13, 2, 7, 9, 1, 10, 3, 8, 6], [] as number[]];
    for (const [i, n] of held.entries()) {
      if (n >= 6) {
        await refused(b.release(panels[n], person.publicKey, rides[n].key), 'NothingToRelease');
        await b.act('concede', driver, rides[n]);
      }
      released.push((await b.release(panels[n], person.publicKey, rides[n].key)).units);
      expect(await counted(person)).to.have.members(held.slice(i + 1).map((left) => String(panels[left])));
    }
    console.log(`      a claim takes up to ${Math.max(...claimed)} compute units, a release up to ${Math.max(...released)}`);
    expect(Math.max(...claimed, ...released)).to.be.lessThan(100_000);
  });
});

describe('claims under staged disputes', () => {
  // A rider and a driver who work together stage disputes, so that a real one finds nobody free.
  const STAGED = 40;
  const b = new JuryBench();
  const { driver } = b;

  before(() => b.start({ riders: b.newPeople(20), drivers: b.newPeople(20) }));

  it('40 of them block a real panel while they are open; once they end, everybody is free again', async () => {
    const staged: { r: RideRef; claimants: Keypair[] }[] = [];
    const open = new Map<string, number>();
    const free = (kp: Keypair) => (open.get(name(kp)) ?? 0) < 6;
    for (let i = 0; i < STAGED; i++) {
      const r = await b.drawn();
      const claimants = b.invited(r).filter(free);
      for (const person of claimants) {
        await b.claim(b.panel(r), person);
        open.set(name(person), (open.get(name(person)) ?? 0) + 1);
      }
      staged.push({ r, claimants });
    }

    // Almost no real panel would find the three people it needs.
    const blocked = (key: PublicKey) => b.reference(key).invited.filter((k) => (open.get(k.toBase58()) ?? 0) < 6).length < 3;
    const hit = Array.from({ length: 60 }, () => b.rideRef()).filter(({ key }) => blocked(key)).length;
    console.log(`      while they are open, ${hit} of 60 real panels would be blocked`);
    expect(hit).to.be.greaterThan(45);
    const real = await b.drawn(FARE, b.rideRef(FARE, blocked));
    const invited = b.invited(real);
    for (const person of invited.filter((kp) => !free(kp))) await b.refusedByJury(b.claim(b.panel(real), person), 'TooManySeats');

    // Three ways for a staged dispute to end: before the seats are given out, after that, and after
    // that with the panel closed.
    await b.wait(SEATING - 1);
    const [early, late] = [1, 0].map((odd) => staged.filter((_, i) => i % 2 === odd));
    for (const { r } of early) await b.act('concede', driver, r);
    await b.wait(1);
    const seated: RideRef[] = [];
    for (const { r, claimants } of late) {
      if (claimants.length < 3) continue;
      await b.seatPanel(r);
      seated.push(r);
    }
    expect(seated.length).to.be.greaterThan(2);
    for (const { r } of late) await b.act('concede', driver, r);
    for (const r of seated.slice(0, 2)) await b.closePanel(b.panel(r), r.key);

    // Nothing has changed for the reviewers until somebody releases their claims; anyone can.
    const next = await b.disputed();
    await b.at(FIRST.time + SEATING);
    await b.draw(next);
    for (const person of b.invited(next).filter((kp) => !free(kp))) await b.refusedByJury(b.claim(b.panel(next), person), 'TooManySeats');
    for (const { r, claimants } of staged) for (const { publicKey } of claimants) await b.release(b.panel(r), publicKey, r.key);
    for (const person of b.invited(next)) await b.claim(b.panel(next), person);
    await b.wait(SEATING);
    await b.seatPanel(next);
    const { reviewers } = await b.fetchPanel(next);
    expect(reviewers.some((key: PublicKey) => key.equals(PublicKey.default))).to.equal(false);
    await b.check();
  });

  it('disputes that end with a verdict do not use up the month either', async () => {
    await b.forgetClaims();
    // Thirteen panels in a row with the same person on them.
    const [person] = b.riders;
    const invites = (key: PublicKey) => b.reference(key).invited.slice(0, 2).some((k) => k.equals(person.publicKey));
    for (let i = 0; i < 13; i++) {
      const r = await b.drawn(FARE, b.rideRef(FARE, invites));
      const [panel, five] = [b.panel(r), await b.seat(r)];
      expect(five.map(name)).to.include(name(person));
      for (const s of await b.castAll(panel, [1, 1, 1, 1, 1], five)) await b.openVote(panel, s);
      await b.finalize(r);
      for (const { publicKey } of five) await b.release(panel, publicKey, r.key);
    }
    await b.check();
  });
});
