// jury program: sealed votes, the median verdict, and what the operator cannot do. How a panel is
// drawn and seated is in draw.spec.ts. Votes and time run under bankrun (jury-bench.ts); the
// upgrade-authority gate on the config needs the validator that `anchor test` starts.

import * as anchor from '@coral-xyz/anchor';
import { ComputeBudgetProgram, Keypair, PublicKey } from '@solana/web3.js';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import { DAY, FARE, HOUR, MINUTE, RideRef } from './ride-bench';
import { DISPUTED_AT, FIRST, JuryBench, OPENING, REDRAW, SEATING, Sealed, VOTING } from './jury-bench';
import { AnyProgram, airdrop, cpiEvents, expectError, juryApprover, juryOperator, pda, setupProtocol } from './helpers';

const CANNOT_TELL = 5;

describe('jury', () => {
  const b = new JuryBench();
  const { rider, driver, payer, attacker, operator } = b;

  before(() => b.start());
  afterEach(async () => {
    await b.check();
    await b.forgetClaims();
  });

  const refused = (call: Promise<unknown>, name: string) => b.refusedByJury(call, name);

  // A ride with a seated panel, and the five people on it by seat.
  interface Case {
    r: RideRef;
    panel: PublicKey;
    five: Keypair[];
  }

  async function seated(fare = FARE): Promise<Case> {
    const r = await b.drawn(fare);
    return { r, panel: b.panel(r), five: await b.seat(r) };
  }

  // Five sealed and opened votes: the panel has a verdict that nobody has delivered yet.
  async function decided(vote: number): Promise<Case> {
    const c = await seated();
    for (const s of await b.castAll(c.panel, Array(5).fill(vote), c.five)) await b.openVote(c.panel, s);
    return c;
  }

  it('the whole way: dispute, draw, claims, five votes, verdict, both sides paid to the cent, all rent back', async () => {
    const rent = await b.lamports(payer.publicKey);
    // 25% of $14.23 is $3.5575: the rider gets the odd part of a cent.
    const { r, panel, five } = await seated(14_230_000);
    const sealed: Sealed[] = [];
    for (const [seat, vote] of [1, 0, 4, 1, 2].entries()) {
      await b.wait((seat + 1) * HOUR);
      const salt = randomBytes(32);
      await b.commit(panel, five[seat], b.sealFor(panel, 0, five[seat].publicKey, vote, salt));
      sealed.push({ seat, vote, salt });
    }
    for (const s of sealed.reverse()) {
      await b.wait(13 * MINUTE);
      await b.openVote(panel, s);
    }
    await b.wait(HOUR);
    await b.finalize(r);
    // Also proves that each side can be paid once, and that the ride closes.
    await b.settles(r, 3_560_000, 10_670_000);
    await b.closePanel(panel, r.key);
    await b.wait(30 * DAY);
    for (const person of five) {
      const accounts = { signer: attacker.publicKey, claims: b.claims(person.publicKey), payer: payer.publicKey };
      await b.send([await b.jury.methods.closeClaims().accountsPartial(accounts).instruction()], attacker);
    }
    expect(await b.lamports(payer.publicKey)).to.equal(rent);
  });

  describe('sealed votes', () => {
    it('only a seated reviewer votes, once, within 48 hours', async () => {
      const r = await b.drawn();
      const panel = b.panel(r);
      const invited = b.invited(r);
      const some = randomBytes(32);
      await b.claim(panel, invited[0]);
      await refused(b.commit(panel, invited[0], some), 'Unauthorized'); // claimed, not seated yet
      for (const i of [1, 2, 5, 6]) await b.claim(panel, invited[i]);
      await b.wait(SEATING);
      await b.seatPanel(r);
      for (const other of [attacker, operator, rider, driver, b.admin, invited[9]]) await refused(b.commit(panel, other, some), 'Unauthorized');
      await refused(b.commit(panel, invited[0], Buffer.alloc(32)), 'InvalidVote');
      await b.commit(panel, invited[0], some);
      await refused(b.commit(panel, invited[0], randomBytes(32)), 'AlreadyVoted');
      await b.wait(VOTING - 1);
      await b.commit(panel, invited[1], some);
      await b.wait(1);
      await refused(b.commit(panel, invited[2], some), 'TooLate');
    });

    it('the admin alone cannot silence a reviewer; one who accepts the role gives up a vote not yet cast', async () => {
      const { r, panel, five } = await seated();
      const propose = await b.jury.methods.proposeOperator(five[0].publicKey).accountsPartial({ admin: b.admin.publicKey }).instruction();
      const accept = await b.jury.methods.acceptOperator().accountsPartial({ newOperator: five[0].publicKey }).instruction();
      try {
        await b.send([propose], b.admin);
        const sealed = await b.castAll(panel, [4, 0, 0, 4, null], five);
        await b.send([accept], five[0]);
        // The same goes for the admin and the approver.
        b.writeJuryConfig(2, 0, { operator: five[4].publicKey });
        await refused(b.commit(panel, five[4], randomBytes(32)), 'Unauthorized');
        for (const role of ['admin', 'approver']) {
          b.writeJuryConfig(2, 0, { [role]: five[4].publicKey });
          await refused(b.commit(panel, five[4], randomBytes(32)), 'Unauthorized');
        }
        b.writeJuryConfig();
        sealed.push(...(await b.castAll(panel, [null, null, null, null, 4], five)));
        // The vote cast before the change still counts: without it the verdict would be 50%.
        for (const s of sealed) await b.openVote(panel, s);
        await b.finalize(r);
        await b.settles(r, FARE, 0);
      } finally {
        b.writeJuryConfig();
      }
    });

    it('nothing opens while somebody can still vote', async () => {
      const { panel, five } = await seated();
      const sealed = await b.castAll(panel, [0, 1, 2, 3, null], five);
      await refused(b.openVote(panel, sealed[0]), 'StillVoting');
      await b.wait(VOTING);
      await b.openVote(panel, sealed[0]);
      await refused(b.openVote(panel, sealed[0]), 'AlreadyVoted');
      await b.wait(OPENING);
      await refused(b.openVote(panel, sealed[1]), 'TooLate');
    });

    it('a vote opens only as it was sealed, for that seat', async () => {
      const { panel, five } = await seated();
      const sealed = await b.castAll(panel, [0, 1, 2, 3, null], five);
      // The fifth copies the first one's seal instead of voting.
      const { commitments } = await b.jury.account.panel.fetch(panel);
      await b.commit(panel, five[4], Buffer.from(commitments[0]));
      const [first] = sealed;
      await refused(b.openVote(panel, { ...first, vote: 4 }), 'InvalidVote');
      await refused(b.openVote(panel, { ...first, salt: randomBytes(32) }), 'InvalidVote');
      await refused(b.openVote(panel, { ...first, seat: 1 }), 'InvalidVote');
      await refused(b.openVote(panel, { ...first, seat: 4 }), 'InvalidVote');
      await refused(b.openVote(panel, { ...first, seat: 5 }), 'InvalidVote');
      await b.openVote(panel, first);
      // A sealed vote outside the six answers can never be opened.
      const other = await seated();
      const odd = await b.castAll(other.panel, [6, 0, 0, 0, 0], other.five);
      await refused(b.openVote(other.panel, odd[0]), 'InvalidVote');
    });

    it('a vote sealed for one ride is worthless on another', async () => {
      const one = await seated();
      const other = await seated();
      const [first] = await b.castAll(one.panel, [4, 4, 4, 4, 4], one.five);
      const { commitments } = await b.jury.account.panel.fetch(one.panel);
      for (const [i, person] of other.five.entries()) await b.commit(other.panel, person, Buffer.from(commitments[i]));
      await refused(b.openVote(other.panel, first), 'InvalidVote');
    });
  });

  describe('verdict', () => {
    it('the median divides the fare, as soon as all five have opened; anyone can finalize, once', async () => {
      const { r, panel, five } = await seated();
      const sealed = await b.castAll(panel, [0, 1, 2, 2, 4], five);
      for (const s of sealed.slice(0, 4)) await b.openVote(panel, s);
      await refused(b.finalize(r), 'StillVoting');
      await b.openVote(panel, sealed[4]);
      await b.finalize(r);
      await refused(b.finalize(r), 'RideNotWaiting');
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
        const { r, panel, five } = await seated();
        const sealed = await b.castAll(panel, votes, five);
        await b.wait(VOTING);
        for (const s of sealed) await b.openVote(panel, s);
        await b.finalize(r);
        await b.settles(r, refund, FARE - refund);
        await b.forgetClaims();
      }
    });

    it('three people on a panel decide without waiting for the two empty seats', async () => {
      const r = await b.drawn();
      const [panel, invited] = [b.panel(r), b.invited(r)];
      const three = [invited[3], invited[6], invited[8]];
      for (const person of three) await b.claim(panel, person);
      await b.wait(SEATING);
      await b.seatPanel(r);
      const sealed = await b.castAll(panel, [4, 1, 4], three);
      // An empty seat has nothing to open.
      await refused(b.openVote(panel, { ...sealed[0], seat: 3 }), 'InvalidVote');
      for (const s of sealed) await b.openVote(panel, s);
      await b.finalize(r);
      await b.settles(r, FARE, 0);
    });

    it('a sealed vote that is never opened delays the result by 6 hours and does not count', async () => {
      const { r, panel, five } = await seated();
      const sealed = await b.castAll(panel, [3, 3, 3, 0, 0], five);
      for (const s of sealed.slice(0, 3)) await b.openVote(panel, s);
      await b.wait(VOTING);
      await refused(b.finalize(r), 'StillVoting');
      await b.wait(OPENING);
      await b.finalize(r);
      await b.settles(r, FARE * 0.75, FARE * 0.25);
    });

    it('below three answers there is no verdict; one redraw decides, and the first panel has no say in it', async () => {
      const { r, panel, five } = await seated();
      const sealed = await b.castAll(panel, [0, 0, CANNOT_TELL, CANNOT_TELL, null], five);
      await b.wait(VOTING);
      for (const s of sealed) await b.openVote(panel, s);
      await refused(b.finalize(r), 'BelowQuorum');
      await b.at(REDRAW.time);
      await b.draw(r, { round: 1 });
      const [second, others] = [b.panel(r, 1), await b.seat(r, 1)];
      await refused(b.finalize(r, second), 'StillVoting');
      await refused(b.finalize(r), 'BelowQuorum');
      await refused(b.commit(second, five[0], randomBytes(32)), 'Unauthorized');
      for (const s of await b.castAll(second, [4, 4, 4, 4, 4], others, 1)) await b.openVote(second, s);
      await b.finalize(r, second);
      await b.settles(r, FARE, 0);
      // Both rounds give their rent back.
      const [before, rents] = [await b.lamports(payer.publicKey), (await b.lamports(panel)) + (await b.lamports(second))];
      await b.closePanel(second, r.key);
      await b.closePanel(panel, r.key);
      expect((await b.lamports(payer.publicKey)) - before).to.equal(rents);
    });

    it('a panel that has a verdict cannot be drawn again', async () => {
      const { r } = await decided(4);
      await b.at(REDRAW.time);
      await refused(b.draw(r, { round: 1 }), 'HasVerdict');
      await b.finalize(r);
      await b.settles(r, FARE, 0);
    });

    it('two silent panels still leave a way out: the 7-day fallback', async () => {
      await b.at(DISPUTED_AT - 367);
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 3_000_000);
      await b.act('askPanel', rider, r);
      await b.at(FIRST.time);
      await b.draw(r);
      await b.at(REDRAW.time);
      await b.draw(r, { round: 1 });
      await b.at(DISPUTED_AT + 7 * DAY - 1);
      await refused(b.finalize(r, b.panel(r, 1)), 'BelowQuorum');
      await b.refused(b.act('expireDispute', attacker, r), 'TooEarly');
      await b.wait(1);
      await b.act('expireDispute', attacker, r);
      await refused(b.finalize(r), 'RideNotWaiting');
      await b.settles(r, 3_000_000, FARE - 3_000_000);
    });

    it('a verdict counts until the last second before the 7 days end, and never after', async () => {
      const [inTime, late] = [await decided(4), await decided(4)];
      await b.at(DISPUTED_AT + 7 * DAY - 1);
      await b.finalize(inTime.r);
      await b.settles(inTime.r, FARE, 0);

      await b.at(DISPUTED_AT + 7 * DAY);
      // rides refuses the verdict, so what follows does not depend on who comes first.
      await b.refused(b.finalize(late.r), 'TooLate');
      await b.act('expireDispute', attacker, late.r);
      await refused(b.finalize(late.r), 'RideNotWaiting');
      await b.settles(late.r, 0, FARE);
      await b.closePanel(late.panel, late.r.key);
    });

    it('one side gives up while a panel is at work: its votes decide nothing, and its rent comes back', async () => {
      for (const [who, refund] of [[rider, 0], [driver, FARE]] as const) {
        // The votes say half; whoever gives up gets nothing.
        const { r, panel } = await decided(2);
        await b.act('concede', who, r);
        await refused(b.finalize(r), 'RideNotWaiting');
        await b.settles(r, refund, FARE - refund);
        await b.closePanel(panel, r.key);
        await b.forgetClaims();
      }
    });

    it('giving up between two rounds: no redraw, and the first panel can be cleared at once', async () => {
      const r = await b.drawn();
      await b.act('concede', rider, r);
      await b.at(REDRAW.time);
      await refused(b.draw(r, { round: 1 }), 'RideNotWaiting');
      await b.closePanel(b.panel(r), r.key);
      await refused(b.draw(r), 'RideNotWaiting');
    });

    it('no offer can be made or accepted while a panel is at work', async () => {
      await b.at(DISPUTED_AT - 367);
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 3_000_000);
      await b.act('askPanel', rider, r);
      await b.at(FIRST.time);
      await b.draw(r);
      await b.refused(b.acceptOffer(rider, r, 3_000_000), 'InvalidState');
      await b.refused(b.offer(driver, r, 4_000_000), 'InvalidState');
    });

    it('one ride’s panel cannot decide another ride', async () => {
      const one = await decided(4);
      const other = await b.disputed();
      await refused(b.finalize(other, one.panel), 'RideNotWaiting');
    });
  });

  describe('close_panel', () => {
    it('refused until the dispute is over, then exactly the rent goes back, and only to the payer', async () => {
      const { r, panel, five } = await seated();
      const other = await b.rideIn('ended');
      await refused(b.closePanel(panel, r.key), 'StillVoting');
      for (const s of await b.castAll(panel, [2, 2, 2, 2, 2], five)) await b.openVote(panel, s);
      await refused(b.closePanel(panel, r.key), 'StillVoting');
      // Another ride, whose dispute is not this panel's.
      await refused(b.closePanel(panel, other.key), 'RideNotWaiting');
      await b.finalize(r);
      await refused(b.closePanel(panel, r.key, attacker.publicKey), 'Unauthorized');
      const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(panel)];
      await b.closePanel(panel, r.key);
      expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);
      expect(await b.exists(panel)).to.equal(false);
    });

    it('a ride booked again at the same address gets its own panel; the old one has no say and can still be cleared', async () => {
      // Two disputes a second apart belong to the same beacon.
      const { r, panel: old } = await decided(4);
      await b.finalize(r);
      await b.settles(r, FARE, 0);

      const disputedAt = DISPUTED_AT - 1;
      await b.at(disputedAt - 60);
      await b.book(r);
      await b.accept(r);
      await b.act('markArrived', driver, r);
      await b.act('startTrip', rider, r);
      await b.act('endTrip', driver, r);
      await b.at(disputedAt);
      await b.dispute(rider, r);
      await b.act('askPanel', rider, r);
      await refused(b.finalize(r, old), 'RideNotWaiting');
      await b.at(FIRST.time);
      // Booked later, so the next lists apply.
      await b.draw(r, { disputedAt, pool: 1, nextPool: null });
      const panel = b.panel(r, 0, disputedAt);
      expect(panel.equals(old)).to.equal(false);
      expect((await b.fetchPanel(r, 0, disputedAt)).votes).to.deep.equal([255, 255, 255, 255, 255]);
      await b.at(REDRAW.time);
      await refused(b.finalize(r, old), 'RideNotWaiting');
      await refused(b.draw(r, { disputedAt, round: 1, pool: 1, nextPool: null, previous: old }), 'WrongPreviousPanel');
      await b.closePanel(old, r.key);
      await refused(b.closePanel(panel, r.key), 'StillVoting');
    });
  });
});

