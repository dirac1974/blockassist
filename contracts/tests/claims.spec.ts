// jury program: when a claim stops counting towards a reviewer's limits. What it takes to get a seat
// is in draw.spec.ts.

import { Keypair, PublicKey } from '@solana/web3.js';
import { expect } from 'chai';
import { FARE, RideRef } from './ride-bench';
import { BOOKED_AT, DISPUTED_AT, FIRST, JuryBench, OPENING, SEATING, VOTING, sortedPeople } from './jury-bench';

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
      for (const other of [ended.key, Keypair.generate().publicKey]) await refused(b.release(panel, five[0].publicKey, other), 'RideNotWaiting');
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
});

describe('claims under staged disputes', () => {
  // A rider and a driver who work together stage disputes, so that a real one finds nobody free.
  const STAGED = 16;
  const b = new JuryBench();
  const { driver } = b;

  before(() => b.start({ riders: sortedPeople(20), drivers: sortedPeople(20) }));

  it('16 of them block a real panel while they are open; once they end, everybody is free again', async () => {
    const staged: { r: RideRef; claimants: Keypair[] }[] = [];
    const open = new Map<string, number>();
    const free = (kp: Keypair) => (open.get(name(kp)) ?? 0) < 2;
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
    const blocked = (key: PublicKey) => b.reference(key).invited.filter((k) => (open.get(k.toBase58()) ?? 0) < 2).length < 3;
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
    // Five panels in a row with the same person on them.
    const [person] = b.riders;
    const invites = (key: PublicKey) => b.reference(key).invited.slice(0, 2).some((k) => k.equals(person.publicKey));
    for (let i = 0; i < 5; i++) {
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
