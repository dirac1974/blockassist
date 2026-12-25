// jury program: the lists, the random draw, and who gets a seat. Votes and verdicts are in
// jury.spec.ts. scripts/devnet/cluster-policy.ts looks for the name of the first suite.

import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { DAY, FARE, HOUR, RideRef } from './ride-bench';
import {
  BOOKED_AT,
  DISPUTED_AT,
  FIRST,
  JuryBench,
  LAST,
  NO_KEY,
  PUBLIC,
  REDRAW,
  REJECTED,
  SEATING,
  VOTING,
  keysOf,
  sortedPeople,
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

  async function expectDrawnAsReference(r: RideRef, round = 0): Promise<void> {
    const panel = await b.fetchPanel(r, round);
    const reference = b.reference(r.key, round);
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
      expect(withKeys.sort()).to.deep.equal(['addToPool', 'initializeConfig', 'proposeAdmin', 'proposeOperator']);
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
      const copy = Keypair.generate().publicKey;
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
      await b.at(FIRST.time + 66 * HOUR - 1);
      // Nobody claimed, so voting ended with the 48 hours; the beacon does not exist yet.
      await refused(b.draw(r, { round: 1, signature: FIRST.signature }), 'WrongBeacon');
      await b.at(REDRAW.time);
      await refused(b.draw(r, { round: 1, signature: LAST.signature }), 'WrongBeacon');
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
      await refused(b.draw(r, { round: 1 }), 'StillVoting');
      await b.at(REDRAW.time);
      await refused(b.draw(r, { round: 1, previous: null }), 'WrongPreviousPanel');
      await refused(b.draw(r, { round: 1, previous: b.panel(other) }), 'WrongPreviousPanel');
      await refused(b.draw(never, { round: 1, previous: null }), 'WrongPreviousPanel');
      await b.draw(r, { round: 1 });
    });

    it('a first draw 34 h after the dispute leaves time for a redraw, to the second', async () => {
      const [last, late] = [await b.disputed(), await b.disputed()];
      await b.at(DISPUTED_AT + 34 * HOUR);
      await b.draw(last);
      await b.draw(late);
      expect((await b.fetchPanel(last)).redrawBeacon.toString()).to.equal(LAST.round);
      await b.at(LAST.time);
      await b.draw(last, { round: 1, signature: LAST.signature });
      await b.wait(1);
      await refused(b.draw(late, { round: 1, signature: LAST.signature }), 'TooLate');
    });
  });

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
      const [first, second] = b.invited(r);
      try {
        b.writeJuryConfig(2, 0, { operator: first.publicKey, admin: second.publicKey });
        for (const person of [first, second]) await refused(b.claim(b.panel(r), person), 'Unauthorized');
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

    it('a third open seat is refused; a claim that led to no seat can be given back', async () => {
      const person = b.riders.find((kp) => ![rider, driver, payer, operator, twice, b.admin].some((o) => o.publicKey.equals(kp.publicKey)))!;
      // Three rides that invite this person third or later among the riders, and where the driver side gets the fifth seat.
      const place = (key: PublicKey) => texts(b.reference(key).invited).indexOf(person.publicKey.toBase58());
      const ref = () => b.rideRef(FARE, (key) => place(key) >= 2 && place(key) < 5 && !b.reference(key).fifthIsRider);
      const [one, two, three] = [await b.drawn(FARE, ref()), await b.drawn(FARE, ref()), await b.drawn(FARE, ref())];
      await b.claim(b.panel(one), person);
      await b.claim(b.panel(two), person);
      await refused(b.claim(b.panel(three), person), 'TooManySeats');

      const release = (r: RideRef, who = person) => b.release(b.panel(r), who.publicKey, r.key);
      await refused(release(one), 'NothingToRelease');
      // Two riders drawn earlier and three drivers take the seats of ride one.
      const invited = b.invited(one);
      const others = [0, 1, 5, 6, 7].map((i) => invited[i]);
      for (const other of others) await b.claim(b.panel(one), other);
      await b.wait(SEATING - 1);
      await refused(b.claim(b.panel(three), person), 'TooManySeats');
      // A fourth ride is drawn a little later, so that its 12 hours are still running when ride one is seated.
      const four = await b.disputed(FARE, ref());
      await b.at(FIRST.time + SEATING);
      await b.draw(four);
      await b.seatPanel(one);
      await refused(b.claim(b.panel(four), person), 'TooManySeats');
      await release(one);
      await refused(release(one), 'NothingToRelease');
      await b.claim(b.panel(four), person);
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

describe('jury lists', () => {
  const b = new JuryBench();
  const { payer, attacker, operator } = b;
  const refused = (call: Promise<unknown>, name: string) => b.refusedByJury(call, name);
  const riders = keysOf(sortedPeople(20));
  const drivers = keysOf(sortedPeople(20));

  before(() => b.start());

  it('only the operator writes and posts them, sorted, each key once, at least 20 in each', async () => {
    await refused(b.startPool(2, attacker), 'Unauthorized');
    await b.startPool(2);
    await refused(b.startPool(2), 'AlreadyInUse');
    await refused(b.startPool(3), 'ConstraintSeeds');
    await refused(b.addToPool(2, 'riders', riders.slice(0, 1), attacker), 'Unauthorized');

    await refused(b.addToPool(2, 'riders', [riders[1], riders[0]]), 'InvalidList');
    await refused(b.addToPool(2, 'riders', [riders[0], riders[0]]), 'InvalidList');
    await refused(b.addToPool(2, 'riders', [NO_KEY]), 'InvalidList');
    await b.addToPool(2, 'riders', riders.slice(0, 10));
    // Also across two calls.
    await refused(b.addToPool(2, 'riders', [riders[9]]), 'InvalidList');
    await b.addToPool(2, 'riders', riders.slice(10, 19));
    await b.addToPool(2, 'drivers', drivers);
    await refused(b.addToPool(2, 'riders', riders.slice(19)), 'InvalidList');
    await refused(b.postPool(2), 'PoolTooSmall');

    // A draft is thrown away by the operator only, and its rent comes back.
    await refused(b.closePool(2, null), 'Unauthorized');
    const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(b.pool(2))];
    await b.closePool(2, null, operator);
    expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);

    await b.startPool(2);
    await b.addToPool(2, 'riders', riders);
    await b.addToPool(2, 'drivers', drivers.slice(0, 19));
    await refused(b.postPool(2), 'PoolTooSmall');
    await b.addToPool(2, 'drivers', drivers.slice(19));
    await refused(b.postPool(2, attacker), 'Unauthorized');
    await b.postPool(2);
    const pool = await b.jury.account.pool.fetch(b.pool(2));
    expect([pool.epoch, pool.postedAt].map(Number)).to.deep.equal([2, await b.now()]);
    expect([pool.riders, pool.drivers]).to.deep.equal([20, 20]);
    const { data } = (await b.context.banksClient.getAccount(b.pool(2)))!;
    const stored = Buffer.from(data).subarray(-40 * 32);
    expect(stored.equals(Buffer.concat([...riders, ...drivers].map((key) => key.toBuffer())))).to.equal(true);
  });

  it('nothing changes after posting, not even by the operator', async () => {
    const { data } = (await b.context.banksClient.getAccount(b.pool(2)))!;
    await refused(b.addToPool(2, 'drivers', keysOf(sortedPeople(1))), 'PoolPosted');
    await refused(b.postPool(2), 'PoolPosted');
    await refused(b.closePool(2, null, operator), 'TooEarly');
    expect(Buffer.from((await b.context.banksClient.getAccount(b.pool(2)))!.data).equals(Buffer.from(data))).to.equal(true);
  });

  it('old lists stay for 30 days after the next ones took over, then close in order, rent to the payer', async () => {
    const tookOver = BOOKED_AT - PUBLIC + 1 + PUBLIC;
    await b.at(tookOver + 30 * DAY - 1);
    await refused(b.closePool(0, 1), 'TooEarly');
    await b.wait(1);
    await refused(b.closePool(0, null), 'TooEarly');
    await refused(b.closePool(0, 2), 'TooEarly');
    await refused(b.closePool(1, 2), 'TooEarly'); // pool 0 is still there
    await refused(b.closePool(0, 1, attacker, attacker.publicKey), 'Unauthorized');
    const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(b.pool(0))];
    await b.closePool(0, 1);
    expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);
    expect(await b.exists(b.pool(0))).to.equal(false);
    await b.wait(DAY);
    await b.closePool(1, 2);
    // The newest lists stay, however old they are: without them there would be no panel at all.
    await b.wait(400 * DAY);
    await refused(b.closePool(2, null), 'TooEarly');
  });
});
