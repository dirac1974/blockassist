// jury program: seating, sealed votes, the median verdict, and what the operator cannot do.
// Votes and time run under bankrun (ride-bench.ts); the upgrade-authority gate on the config needs
// the validator that `anchor test` starts.

import * as anchor from '@coral-xyz/anchor';
import { ComputeBudgetProgram, Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { createHash, randomBytes } from 'crypto';
import { DAY, FARE, HOUR, MINUTE, RideBench, RideRef } from './ride-bench';
import { AnyProgram, airdrop, cpiEvents, expectError, juryOperator, pda, setupProtocol } from './helpers';

const CANNOT_TELL = 5;
const VOTING = 48 * HOUR;
const OPENING = 6 * HOUR;

interface Sealed {
  seat: number;
  vote: number;
  salt: Buffer;
}

describe('jury', () => {
  const b = new RideBench();
  const { rider, driver, payer, attacker } = b;
  const operator = Keypair.generate();
  const five = Array.from({ length: 5 }, () => Keypair.generate());
  const others = Array.from({ length: 5 }, () => Keypair.generate());
  const keys = (people: Keypair[]) => people.map((kp) => kp.publicKey);
  let jury: AnyProgram;
  // The latest panel of each ride. Its address holds the time of the dispute.
  const panels = new Map<string, PublicKey>();

  const writeConfig = (operatorKey: PublicKey, adminKey = b.admin.publicKey) => {
    const none = PublicKey.default.toBuffer();
    b.writeConfig(jury, 'JuryConfig', [adminKey.toBuffer(), none, operatorKey.toBuffer(), none]);
  };

  before(async () => {
    await b.start();
    jury = b.load('jury');
    writeConfig(operator.publicKey);
  });
  afterEach(() => b.check());

  const refused = (call: Promise<unknown>, name: string) => b.refused(call, name, jury);
  const panelOf = (r: RideRef) => panels.get(r.key.toBase58())!;
  const fetchPanel = (r: RideRef) => jury.account.panel.fetch(panelOf(r));

  async function open(r: RideRef, reviewers = keys(five), signer = operator, sponsor = payer): Promise<void> {
    const { disputedAt } = await b.fetch(r);
    const seeds = [Buffer.from('panel'), r.key.toBuffer(), disputedAt.toArrayLike(Buffer, 'le', 8)];
    const [panel] = PublicKey.findProgramAddressSync(seeds, jury.programId);
    const ix = await jury.methods
      .openPanel(reviewers)
      .accountsPartial({ payer: sponsor.publicKey, operator: signer.publicKey, ride: r.key, panel })
      .instruction();
    await b.send([ix], sponsor, signer);
    panels.set(r.key.toBase58(), panel);
  }

  async function redraw(r: RideRef, reviewers = keys(others), signer = operator): Promise<void> {
    const ix = await jury.methods.redrawPanel(reviewers).accountsPartial({ operator: signer.publicKey, ride: r.key, panel: panelOf(r) }).instruction();
    await b.send([ix], signer);
  }

  // Written out here on purpose: the byte layout is part of the interface.
  function seal(r: RideRef, round: number, reviewer: PublicKey, vote: number, salt: Buffer): Buffer {
    const parts = [Buffer.from('blockassist:vote:1'), panelOf(r).toBuffer(), Buffer.from([round]), reviewer.toBuffer(), Buffer.from([vote]), salt];
    return createHash('sha256').update(Buffer.concat(parts)).digest();
  }

  async function commit(r: RideRef, reviewer: Keypair, commitment: Buffer): Promise<void> {
    const ix = await jury.methods
      .commitVote([...commitment])
      .accountsPartial({ reviewer: reviewer.publicKey, panel: panelOf(r) })
      .instruction();
    await b.send([ix], reviewer);
  }

  // null: this seat does not vote.
  async function castAll(r: RideRef, votes: (number | null)[], people = five, round = 0): Promise<Sealed[]> {
    const sealed: Sealed[] = [];
    for (const [seat, vote] of votes.entries()) {
      if (vote === null) continue;
      const salt = randomBytes(32);
      await commit(r, people[seat], seal(r, round, people[seat].publicKey, vote, salt));
      sealed.push({ seat, vote, salt });
    }
    return sealed;
  }

  // Opened by a stranger: knowing the salt is what counts.
  async function openVote(r: RideRef, s: Sealed): Promise<void> {
    const ix = await jury.methods
      .openVote(s.seat, s.vote, [...s.salt])
      .accountsPartial({ signer: attacker.publicKey, panel: panelOf(r) })
      .instruction();
    await b.send([ix], attacker);
  }

  async function finalize(r: RideRef, panel = panelOf(r)): Promise<void> {
    const ix = await jury.methods
      .finalizePanel()
      .accountsPartial({ signer: attacker.publicKey, ride: r.key, panel, ridesEventAuthority: pda.eventAuthority(b.rides.programId) })
      .instruction();
    await b.send([ix], attacker);
  }

  async function closePanel(r: RideRef, to = payer.publicKey, panel = panelOf(r), ride = r.key): Promise<void> {
    const ix = await jury.methods
      .closePanel()
      .accountsPartial({ signer: attacker.publicKey, panel, ride, payer: to })
      .instruction();
    await b.send([ix], attacker);
  }

  async function seated(fare = FARE): Promise<RideRef> {
    const r = await b.rideIn('panel', fare);
    await open(r);
    return r;
  }

  // Five sealed and opened votes: the panel has a verdict that nobody has delivered yet.
  async function decided(vote: number, fare = FARE): Promise<RideRef> {
    const r = await seated(fare);
    for (const s of await castAll(r, Array(5).fill(vote))) await openVote(r, s);
    return r;
  }

  it('the whole way: dispute, panel, five votes, verdict, both sides paid to the cent, all rent back', async () => {
    const rent = await b.lamports(payer.publicKey);
    // 25% of $14.23 is $3.5575: the rider gets the odd part of a cent.
    const r = await b.rideIn('ended', 14_230_000);
    await b.dispute(rider, r, 7_000_000);
    await b.offer(driver, r, 1_000_000);
    await b.act('askPanel', driver, r);
    await b.wait(7 * HOUR);
    await open(r);
    const sealed: Sealed[] = [];
    for (const [seat, vote] of [1, 0, 4, 1, 2].entries()) {
      await b.wait((seat + 1) * HOUR);
      const salt = randomBytes(32);
      await commit(r, five[seat], seal(r, 0, five[seat].publicKey, vote, salt));
      sealed.push({ seat, vote, salt });
    }
    for (const s of sealed.reverse()) {
      await b.wait(13 * MINUTE);
      await openVote(r, s);
    }
    await b.wait(HOUR);
    await finalize(r);
    // Also proves that each side can be paid once, and that the ride closes.
    await b.settles(r, 3_560_000, 10_670_000);
    await closePanel(r);
    expect(await b.lamports(payer.publicKey)).to.equal(rent);
  });

  describe('open_panel', () => {
    it('only the operator seats a panel, once per ride', async () => {
      const r = await b.rideIn('panel');
      for (const other of [attacker, rider, driver, b.admin]) await refused(open(r, keys(five), other), 'Unauthorized');
      await open(r);
      const panel = await fetchPanel(r);
      expect(panel.reviewers.map(String)).to.deep.equal(keys(five).map(String));
      expect(panel.commitDeadline.toNumber()).to.equal((await b.now()) + VOTING);
      await refused(open(r, keys(others)), 'AlreadyInUse');
    });

    it('refuses anybody with a part in the ride or its operation, and the same person twice', async () => {
      const r = await b.rideIn('panel');
      const [a, c, d, e] = keys(five);
      const barred = [rider, driver, payer, operator, b.admin].map((kp) => kp.publicKey);
      for (const bad of [...barred, PublicKey.default, a]) await refused(open(r, [a, c, d, e, bad]), 'InvalidReviewer');
      // When somebody else pays for the panel, neither they nor whoever paid for the ride may sit on it.
      const sponsor = Keypair.generate();
      await b.send([SystemProgram.transfer({ fromPubkey: b.admin.publicKey, toPubkey: sponsor.publicKey, lamports: 100_000_000 })]);
      for (const bad of [sponsor, payer]) await refused(open(r, [a, c, d, e, bad.publicKey], operator, sponsor), 'InvalidReviewer');
      await open(r, keys(five), operator, sponsor);
      expect((await fetchPanel(r)).payer.equals(sponsor.publicKey)).to.equal(true);
    });

    it('money sent to the panel address beforehand does not block it, and goes to the payer in the end', async () => {
      // Less and more than the rent of a panel.
      for (const lamports of [1_000_000, 50_000_000]) {
        const r = await b.rideIn('panel');
        const { disputedAt } = await b.fetch(r);
        const seeds = [Buffer.from('panel'), r.key.toBuffer(), disputedAt.toArrayLike(Buffer, 'le', 8)];
        const [panel] = PublicKey.findProgramAddressSync(seeds, jury.programId);
        await b.send([SystemProgram.transfer({ fromPubkey: b.admin.publicKey, toPubkey: panel, lamports })]);
        const before = await b.lamports(payer.publicKey);
        await open(r);
        expect((await fetchPanel(r)).ride.equals(r.key)).to.equal(true);
        await b.act('concede', driver, r);
        await closePanel(r);
        expect((await b.lamports(payer.publicKey)) - before).to.equal(lamports);
      }
    });

    it('needs a ride that is waiting for a panel, with time for both windows before the 7 days end', async () => {
      await refused(open(await b.rideIn('agreeing')), 'RideNotWaiting');
      await refused(open(await b.rideIn('ended')), 'RideNotWaiting');
      const [last, late] = [await b.rideIn('panel'), await b.rideIn('panel')];
      const due = async (r: RideRef) => (await b.fetch(r)).disputedAt.toNumber() + 7 * DAY - VOTING - OPENING - HOUR;
      await b.wait((await due(last)) - (await b.now()));
      await open(last);
      await b.wait((await due(late)) - (await b.now()) + 1);
      await refused(open(late), 'TooLate');
    });
  });

  describe('sealed votes', () => {
    it('only a seated reviewer votes, once, within 48 hours', async () => {
      const r = await seated();
      const some = randomBytes(32);
      for (const other of [attacker, operator, rider, driver, b.admin, others[0]]) await refused(commit(r, other, some), 'Unauthorized');
      await refused(commit(r, five[0], Buffer.alloc(32)), 'InvalidVote');
      await commit(r, five[0], some);
      await refused(commit(r, five[0], randomBytes(32)), 'AlreadyVoted');
      await b.wait(VOTING - 1);
      await commit(r, five[1], some);
      await b.wait(1);
      await refused(commit(r, five[2], some), 'TooLate');
    });

    it('the admin alone cannot silence a reviewer; one who accepts the role gives up a vote not yet cast', async () => {
      const [r, other] = [await seated(), await seated()];
      const propose = await jury.methods.proposeOperator(five[0].publicKey).accountsPartial({ admin: b.admin.publicKey }).instruction();
      const accept = await jury.methods.acceptOperator().accountsPartial({ newOperator: five[0].publicKey }).instruction();
      try {
        await b.send([propose], b.admin);
        const sealed = await castAll(r, [4, 0, 0, 4, 4]);
        await b.send([accept], five[0]);
        await refused(commit(other, five[0], randomBytes(32)), 'Unauthorized');
        // The vote cast before that still counts: without it the verdict would be 50%.
        for (const s of sealed) await openVote(r, s);
        await finalize(r);
        await b.settles(r, FARE, 0);
        // The same goes for the admin.
        writeConfig(operator.publicKey, five[1].publicKey);
        await refused(commit(other, five[1], randomBytes(32)), 'Unauthorized');
      } finally {
        writeConfig(operator.publicKey);
      }
    });

    it('nothing opens while somebody can still vote', async () => {
      const r = await seated();
      const sealed = await castAll(r, [0, 1, 2, 3, null]);
      await refused(openVote(r, sealed[0]), 'StillVoting');
      await b.wait(VOTING);
      await openVote(r, sealed[0]);
      await refused(openVote(r, sealed[0]), 'AlreadyVoted');
      await b.wait(OPENING);
      await refused(openVote(r, sealed[1]), 'TooLate');
    });

    it('a vote opens only as it was sealed, for that seat', async () => {
      const r = await seated();
      const sealed = await castAll(r, [0, 1, 2, 3, null]);
      // The fifth copies the first one's seal instead of voting.
      const { commitments } = await fetchPanel(r);
      await commit(r, five[4], Buffer.from(commitments[0]));
      const [first] = sealed;
      await refused(openVote(r, { ...first, vote: 4 }), 'InvalidVote');
      await refused(openVote(r, { ...first, salt: randomBytes(32) }), 'InvalidVote');
      await refused(openVote(r, { ...first, seat: 1 }), 'InvalidVote');
      await refused(openVote(r, { ...first, seat: 4 }), 'InvalidVote');
      await refused(openVote(r, { ...first, seat: 5 }), 'InvalidVote');
      await openVote(r, first);
      // A sealed vote outside the six answers can never be opened.
      const other = await seated();
      const odd = await castAll(other, [6, 0, 0, 0, 0]);
      await refused(openVote(other, odd[0]), 'InvalidVote');
    });

    it('a vote sealed for one ride is worthless on another', async () => {
      const [r, other] = [await seated(), await seated()];
      const sealed = await castAll(r, [4, 4, 4, 4, 4]);
      const { commitments } = await fetchPanel(r);
      for (const [i, person] of five.entries()) await commit(other, person, Buffer.from(commitments[i]));
      await refused(openVote(other, sealed[0]), 'InvalidVote');
    });
  });

  describe('verdict', () => {
    it('the median divides the fare, as soon as all five have opened; anyone can finalize, once', async () => {
      const r = await seated();
      const sealed = await castAll(r, [0, 1, 2, 2, 4]);
      for (const s of sealed.slice(0, 4)) await openVote(r, s);
      await refused(finalize(r), 'StillVoting');
      await openVote(r, sealed[4]);
      await finalize(r);
      await refused(finalize(r), 'RideNotWaiting');
      await b.settles(r, FARE / 2, FARE / 2);
    });

    it('two loud votes do not move three; an even count takes the middle of the two', async () => {
      const cases: [(number | null)[], number][] = [
        [[1, 1, 1, 4, 4], 3_550_000],
        // 37.5% of $14.20 is $5.325, rounded up to the cent for the rider.
        [[1, 2, 1, 2, null], 5_330_000],
        [[0, 0, 4, CANNOT_TELL, null], 0],
      ];
      for (const [votes, refund] of cases) {
        const r = await seated();
        const sealed = await castAll(r, votes);
        await b.wait(VOTING);
        for (const s of sealed) await openVote(r, s);
        await finalize(r);
        await b.settles(r, refund, FARE - refund);
      }
    });

    it('a sealed vote that is never opened delays the result by 6 hours and does not count', async () => {
      const r = await seated();
      const sealed = await castAll(r, [3, 3, 3, 0, 0]);
      for (const s of sealed.slice(0, 3)) await openVote(r, s);
      await b.wait(VOTING);
      await refused(finalize(r), 'StillVoting');
      await b.wait(OPENING);
      await finalize(r);
      await b.settles(r, FARE * 0.75, FARE * 0.25);
    });

    it('below three answers there is no verdict; one redraw with five other people decides', async () => {
      const r = await seated();
      const sealed = await castAll(r, [0, 0, CANNOT_TELL, CANNOT_TELL, null]);
      await refused(redraw(r), 'StillVoting');
      await b.wait(VOTING);
      for (const s of sealed) await openVote(r, s);
      await refused(finalize(r), 'BelowQuorum');
      await refused(redraw(r, keys(others), attacker), 'Unauthorized');
      await refused(redraw(r, [...keys(others).slice(0, 4), five[2].publicKey]), 'InvalidReviewer');
      await redraw(r);
      await refused(finalize(r), 'StillVoting');
      await refused(commit(r, five[0], randomBytes(32)), 'Unauthorized');
      const second = await castAll(r, [4, 4, 4, 4, 4], others, 1);
      for (const s of second) await openVote(r, s);
      await finalize(r);
      await b.settles(r, FARE, 0);
    });

    it('no second panel starts when there is no time left to finish it', async () => {
      const r = await seated();
      const lastStart = (await b.fetch(r)).disputedAt.toNumber() + 7 * DAY - VOTING - OPENING - HOUR;
      await b.wait(lastStart - (await b.now()) + 1);
      await refused(redraw(r), 'TooLate');
      await refused(finalize(r), 'BelowQuorum');
    });

    it('a first panel seated 65 hours after the dispute can still be drawn again; a second later it cannot', async () => {
      const [last, late] = [await b.rideIn('panel'), await b.rideIn('panel')];
      const until = async (r: RideRef, at: number) => b.wait((await b.fetch(r)).disputedAt.toNumber() + at - (await b.now()));
      await until(last, 65 * HOUR);
      await open(last);
      await until(late, 65 * HOUR + 1);
      await open(late);
      await until(last, 65 * HOUR + VOTING);
      await redraw(last);
      await until(late, 65 * HOUR + 1 + VOTING);
      await refused(redraw(late), 'TooLate');
    });

    it('an operator cannot replace a panel whose verdict they dislike, nor redraw twice', async () => {
      const r = await seated();
      for (const s of await castAll(r, [4, 4, 4, 4, 4])) await openVote(r, s);
      await refused(redraw(r), 'HasVerdict');

      const empty = await seated();
      await b.wait(VOTING);
      await redraw(empty);
      await b.wait(VOTING);
      await refused(redraw(empty, keys(five)), 'NoRedrawLeft');
      await refused(finalize(empty), 'BelowQuorum');
    });

    it('two silent panels still leave a way out: the 7-day fallback', async () => {
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 3_000_000);
      await b.act('askPanel', rider, r);
      await open(r);
      await b.wait(VOTING);
      await redraw(r);
      await b.wait(7 * DAY - VOTING);
      await b.act('expireDispute', attacker, r);
      await refused(finalize(r), 'RideNotWaiting');
      await b.settles(r, 3_000_000, FARE - 3_000_000);
    });

    it('a verdict counts until the last second before the 7 days end, and never after', async () => {
      const [inTime, late] = [await decided(4), await decided(4)];
      const end = async (r: RideRef) => (await b.fetch(r)).disputedAt.toNumber() + 7 * DAY;
      await b.wait((await end(inTime)) - (await b.now()) - 1);
      await b.refused(b.act('expireDispute', attacker, inTime), 'TooEarly');
      await finalize(inTime);
      await b.settles(inTime, FARE, 0);

      await b.wait((await end(late)) - (await b.now()));
      // rides refuses the verdict, so what follows does not depend on who comes first.
      await b.refused(finalize(late), 'TooLate');
      await b.act('expireDispute', attacker, late);
      await refused(finalize(late), 'RideNotWaiting');
      await b.settles(late, 0, FARE);
      await closePanel(late);
    });

    it('one side gives up while a panel is at work: its votes decide nothing, and its rent comes back', async () => {
      for (const [who, refund] of [[rider, 0], [driver, FARE]] as const) {
        // The votes say half; whoever gives up gets nothing.
        const r = await decided(2);
        await b.act('concede', who, r);
        await refused(finalize(r), 'RideNotWaiting');
        await refused(redraw(r), 'RideNotWaiting');
        await refused(open(r), 'AlreadyInUse');
        await closePanel(r);
        await refused(open(r), 'RideNotWaiting');
        await b.settles(r, refund, FARE - refund);
      }
    });

    it('no offer can be made or accepted while a panel is at work', async () => {
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 3_000_000);
      await b.act('askPanel', rider, r);
      await open(r);
      await b.refused(b.acceptOffer(rider, r, 3_000_000), 'InvalidState');
      await b.refused(b.offer(driver, r, 4_000_000), 'InvalidState');
    });

    it('one ride’s panel cannot decide another ride', async () => {
      const [r, other] = [await decided(4), await seated()];
      await refused(finalize(other, panelOf(r)), 'RideNotWaiting');
    });
  });

  describe('close_panel', () => {
    it('refused until the dispute is over, then exactly the rent goes back, and only to the payer', async () => {
      const r = await seated();
      const other = await b.rideIn('ended');
      await refused(closePanel(r), 'StillVoting');
      for (const s of await castAll(r, [2, 2, 2, 2, 2])) await openVote(r, s);
      await refused(closePanel(r), 'StillVoting');
      // Another ride, whose dispute is not this panel's.
      await refused(closePanel(r, payer.publicKey, panelOf(r), other.key), 'RideNotWaiting');
      await finalize(r);
      await refused(closePanel(r, attacker.publicKey), 'Unauthorized');
      const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(panelOf(r))];
      await closePanel(r);
      expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);
      expect(await b.exists(panelOf(r))).to.equal(false);
    });

    it('a ride booked again at the same address gets its own panel; the old one has no say and can still be cleared', async () => {
      const r = await decided(4);
      const old = panelOf(r);
      await finalize(r);
      await b.settles(r, FARE, 0);
      await b.wait(HOUR);

      await b.book(r);
      await b.accept(r);
      await b.act('markArrived', driver, r);
      await b.act('startTrip', rider, r);
      await b.act('endTrip', driver, r);
      await b.dispute(rider, r);
      await b.act('askPanel', rider, r);
      await refused(finalize(r, old), 'RideNotWaiting');
      await open(r);
      expect(panelOf(r).equals(old)).to.equal(false);
      expect((await fetchPanel(r)).votes).to.deep.equal([255, 255, 255, 255, 255]);
      await refused(finalize(r, old), 'RideNotWaiting');
      await closePanel(r, payer.publicKey, old);
      await refused(closePanel(r), 'StillVoting');
    });
  });
});

