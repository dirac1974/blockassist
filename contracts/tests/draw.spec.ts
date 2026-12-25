// jury program: the random draw, and who gets a seat. The lists are in lists.spec.ts, votes and
// verdicts in jury.spec.ts. scripts/devnet/cluster-policy.ts looks for the name of the first suite.

import { PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { DAY, FARE, HOUR, MINUTE, RideRef } from './ride-bench';
import {
  BOOKED_AT,
  DISPUTED_AT,
  FIRST,
  JuryBench,
  LAST,
  NO_KEY,
  REDRAW,
  REJECTED,
  SEATING,
  VOTING,
  compare,
  keysOf,
} from './jury-bench';

describe('a random draw of the reviewers', () => {
  const b = new JuryBench();
  const { rider, driver, payer, attacker, operator, twice } = b;

  before(() => b.start());
  afterEach(async () => {
    await b.check();
    await b.forgetClaims();
  });

  const refused = (call: Promise<unknown>, name: string) => b.refusedByJury(call, name);
  const texts = (keys: PublicKey[]) => keys.map(String);

  async function expectDrawnAsReference(r: RideRef, round = 0, bench = b): Promise<void> {
    const panel = await bench.fetchPanel(r, round);
    const reference = bench.reference(r.key, round);
    expect(texts(panel.invited)).to.deep.equal(texts(reference.invited));
    expect(panel.fifthIsRider).to.equal(reference.fifthIsRider);
  }

  describe('draw_panel', () => {
    it('anyone submits the beacon; who is invited follows from it and the lists, not from the caller', async () => {
      for (const caller of [attacker, rider, payer]) {
        const r = await b.disputed();
        await b.at(FIRST.time);
        if (caller !== payer) await b.send([SystemProgram.transfer({ fromPubkey: b.admin.publicKey, toPubkey: caller.publicKey, lamports: 20_000_000 })]);
        await b.draw(r, { payer: caller });
        await expectDrawnAsReference(r);
        const panel = await b.fetchPanel(r);
        const deadlines = [panel.claimDeadline, panel.commitDeadline, panel.openingDeadline].map((t) => t.toNumber() - FIRST.time);
        expect(deadlines).to.deep.equal([12 * HOUR, 60 * HOUR, 66 * HOUR]);
        expect([panel.beacon, panel.redrawBeacon].map(String)).to.deep.equal([FIRST.round, REDRAW.round]);
        expect(panel.payer.equals(caller.publicKey)).to.equal(true);
        expect(texts(panel.reviewers)).to.deep.equal(Array(5).fill(NO_KEY.toBase58()));
      }
    });

    it('no instruction takes a reviewer: keys are arguments only for roles and for whole lists', () => {
      const withKeys = b.jury.idl.instructions.filter((ix) => JSON.stringify(ix.args).includes('pubkey')).map((ix) => ix.name);
      expect(withKeys.sort()).to.deep.equal(['addToPool', 'initializeConfig', 'proposeAdmin', 'proposeApprover', 'proposeOperator']);
    });

    it('takes one beacon only: refuses another number and every changed signature', async () => {
      expect(REJECTED.round).to.equal(FIRST.round);
      expect(REJECTED.signatures.length).to.equal(13);
      const r = await b.disputed();
      await b.at(FIRST.time);
      for (const other of [REDRAW, LAST]) await refused(b.draw(r, { signature: other.signature }), 'WrongBeacon');
      for (const { signature } of REJECTED.signatures) await refused(b.draw(r, { signature: Buffer.from(signature, 'hex') }), 'WrongBeacon');
      // The number follows from the dispute: the right signature is wrong for a dispute a second later.
      await b.at(BOOKED_AT + 1);
      const later = await b.rideIn('panel');
      await b.at(FIRST.time + 3);
      await refused(b.draw(later, { pool: 1, nextPool: null, disputedAt: DISPUTED_AT + 1 }), 'WrongBeacon');
      await b.draw(r);
    });

    it('draws once for each round of a dispute', async () => {
      const r = await b.drawn();
      const { invited } = await b.fetchPanel(r);
      await refused(b.draw(r), 'AlreadyInUse');
      await refused(b.draw(r, { payer: attacker }), 'AlreadyInUse');
      expect(texts((await b.fetchPanel(r)).invited)).to.deep.equal(texts(invited));
    });

    it('passes over the rider, the driver and whoever paid for the ride', async () => {
      // All three are in both lists. For each of them, a ride whose numbers hit them.
      for (const barred of [rider, driver, payer]) {
        const key = barred.publicKey.toBase58();
        const r = await b.drawn(FARE, b.rideRef(FARE, (ride) => b.reference(ride).passedOver.has(key)));
        await expectDrawnAsReference(r);
        expect(texts((await b.fetchPanel(r)).invited)).not.to.include(key);
      }
    });

    it('a change of admin or operator after the beacon is out does not change who is invited', async () => {
      const roles = texts([b.admin.publicKey, operator.publicKey]);
      const both = (ride: PublicKey) => roles.every((key) => texts(b.reference(ride).invited).includes(key));
      const r = await b.disputed(FARE, b.rideRef(FARE, both, true));
      const [first, second] = b.invited(r).filter((kp) => !roles.includes(kp.publicKey.toBase58()));
      await b.at(FIRST.time);
      try {
        b.writeJuryConfig(2, 0, { operator: first.publicKey, admin: second.publicKey });
        await b.draw(r);
        await expectDrawnAsReference(r);
      } finally {
        b.writeJuryConfig();
      }
      // Being invited is all that the admin and the operator get.
      for (const person of [b.admin, operator]) await refused(b.claim(b.panel(r), person), 'Unauthorized');
    });

    it('invites somebody who is in both lists once', async () => {
      const key = twice.publicKey.toBase58();
      const r = await b.drawn(FARE, b.rideRef(FARE, (ride) => b.reference(ride).passedOver.has(key)));
      await expectDrawnAsReference(r);
      expect(texts((await b.fetchPanel(r)).invited).filter((k) => k === key).length).to.equal(1);
    });

    it('uses the lists that were public 72 hours before booking, and no others', async () => {
      const r = await b.disputed();
      await b.at(FIRST.time);
      await refused(b.draw(r, { pool: 1, nextPool: null }), 'WrongPool'); // public one second too short
      await refused(b.draw(r, { nextPool: null }), 'WrongPool'); // does not say that there is a newer one
      await refused(b.draw(r, { nextPool: 0 }), 'WrongPool');
      // The same bytes in an account that is not the program's.
      const copy = b.nextKeypair().publicKey;
      const { data } = (await b.context.banksClient.getAccount(b.pool(0)))!;
      b.context.setAccount(copy, { lamports: 1_000_000_000, data: Buffer.from(data), owner: SystemProgram.programId, executable: false });
      await refused(b.draw(r, { accounts: { pool: copy } }), 'AccountOwnedByWrongProgram');
      await b.draw(r);

      // Booked one second later, the newer lists apply. The beacon shows that they were taken.
      await b.at(BOOKED_AT + 1);
      const later = await b.rideIn('panel');
      const disputedAt = DISPUTED_AT + 1;
      await b.at(FIRST.time + 3);
      await refused(b.draw(later, { disputedAt }), 'WrongPool');
      await refused(b.draw(later, { pool: 1, nextPool: null, disputedAt }), 'WrongBeacon');
    });

    it('a first draw takes no advice from another panel passed along with it', async () => {
      // Otherwise a caller could keep ten people out by naming a panel they were on.
      const earlier = await b.drawn();
      const invited = new Set(texts(b.reference(earlier.key).invited));
      const overlaps = (ride: PublicKey) => texts(b.reference(ride).invited).some((key) => invited.has(key));
      const r = await b.disputed(FARE, b.rideRef(FARE, overlaps));
      await b.at(FIRST.time);
      await b.draw(r, { previous: b.panel(earlier) });
      await expectDrawnAsReference(r);
    });

    it('needs a ride that is waiting for a panel', async () => {
      await b.at(BOOKED_AT);
      const agreeing = await b.rideIn('agreeing');
      await b.at(FIRST.time);
      await refused(b.draw(agreeing), 'RideNotWaiting');
      const r = await b.disputed();
      await b.at(FIRST.time);
      await b.act('concede', driver, r);
      await refused(b.draw(r), 'RideNotWaiting');
    });

    it('not before 25 hours have passed by the chain\'s clock, even if the beacon is known; the wait costs nobody the panel', async () => {
      const r = await b.disputed();
      expect(FIRST.time - DISPUTED_AT).to.equal(25 * HOUR);
      // The chain's clock is behind: the beacon of that time is out already.
      for (const behind of [60 * DAY, HOUR, 10 * MINUTE, 1]) {
        await b.at(FIRST.time - behind);
        await refused(b.draw(r), 'TooEarly');
      }
      expect(await b.exists(b.panel(r))).to.equal(false);
      await b.at(FIRST.time);
      await b.draw(r);
      await expectDrawnAsReference(r);
      // The invited get their full 12 hours all the same.
      expect((await b.fetchPanel(r)).claimDeadline.toNumber()).to.equal(FIRST.time + SEATING);
    });

    it('the first draw must land within 101 hours of the dispute', async () => {
      const [last, late] = [await b.disputed(), await b.disputed()];
      await b.at(DISPUTED_AT + 101 * HOUR);
      await b.draw(last);
      await b.wait(1);
      await refused(b.draw(late), 'TooLate');
    });

    it('fits into one transaction with room to spare', async () => {
      const r = await b.disputed();
      await b.at(FIRST.time);
      const first = await b.draw(r);
      await b.at(REDRAW.time);
      const second = await b.draw(r, { round: 1 });
      console.log(`      first draw ${first.units} units, ${first.bytes} bytes; redraw ${second.units} units, ${second.bytes} bytes`);
      for (const { units, bytes } of [first, second]) {
        expect(units).to.be.below(600_000);
        expect(bytes).to.be.below(1_000);
      }
    });

    it('money sent to the panel address beforehand does not block it, and goes to the payer in the end', async () => {
      // Less and more than the rent of a panel.
      for (const lamports of [1_000_000, 50_000_000]) {
        const r = await b.disputed();
        await b.send([SystemProgram.transfer({ fromPubkey: b.admin.publicKey, toPubkey: b.panel(r), lamports })]);
        const before = await b.lamports(payer.publicKey);
        await b.at(FIRST.time);
        await b.draw(r);
        await b.act('concede', driver, r);
        await b.closePanel(b.panel(r), r.key);
        expect((await b.lamports(payer.publicKey)) - before).to.equal(lamports);
      }
    });
  });

  describe('redraw', () => {
    it('ten other people, from the one beacon fixed by the first draw', async () => {
      const r = await b.drawn();
      await b.at(REDRAW.time);
      for (const other of [FIRST, LAST]) await refused(b.draw(r, { round: 1, signature: other.signature }), 'WrongBeacon');
      await b.draw(r, { round: 1 });
      await expectDrawnAsReference(r, 1);
      const [first, second] = [await b.fetchPanel(r), await b.fetchPanel(r, 1)];
      const before = new Set(texts(first.invited));
      expect(texts(second.invited).filter((key) => before.has(key) || key === NO_KEY.toBase58())).to.deep.equal([]);
      expect(second.beacon.toString()).to.equal(REDRAW.round);
      expect(second.redrawBeacon.toNumber()).to.equal(0);
      expect(second.claimDeadline.toNumber()).to.equal(REDRAW.time + 12 * HOUR);
      await refused(b.draw(r, { round: 1 }), 'AlreadyInUse');
      await b.at(second.openingDeadline.toNumber());
      await refused(b.draw(r, { round: 2 }), 'NoRedrawLeft');
    });

    it('needs the first panel of the same dispute, and that it has ended', async () => {
      const [r, other, never] = [await b.drawn(), await b.drawn(), await b.disputed()];
      await b.at(FIRST.time + SEATING + VOTING - 1);
      await refused(b.draw(r, { round: 1 }), 'TooEarly');
      await b.at(REDRAW.time);
      await refused(b.draw(r, { round: 1, previous: null }), 'WrongPreviousPanel');
      await refused(b.draw(r, { round: 1, previous: b.panel(other) }), 'WrongPreviousPanel');
      await refused(b.draw(never, { round: 1, previous: null }), 'WrongPreviousPanel');
      await b.draw(r, { round: 1 });
    });

    it('not before an hour after the first panel\'s last deadline by the chain\'s clock, and for nine hours from then', async () => {
      const [first, last, late] = [await b.drawn(), await b.drawn(), await b.drawn()];
      const { openingDeadline } = await b.fetchPanel(first);
      expect(REDRAW.time - openingDeadline.toNumber()).to.equal(HOUR);
      // Nobody claimed, so the voting ended with the 48 hours. The redraw waits all the same.
      for (const behind of [HOUR + 1, HOUR, 10 * MINUTE, 1]) {
        await b.at(REDRAW.time - behind);
        await refused(b.draw(first, { round: 1 }), 'TooEarly');
      }
      await b.at(REDRAW.time);
      await b.draw(first, { round: 1 });
      await b.at(REDRAW.time + 9 * HOUR);
      await b.draw(last, { round: 1 });
      await b.wait(1);
      await refused(b.draw(late, { round: 1 }), 'TooLate');
    });

    it('a first draw 34 h after the dispute leaves time for a redraw, to the second', async () => {
      const [last, late] = [await b.disputed(), await b.disputed()];
      await b.at(DISPUTED_AT + 34 * HOUR);
      await b.draw(last);
      await b.draw(late);
      expect((await b.fetchPanel(last)).redrawBeacon.toString()).to.equal(LAST.round);
      await b.at(LAST.time - 1);
      await refused(b.draw(last, { round: 1, signature: LAST.signature }), 'TooEarly');
      await b.at(LAST.time);
      await b.draw(last, { round: 1, signature: LAST.signature });
      await b.wait(1);
      await refused(b.draw(late, { round: 1, signature: LAST.signature }), 'TooLate');
    });
  });

  for (const end of ['start', 'end'] as const) {
    it(`draws the same way when the ride's own people are at the ${end} of both lists`, async () => {
      const c = new JuryBench();
      const own = [rider, driver, payer];
      const fits = (key: PublicKey) => keysOf(own).every((k) => (end === 'start' ? compare(key, k) > 0 : compare(key, k) < 0));
      await c.start({ riders: c.newPeople(20, own, fits), drivers: c.newPeople(17, own, fits) });
      expect(keysOf(end === 'start' ? c.riders.slice(0, 3) : c.riders.slice(-3)).map(String)).to.have.members(texts(keysOf(own)));
      for (const barred of own) {
        const key = barred.publicKey.toBase58();
        const r = await c.drawn(FARE, c.rideRef(FARE, (ride) => c.reference(ride).passedOver.has(key)));
        await expectDrawnAsReference(r, 0, c);
        await c.at(REDRAW.time);
        await c.draw(r, { round: 1 });
        await expectDrawnAsReference(r, 1, c);
      }
    });
  }

  describe('seats', () => {
    it('only the invited claim, once, within 12 hours', async () => {
      const r = await b.drawn();
      const panel = b.panel(r);
      const [first, second] = b.invited(r);
      for (const other of [attacker, rider, driver, operator, b.admin]) await refused(b.claim(panel, other), 'Unauthorized');
      await b.claim(panel, first);
      await refused(b.claim(panel, first), 'AlreadyClaimed');
      await b.at(FIRST.time + SEATING - 1);
      await b.claim(panel, second);
      await b.wait(1);
      await refused(b.claim(panel, b.invited(r)[2]), 'TooLate');
      expect((await b.fetchPanel(r)).claimed).to.deep.equal([true, true, ...Array(8).fill(false)]);
    });

    it('somebody who takes over a role after the draw cannot claim', async () => {
      const r = await b.drawn();
      const [first, second, third] = b.invited(r);
      try {
        b.writeJuryConfig(2, 0, { operator: first.publicKey, admin: second.publicKey, approver: third.publicKey });
        for (const person of [first, second, third]) await refused(b.claim(b.panel(r), person), 'Unauthorized');
      } finally {
        b.writeJuryConfig();
      }
    });

    it('somebody who takes over a role after claiming keeps the seat, but cannot vote', async () => {
      const r = await b.drawn();
      const five = [0, 1, 2, 5, 6].map((i) => b.invited(r)[i]);
      for (const person of five) await b.claim(b.panel(r), person);
      try {
        b.writeJuryConfig(2, 0, { operator: five[0].publicKey });
        await b.wait(SEATING);
        await b.seatPanel(r);
        expect(texts((await b.fetchPanel(r)).reviewers)).to.include(five[0].publicKey.toBase58());
        await refused(b.commit(b.panel(r), five[0], Buffer.alloc(32, 1)), 'Unauthorized');
      } finally {
        b.writeJuryConfig();
      }
    });

    it('nobody is seated before the 12 hours end; then the order drawn counts, not who was first', async () => {
      const r = await b.drawn();
      const people = b.invited(r);
      const { fifthIsRider } = b.reference(r.key);
      for (const i of [9, 8, 7, 4, 3, 2]) await b.claim(b.panel(r), people[i]);
      await b.at(FIRST.time + SEATING - 1);
      await refused(b.seatPanel(r), 'TooEarly');
      await b.wait(1);
      await b.seatPanel(r);
      const expected = [2, 3, 7, 8, fifthIsRider ? 4 : 9].map((i) => people[i].publicKey);
      expect(texts((await b.fetchPanel(r)).reviewers)).to.deep.equal(texts(expected));
      await refused(b.seatPanel(r), 'AlreadySeated');
    });

    it('three claims are enough, two are not', async () => {
      const [three, two] = [await b.drawn(), await b.drawn()];
      for (const i of [9, 0, 4]) await b.claim(b.panel(three), b.invited(three)[i]);
      for (const i of [0, 5]) await b.claim(b.panel(two), b.invited(two)[i]);
      await b.wait(SEATING);
      await b.seatPanel(three);
      const seated = [0, 4, 9].map((i) => b.invited(three)[i].publicKey);
      expect(texts((await b.fetchPanel(three)).reviewers)).to.deep.equal(texts([...seated, NO_KEY, NO_KEY]));
      await refused(b.seatPanel(two), 'BelowQuorum');
    });

    it('a seventh open seat is refused; a claim that led to no seat can be given back', async () => {
      const person = b.riders.find((kp) => ![rider, driver, payer, operator, twice, b.admin].some((o) => o.publicKey.equals(kp.publicKey)))!;
      // Rides that invite this person third or later among the riders, and where the driver side gets the fifth seat.
      const place = (key: PublicKey) => texts(b.reference(key).invited).indexOf(person.publicKey.toBase58());
      const ref = () => b.rideRef(FARE, (key) => place(key) >= 2 && place(key) < 5 && !b.reference(key).fifthIsRider);
      const six: RideRef[] = [];
      for (let i = 0; i < 6; i++) six.push(await b.drawn(FARE, ref()));
      const [one, seventh] = [six[0], await b.drawn(FARE, ref())];
      for (const r of six) await b.claim(b.panel(r), person);
      await refused(b.claim(b.panel(seventh), person), 'TooManySeats');

      const release = (r: RideRef, who = person) => b.release(b.panel(r), who.publicKey, r.key);
      await refused(release(one), 'NothingToRelease');
      // Two riders drawn earlier and three drivers take the seats of ride one.
      const invited = b.invited(one);
      const others = [0, 1, 5, 6, 7].map((i) => invited[i]);
      for (const other of others) await b.claim(b.panel(one), other);
      await b.wait(SEATING - 1);
      await refused(b.claim(b.panel(seventh), person), 'TooManySeats');
      // Two rides are drawn a little later, so that their 12 hours are still running when ride one is seated.
      const later = [await b.disputed(FARE, ref()), await b.disputed(FARE, ref())];
      await b.at(FIRST.time + SEATING);
      for (const r of later) await b.draw(r);
      await b.seatPanel(one);
      await refused(b.claim(b.panel(later[0]), person), 'TooManySeats');
      await release(one);
      await refused(release(one), 'NothingToRelease');
      await b.claim(b.panel(later[0]), person);
      await refused(b.claim(b.panel(later[1]), person), 'TooManySeats');
      // Somebody who did get a seat keeps the entry.
      await refused(release(one, others[0]), 'NothingToRelease');
    });

    it('the rent of a record of claims goes back to its payer after 30 days', async () => {
      const r = await b.drawn();
      const [person] = b.invited(r);
      const before = await b.lamports(payer.publicKey);
      await b.claim(b.panel(r), person);
      const claims = b.claims(person.publicKey);
      const close = async (to = payer.publicKey) => {
        const ix = await b.jury.methods.closeClaims().accountsPartial({ signer: attacker.publicKey, claims, payer: to }).instruction();
        await b.send([ix], attacker);
      };
      await b.wait(30 * DAY - 1);
      await refused(close(), 'TooEarly');
      await b.wait(1);
      await refused(close(attacker.publicKey), 'Unauthorized');
      await close();
      expect(await b.exists(claims)).to.equal(false);
      expect(await b.lamports(payer.publicKey)).to.equal(before);
    });
  });
});