// Creating the config and changing the admin are in admin.spec.ts, for every program.
describe('jury roles', () => {
  const provider = anchor.AnchorProvider.env();
  const jury = anchor.workspace.jury as AnyProgram;
  const admin = provider.wallet.publicKey;
  const [next, stranger] = [Keypair.generate(), Keypair.generate()];
  const none = PublicKey.default;

  before(async () => {
    await setupProtocol(provider);
    for (const kp of [next, stranger, juryOperator, juryApprover]) await airdrop(provider, kp.publicKey);
  });

  // A different price each time: the validator refuses a transaction it has already seen.
  let price = 0;
  const unique = () => [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: ++price })];
  // by: null is the admin, whose wallet signs every transaction here.
  const call = (name: string, args: PublicKey[], signerRole: string, by: Keypair | null): Promise<string> => {
    const accounts = { [signerRole]: by ? by.publicKey : admin };
    return jury.methods[name](...args).accountsPartial(accounts).preInstructions(unique()).signers(by ? [by] : []).rpc();
  };
  const proposeOperator = (key: PublicKey, by: Keypair | null = null) => call('proposeOperator', [key], 'admin', by);
  const acceptOperator = (by: Keypair) => call('acceptOperator', [], 'newOperator', by);
  const proposeApprover = (key: PublicKey, by: Keypair | null = juryApprover) => call('proposeApprover', [key], 'approver', by);
  const acceptApprover = (by: Keypair | null) => call('acceptApprover', [], 'newApprover', by);

  async function expectRole(role: 'operator' | 'approver', holder: PublicKey, pending: PublicKey): Promise<void> {
    const config = await jury.account.juryConfig.fetch(pda.config(jury.programId));
    const pendingRole = role === 'operator' ? 'pendingOperator' : 'pendingApprover';
    expect([config[role], config[pendingRole]].map(String)).to.deep.equal([holder, pending].map(String));
  }
  async function expectEvent(signature: string, name: string, data: Record<string, PublicKey>): Promise<void> {
    const events = await cpiEvents(provider, jury, signature);
    const text = (keys: Record<string, PublicKey>) => Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, String(v)]));
    expect(events.map((e) => ({ name: e.name, data: text(e.data) }))).to.deep.equal([{ name, data: text(data) }]);
  }

  describe('operator', () => {
    it('the admin proposes, the new operator accepts, and the old one stays until then', async () => {
      const old = juryOperator.publicKey;
      for (const by of [stranger, juryOperator, juryApprover]) await expectError(proposeOperator(stranger.publicKey, by), 'Unauthorized', 6000);
      await expectEvent(await proposeOperator(next.publicKey), 'operatorProposed', { admin, proposed: next.publicKey });
      await expectRole('operator', old, next.publicKey);
      for (const other of [stranger, juryOperator]) await expectError(acceptOperator(other), 'Unauthorized', 6000);
      await expectEvent(await acceptOperator(next), 'operatorChanged', { previous: old, operator: next.publicKey });
      await expectRole('operator', next.publicKey, none);
    });

    it('an accepted proposal is used up: it cannot take the role back later', async () => {
      await proposeOperator(stranger.publicKey);
      await acceptOperator(stranger);
      await proposeOperator(juryOperator.publicKey);
      await acceptOperator(juryOperator);
      await expectError(acceptOperator(juryOperator), 'Unauthorized', 6000);
      await expectError(acceptOperator(stranger), 'Unauthorized', 6000);
      await expectRole('operator', juryOperator.publicKey, none);
    });

    it('a default proposal cancels a pending one', async () => {
      await proposeOperator(next.publicKey);
      await proposeOperator(none);
      await expectError(acceptOperator(next), 'Unauthorized', 6000);
      await expectRole('operator', juryOperator.publicKey, none);
    });
  });

  describe('approver', () => {
    it('only the current approver proposes a successor, who accepts; neither the admin nor the operator can', async () => {
      const old = juryApprover.publicKey;
      for (const by of [null, juryOperator, stranger]) await expectError(proposeApprover(stranger.publicKey, by), 'Unauthorized', 6000);
      await expectEvent(await proposeApprover(next.publicKey), 'approverProposed', { approver: old, proposed: next.publicKey });
      await expectRole('approver', old, next.publicKey);
      for (const other of [null, juryOperator, juryApprover]) await expectError(acceptApprover(other), 'Unauthorized', 6000);
      await expectEvent(await acceptApprover(next), 'approverChanged', { previous: old, approver: next.publicKey });
      await expectRole('approver', next.publicKey, none);
      // The old one has lost the role, and the proposal is used up.
      await expectError(proposeApprover(old), 'Unauthorized', 6000);
      await proposeApprover(old, next);
      await acceptApprover(juryApprover);
      for (const other of [next, juryApprover]) await expectError(acceptApprover(other), 'Unauthorized', 6000);
      await expectRole('approver', old, none);
    });

    it('a default proposal cancels a pending one', async () => {
      await proposeApprover(next.publicKey);
      await proposeApprover(none);
      await expectError(acceptApprover(next), 'Unauthorized', 6000);
      await expectRole('approver', juryApprover.publicKey, none);
    });

    it('never becomes the operator or the admin, whichever role changes', async () => {
      await proposeApprover(juryOperator.publicKey);
      await expectError(acceptApprover(juryOperator), 'ApproverNotSeparate', 6025);
      await proposeApprover(admin);
      await expectError(acceptApprover(null), 'ApproverNotSeparate', 6025);
      await proposeApprover(none);

      await proposeOperator(juryApprover.publicKey);
      await expectError(acceptOperator(juryApprover), 'ApproverNotSeparate', 6025);
      await proposeOperator(none);
      await call('proposeAdmin', [juryApprover.publicKey], 'admin', null);
      await expectError(call('acceptAdmin', [], 'newAdmin', juryApprover), 'ApproverNotSeparate', 6025);
      await call('proposeAdmin', [none], 'admin', null);
      await expectRole('approver', juryApprover.publicKey, none);
      await expectRole('operator', juryOperator.publicKey, none);
    });
  });
});