// Creating the config and changing the admin are in admin.spec.ts, for every program.
describe('jury operator', () => {
  const provider = anchor.AnchorProvider.env();
  const jury = anchor.workspace.jury as AnyProgram;
  const admin = provider.wallet.publicKey;
  const [next, stranger] = [Keypair.generate(), Keypair.generate()];
  const none = PublicKey.default;

  before(async () => {
    await setupProtocol(provider);
    for (const kp of [next, stranger, juryOperator]) await airdrop(provider, kp.publicKey);
  });

  // A different price each time: the validator refuses a transaction it has already seen.
  let price = 0;
  const unique = () => [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: ++price })];
  const propose = (key: PublicKey, by = admin, signers: Keypair[] = []) =>
    jury.methods.proposeOperator(key).accountsPartial({ admin: by }).preInstructions(unique()).signers(signers).rpc();
  const accept = (by: Keypair) =>
    jury.methods.acceptOperator().accountsPartial({ newOperator: by.publicKey }).preInstructions(unique()).signers([by]).rpc();
  async function expectConfig(operator: PublicKey, pending: PublicKey): Promise<void> {
    const config = await jury.account.juryConfig.fetch(pda.config(jury.programId));
    expect([config.operator, config.pendingOperator].map(String)).to.deep.equal([operator, pending].map(String));
  }
  async function expectEvent(signature: string, name: string, data: Record<string, PublicKey>): Promise<void> {
    const events = await cpiEvents(provider, jury, signature);
    const text = (keys: Record<string, PublicKey>) => Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, String(v)]));
    expect(events.map((e) => ({ name: e.name, data: text(e.data) }))).to.deep.equal([{ name, data: text(data) }]);
  }

  it('the admin proposes, the new operator accepts, and the old one stays until then', async () => {
    const old = juryOperator.publicKey;
    await expectError(propose(stranger.publicKey, stranger.publicKey, [stranger]), 'Unauthorized', 6000);
    await expectError(propose(stranger.publicKey, old, [juryOperator]), 'Unauthorized', 6000);
    await expectEvent(await propose(next.publicKey), 'operatorProposed', { admin, proposed: next.publicKey });
    await expectConfig(old, next.publicKey);
    for (const other of [stranger, juryOperator]) await expectError(accept(other), 'Unauthorized', 6000);
    await expectEvent(await accept(next), 'operatorChanged', { previous: old, operator: next.publicKey });
    await expectConfig(next.publicKey, none);
  });

  it('an accepted proposal is used up: it cannot take the role back later', async () => {
    await propose(stranger.publicKey);
    await accept(stranger);
    await propose(juryOperator.publicKey);
    await accept(juryOperator);
    await expectError(accept(juryOperator), 'Unauthorized', 6000);
    await expectError(accept(stranger), 'Unauthorized', 6000);
    await expectConfig(juryOperator.publicKey, none);
  });

  it('a default proposal cancels a pending one', async () => {
    await propose(next.publicKey);
    await propose(none);
    await expectError(accept(next), 'Unauthorized', 6000);
    await expectConfig(juryOperator.publicKey, none);
  });
});
