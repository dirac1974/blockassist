// rides program: money, authority, clocks. Runs under bankrun, see ride-bench.ts. Each refusal
// names the exact error, and after every test all tokens are accounted for.

import { BN } from '@coral-xyz/anchor';
import { Keypair, PublicKey } from '@solana/web3.js';
import { expect } from 'chai';
import { DAY, FARE, HOUR, MINUTE, RideBench } from './ride-bench';
import { pda } from './helpers';

describe('rides', () => {
  const b = new RideBench();
  const { rider, driver, payer, attacker } = b;

  before(() => b.start());
  afterEach(() => b.check());

  describe('book_ride', () => {
    it('moves exactly the fare into the vault; the payer covers the rent and the rider needs no SOL', async () => {
      const ata = b.ata(rider.publicKey);
      const [tokens, rent] = [await b.balance(ata), await b.lamports(payer.publicKey)];
      const r = await b.book();
      expect(tokens - (await b.balance(ata))).to.equal(FARE);
      expect(await b.balance(r.vault)).to.equal(FARE);
      expect(await b.lamports(rider.publicKey)).to.equal(0);
      expect(await b.lamports(payer.publicKey)).to.be.lessThan(rent);

      const ride = await b.fetch(r);
      expect(Object.keys(ride.state)[0]).to.equal('booked');
      expect(ride.rider.equals(rider.publicKey) && ride.driver.equals(driver.publicKey) && ride.payer.equals(payer.publicKey)).to.equal(true);
      expect(Buffer.from(ride.termsHash).equals(r.termsHash)).to.equal(true);
      expect(ride.fare.toNumber()).to.equal(FARE);
      expect(ride.riderDue.toNumber() + ride.driverDue.toNumber()).to.equal(0);
    });

    it('takes fares from $7 to $250 in whole cents only', async () => {
      const book = (fare: number) => b.book(b.rideRef(fare));
      for (const fare of [0, 6_990_000, 250_010_000]) await b.refused(book(fare), 'InvalidFare');
      await b.refused(book(14_200_001), 'InvalidAmount');
      for (const fare of [7_000_000, 250_000_000]) {
        const r = await book(fare);
        await b.act('cancelRide', rider, r);
        await b.settles(r, fare, 0, 'cancelled');
      }
    });

    it('refuses an empty terms hash, no driver, and the rider as their own driver', async () => {
      const r = b.rideRef();
      const book = async (driverKey: PublicKey) => b.send([await b.bookIx(r, { driver: driverKey })], payer, rider);
      await b.refused(book(PublicKey.default), 'InvalidKey');
      await b.refused(book(rider.publicKey), 'InvalidKey');
      r.termsHash.fill(0);
      await b.refused(b.book(r), 'InvalidTerms');
    });

    it('refuses any mint but the pinned one', async () => {
      const mint = await b.createMint();
      await b.fund(rider.publicKey, FARE, mint);
      const r = b.rideRef();
      const accounts = { usdcMint: mint, riderUsdc: b.ata(rider.publicKey, mint), vaultUsdc: b.ata(r.key, mint) };
      await b.refused(b.send([await b.bookIx(r, { accounts })], payer, rider), 'WrongMint');
    });

    it('cannot be paid with somebody else’s money, nor without the rider’s signature', async () => {
      const theirs = await b.bookIx(b.rideRef(), { accounts: { riderUsdc: b.ata(driver.publicKey) } });
      await b.refused(b.send([theirs], payer, rider), 'ConstraintTokenOwner');
      const unsigned = await b.bookIx(b.rideRef(), { driver: attacker.publicKey });
      unsigned.keys.find((k) => k.pubkey.equals(rider.publicKey))!.isSigner = false;
      await b.refused(b.send([unsigned], payer), 'AccountNotSigner');
    });

    it('works when somebody created the vault account first; the same ride cannot be booked twice', async () => {
      const r = b.rideRef();
      await b.createAta(r.key);
      await b.book(r);
      expect(await b.balance(r.vault)).to.equal(FARE);
      await b.refused(b.book(r), 'AlreadyInUse');
    });

    it('pause stops new bookings and nothing else', async () => {
      const cancelled = await b.rideIn('onTheWay');
      const stalled = await b.rideIn('arrived');
      const disputed = await b.rideIn('ended');
      const waiting = await b.rideIn('booked');
      b.writeRidesConfig(true);
      try {
        await b.refused(b.book(), 'Paused');
        await b.act('cancelRide', driver, cancelled);
        await b.settles(cancelled, FARE, 0, 'cancelled');

        await b.accept(waiting);
        await b.act('markArrived', driver, waiting);
        await b.act('startTrip', rider, waiting);
        await b.act('endTrip', driver, waiting);
        await b.act('confirm', rider, waiting);
        await b.settles(waiting, 0, FARE);

        await b.dispute(rider, disputed);
        await b.offer(driver, disputed, 1_000_000);
        await b.wait(7 * DAY);
        await b.act('expireRide', attacker, stalled);
        await b.settles(stalled, FARE, 0, 'cancelled');
        await b.act('expireDispute', attacker, disputed);
        await b.settles(disputed, 1_000_000, FARE - 1_000_000);
      } finally {
        b.writeRidesConfig(false);
      }
    });
  });

  describe('before the trip', () => {
    it('only the named driver can accept, within 3 minutes', async () => {
      const r = await b.rideIn('booked');
      for (const other of [rider, attacker, payer]) await b.refused(b.accept(r, other), 'Unauthorized');
      await b.wait(3 * MINUTE - 1);
      await b.accept(r);

      const late = await b.rideIn('booked');
      await b.wait(3 * MINUTE);
      await b.refused(b.accept(late), 'TooLate');
      await b.act('expireRide', attacker, late);
      await b.settles(late, FARE, 0, 'cancelled');
    });

    it('a rider cannot swap in a cheaper ride while the driver is accepting', async () => {
      const seen = await b.rideIn('booked');
      await b.act('cancelRide', rider, seen);
      await b.settles(seen, FARE, 0, 'cancelled');
      // Same ride_id, same address, half the fare.
      const swapped = await b.book({ ...seen, fare: 7_100_000 });
      expect(swapped.key.equals(seen.key)).to.equal(true);
      await b.refused(b.accept(swapped, driver, seen.fare, seen.termsHash), 'TermsMismatch');
      await b.refused(b.accept(swapped, driver, swapped.fare, b.nextBytes()), 'TermsMismatch');
    });

    it('either side cancels for free, a stranger cannot', async () => {
      for (const [state, who] of [['booked', rider], ['onTheWay', rider], ['onTheWay', driver], ['arrived', rider]] as const) {
        const r = await b.rideIn(state);
        for (const other of [attacker, payer]) await b.refused(b.act('cancelRide', other, r), 'Unauthorized');
        await b.act('cancelRide', who, r);
        await b.settles(r, FARE, 0, 'cancelled');
      }
    });

    it('a driver who has arrived must wait 10 minutes before leaving', async () => {
      const r = await b.rideIn('arrived');
      await b.wait(10 * MINUTE - 1);
      await b.refused(b.act('cancelRide', driver, r), 'TooEarly');
      await b.wait(1);
      await b.act('cancelRide', driver, r);
      await b.settles(r, FARE, 0, 'cancelled');
    });

    it('only the driver arrives and only the rider starts', async () => {
      const r = await b.rideIn('onTheWay');
      await b.refused(b.act('startTrip', rider, r), 'InvalidState');
      for (const other of [rider, attacker]) await b.refused(b.act('markArrived', other, r), 'Unauthorized');
      await b.act('markArrived', driver, r);
      for (const other of [driver, attacker, payer]) await b.refused(b.act('startTrip', other, r), 'Unauthorized');
      await b.act('startTrip', rider, r);
      expect(await b.state(r)).to.equal('inTrip');
    });

    it('a trip that never started goes back to the rider in full after 2 hours, whoever reports it', async () => {
      for (const state of ['onTheWay', 'arrived']) {
        const r = await b.rideIn(state);
        await b.wait(2 * HOUR - 1);
        await b.refused(b.act('expireRide', attacker, r), 'TooEarly');
        await b.wait(1);
        await b.refused(b.act(state === 'arrived' ? 'startTrip' : 'markArrived', state === 'arrived' ? rider : driver, r), 'TooLate');
        expect((await b.fetch(r)).startedAt.toNumber()).to.equal(0);
        await b.act('expireRide', attacker, r);
        await b.settles(r, FARE, 0, 'cancelled');
      }
    });
  });

  describe('the trip and the payment', () => {
    it('once started, nobody can cancel or expire the ride', async () => {
      const r = await b.rideIn('inTrip');
      for (const who of [rider, driver]) await b.refused(b.act('cancelRide', who, r), 'InvalidState');
      await b.wait(3 * HOUR);
      await b.refused(b.act('expireRide', attacker, r), 'InvalidState');
      await b.refused(b.act('finalize', attacker, r), 'InvalidState');
    });

    it('happy path: the rider confirms, the driver gets the whole fare, the payer gets the rent', async () => {
      const rent = await b.lamports(payer.publicKey);
      const r = await b.rideIn('ended');
      for (const other of [driver, attacker, payer]) await b.refused(b.act('confirm', other, r), 'Unauthorized');
      await b.act('confirm', rider, r);
      await b.settles(r, 0, FARE);
      expect(await b.lamports(payer.publicKey)).to.equal(rent);
      expect(await b.lamports(driver.publicKey)).to.equal(0);
    });

    it('without an answer the driver is paid 72 h after a person ended the trip, and until then the rider can object', async () => {
      for (const who of [rider, driver]) {
        const r = await b.rideIn('inTrip');
        for (const other of [attacker, payer]) await b.refused(b.act('endTrip', other, r), 'Unauthorized');
        await b.act('endTrip', who, r);
        await b.wait(3 * DAY - 1);
        await b.refused(b.act('finalize', attacker, r), 'TooEarly');
        await b.wait(1);
        await b.refused(b.dispute(rider, r), 'TooLate');
        await b.act('finalize', attacker, r);
        await b.settles(r, 0, FARE);

        const objected = await b.rideIn('inTrip');
        await b.act('endTrip', who, objected);
        await b.wait(3 * DAY - 1);
        await b.dispute(rider, objected);
        expect(await b.state(objected)).to.equal('agreeing');
      }
    });

    it('a trip nobody ended counts as ended 12 h after the start, however late that is reported', async () => {
      const r = await b.rideIn('inTrip');
      const startedAt = await b.now();
      await b.wait(3 * DAY);
      // The driver reports it, but it still counts as ended by the clock.
      await b.act('endTrip', driver, r);
      await b.hasTimes(r, { startedAt, endedAt: startedAt + 12 * HOUR });
      expect((await b.fetch(r)).endedByTimeout).to.equal(true);
      await b.wait(12 * HOUR - 1);
      await b.refused(b.act('finalize', driver, r), 'TooEarly');
      await b.wait(1);
      await b.refused(b.dispute(rider, r), 'TooLate');
      await b.act('finalize', driver, r);
      await b.settles(r, 0, FARE);
    });

    it('until 72 h after that the rider can still object, also in the transaction that reports the end', async () => {
      const r = await b.rideIn('inTrip');
      await b.wait(12 * HOUR + 3 * DAY - 1);
      await b.refused(b.dispute(rider, r), 'InvalidState');
      const step = (name: string, ...args: unknown[]) =>
        b.rides.methods[name](...args).accountsPartial({ signer: rider.publicKey, ride: r.key }).instruction();
      await b.send([await step('endTrip'), await step('openDispute', new BN(FARE))], rider);
      expect(await b.state(r)).to.equal('agreeing');
      await b.hasTimes(r, { disputedAt: await b.now() });
    });
  });

  describe('disputes', () => {
    it('only the two sides can open one, only after the end, and never twice', async () => {
      const early = await b.rideIn('inTrip');
      await b.refused(b.dispute(rider, early), 'InvalidState');
      const r = await b.rideIn('ended');
      for (const other of [attacker, payer]) await b.refused(b.dispute(other, r), 'Unauthorized');
      await b.refused(b.dispute(rider, r, FARE + 10_000), 'InvalidAmount');
      await b.refused(b.dispute(rider, r, 1), 'InvalidAmount');
      // A report that asks for nothing is a note for the app: the payout clock keeps running.
      for (const who of [rider, driver]) await b.refused(b.dispute(who, r, 0), 'InvalidAmount');
      expect(await b.state(r)).to.equal('ended');
      await b.dispute(driver, r, 10_000);
      await b.refused(b.dispute(rider, r), 'InvalidState');
      await b.refused(b.act('confirm', rider, r), 'InvalidState');
      await b.refused(b.act('finalize', attacker, r), 'InvalidState');
    });

    it('an offer settles the fare when the other side accepts exactly that amount', async () => {
      const refund = 3_330_000;
      for (const [from, to] of [[driver, rider], [rider, driver]]) {
        const r = await b.rideIn('agreeing');
        await b.refused(b.acceptOffer(to, r, 0), 'InvalidState'); // nothing offered yet
        await b.offer(from, r, refund);
        await b.refused(b.acceptOffer(from, r, refund), 'InvalidState'); // their own offer
        await b.refused(b.acceptOffer(attacker, r, refund), 'Unauthorized');
        await b.acceptOffer(to, r, refund);
        await b.settles(r, refund, FARE - refund);
      }
    });

    it('an offer changed at the last moment is not accepted', async () => {
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 10_000_000);
      await b.offer(driver, r, 10_000);
      await b.refused(b.acceptOffer(rider, r, 10_000_000), 'OfferChanged');
      await b.refused(b.offer(attacker, r, 10_000), 'Unauthorized');
      await b.refused(b.offer(driver, r, FARE + 10_000), 'InvalidAmount');
      await b.refused(b.offer(driver, r, 15_000), 'InvalidAmount');
    });

    it('after 24 h without agreement anyone sends it to the panel; offers are then closed', async () => {
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 5_000_000);
      await b.wait(DAY - 1);
      await b.refused(b.act('askPanel', attacker, r), 'Unauthorized');
      await b.wait(1);
      await b.refused(b.offer(driver, r, 6_000_000), 'TooLate');
      await b.refused(b.acceptOffer(rider, r, 5_000_000), 'TooLate');
      await b.act('askPanel', attacker, r);
      expect(await b.state(r)).to.equal('panel');
      await b.refused(b.offer(driver, r, 6_000_000), 'InvalidState');
      await b.refused(b.acceptOffer(rider, r, 5_000_000), 'InvalidState');
    });

    it('either side can give up everything until the dispute is settled, and nobody else can do it for them', async () => {
      const cases = [[rider, 0], [driver, FARE]] as const;
      for (const [who, refund] of cases) {
        for (const state of ['agreeing', 'panel']) {
          const r = await b.rideIn(state);
          for (const other of [attacker, payer, b.admin]) await b.refused(b.act('concede', other, r), 'Unauthorized');
          await b.act('concede', who, r);
          await b.settles(r, refund, FARE - refund);
        }
        // Nobody reported that the 24 hours to agree are over.
        const late = await b.rideIn('agreeing');
        await b.offer(driver, late, 5_000_000);
        await b.wait(7 * DAY - 1);
        await b.act('concede', who, late);
        await b.settles(late, refund, FARE - refund);
      }
      const over = await b.rideIn('panel');
      await b.wait(7 * DAY);
      for (const who of [rider, driver]) await b.refused(b.act('concede', who, over), 'TooLate');
      for (const state of ['arrived', 'inTrip', 'ended']) {
        const r = await b.rideIn(state);
        for (const who of [rider, driver]) await b.refused(b.act('concede', who, r), 'InvalidState');
      }
    });

    // The verdicts themselves are in jury.spec.ts.
    it('no key can give a verdict, and nobody can sign for the jury program', async () => {
      const r = await b.rideIn('panel');
      const { disputedAt } = await b.fetch(r);
      const [resolver] = PublicKey.findProgramAddressSync([Buffer.from('resolver')], b.load('jury').programId);
      const verdict = async (signer: PublicKey) => {
        const accounts = { resolver: signer, ride: r.key, eventAuthority: pda.eventAuthority(b.rides.programId), program: b.rides.programId };
        return b.rides.methods.resolveDispute(10_000, disputedAt).accountsStrict(accounts).instruction();
      };
      for (const who of [rider, driver, attacker, b.admin]) {
        await b.refused(b.send([await verdict(who.publicKey)], who), 'ConstraintSeeds');
      }
      const unsigned = await verdict(resolver);
      unsigned.keys.find((k) => k.pubkey.equals(resolver))!.isSigner = false;
      await b.refused(b.send([unsigned]), 'AccountNotSigner');
    });

    it('without a verdict in 7 days the rider gets the highest refund the driver ever offered', async () => {
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, 2_000_000);
      await b.offer(driver, r, 5_000_000);
      await b.offer(driver, r, 0);
      await b.offer(rider, r, FARE);
      await b.act('askPanel', driver, r);
      await b.wait(7 * DAY - 1);
      await b.refused(b.act('expireDispute', attacker, r), 'TooEarly');
      await b.wait(1);
      await b.act('expireDispute', attacker, r);
      await b.settles(r, 5_000_000, FARE - 5_000_000);
    });

    it('a dispute nobody touched again still ends after 7 days; without an offer the driver is paid', async () => {
      const r = await b.rideIn('agreeing');
      await b.wait(7 * DAY);
      await b.act('expireDispute', attacker, r);
      await b.settles(r, 0, FARE);
      const other = await b.rideIn('ended');
      await b.wait(8 * DAY);
      await b.refused(b.act('expireDispute', attacker, other), 'InvalidState');
    });
  });

  describe('pay_out and close_ride', () => {
    const SHARE = 4_000_000;
    // Settled by an offer, so that both sides are owed something.
    async function split() {
      const r = await b.rideIn('agreeing');
      await b.offer(driver, r, SHARE);
      await b.acceptOffer(rider, r, SHARE);
      return r;
    }

    it('pays nothing before the ride is settled, and nothing twice', async () => {
      const open = await b.rideIn('panel');
      for (const side of ['rider', 'driver'] as const) await b.refused(b.payOut(open, side), 'NothingDue');
      const r = await split();
      await b.payOut(r, 'rider');
      await b.refused(b.payOut(r, 'rider'), 'NothingDue');
      await b.payOut(r, 'driver');
      await b.refused(b.payOut(r, 'driver'), 'NothingDue');
    });

    it('a stranger can only push money to the side’s own ATA', async () => {
      const r = await split();
      const to = (destination: PublicKey, signer = attacker) => b.payOut(r, 'driver', { signer, destination });
      await b.refused(to(b.ata(attacker.publicKey)), 'InvalidDestination');
      await b.refused(to(b.ata(rider.publicKey), rider), 'InvalidDestination');
      const side = await b.extraAccount(driver.publicKey);
      await b.refused(to(side), 'InvalidDestination'); // hidden from the driver's wallet
      await b.refused(to(b.ata(attacker.publicKey), driver), 'InvalidDestination');
      await to(side, driver);
      expect(await b.balance(side)).to.equal(FARE - SHARE);
    });

    it('is paid only from its own vault: not from another ride’s, nor from a second account of this ride', async () => {
      const [r, other] = [await split(), await b.rideIn('inTrip')];
      await b.refused(b.payOut(r, 'driver', { vault: other.vault }), 'ConstraintTokenOwner');
      const second = await b.extraAccount(r.key);
      await b.refused(b.payOut(r, 'driver', { vault: second }), 'ConstraintAssociated');
      expect(await b.balance(other.vault)).to.equal(FARE);
    });

    it('a rider who closed their token account cannot stop the driver from being paid', async () => {
      const r = await split();
      const saved = await b.extraAccount(rider.publicKey);
      await b.closeAta(rider, saved);
      const before = await b.balance(b.ata(driver.publicKey));
      await b.payOut(r, 'driver');
      expect((await b.balance(b.ata(driver.publicKey))) - before).to.equal(FARE - SHARE);

      // The rider's share waits. Anyone can reopen the ATA and deliver it.
      await b.refused(b.close(r), 'StillOwed');
      await b.createAta(rider.publicKey);
      await b.payOut(r, 'rider');
      expect(await b.balance(b.ata(rider.publicKey))).to.equal(SHARE);
      await b.close(r);
      await b.fund(rider.publicKey, 5_000_000_000);
    });

    it('a frozen token account blocks only its owner, in both directions', async () => {
      for (const [frozen, free] of [['rider', 'driver'], ['driver', 'rider']] as const) {
        const r = await split();
        const ata = b.ata(b[frozen].publicKey);
        await b.freeze(ata);
        await b.payOut(r, free);
        await b.refused(b.payOut(r, frozen), 'TokenAccountFrozen');
        await b.refused(b.close(r), 'StillOwed');
        await b.thaw(ata);
        await b.payOut(r, frozen);
        await b.close(r);
      }
    });

    it('a frozen vault loses nothing: the ride settles and pays out after the thaw', async () => {
      const r = await b.rideIn('ended');
      await b.freeze(r.vault);
      await b.act('confirm', rider, r);
      await b.refused(b.payOut(r, 'driver'), 'TokenAccountFrozen');
      await b.thaw(r.vault);
      await b.settles(r, 0, FARE);
    });

    it('an ATA that was signed over to somebody else is not paid; its side can still collect elsewhere', async () => {
      const r = await split();
      await b.setAtaOwner(driver, driver.publicKey, attacker.publicKey);
      await b.refused(b.payOut(r, 'driver'), 'InvalidDestination');
      const other = await b.extraAccount(driver.publicKey);
      await b.payOut(r, 'driver', { signer: driver, destination: other });
      expect(await b.balance(other)).to.equal(FARE - SHARE);
      await b.setAtaOwner(attacker, driver.publicKey, driver.publicKey);
    });

    it('after 30 days anyone can pay a side into any account it owns, so its lost ATA cannot keep the rent', async () => {
      const rent = await b.lamports(payer.publicKey);
      const r = await split();
      await b.payOut(r, 'rider');
      await b.setAtaOwner(driver, driver.publicKey, attacker.publicKey);
      // Anyone can create an account for the driver; the driver need not do anything.
      const other = await b.extraAccount(driver.publicKey);
      await b.wait(30 * DAY - 1);
      await b.refused(b.payOut(r, 'driver', { destination: other }), 'InvalidDestination');
      await b.refused(b.close(r), 'StillOwed');
      await b.wait(1);
      for (const stolen of [b.ata(driver.publicKey), b.ata(attacker.publicKey), b.ata(rider.publicKey)]) {
        await b.refused(b.payOut(r, 'driver', { destination: stolen }), 'InvalidDestination');
      }
      await b.payOut(r, 'driver', { destination: other });
      expect(await b.balance(other)).to.equal(FARE - SHARE);
      await b.close(r);
      expect(await b.lamports(payer.publicKey)).to.equal(rent);
      await b.setAtaOwner(attacker, driver.publicKey, driver.publicKey);
    });

    it('closes only when both are paid, and only to the payer', async () => {
      const r = await split();
      await b.refused(b.close(await b.rideIn('inTrip')), 'InvalidState');
      await b.payOut(r, 'driver');
      await b.refused(b.close(r), 'StillOwed');
      await b.payOut(r, 'rider');
      await b.refused(b.close(r, { payer: attacker.publicKey }), 'Unauthorized');
      await b.close(r);
      expect(await b.lamports(attacker.publicKey)).to.equal(0);
    });

    it('tokens sent to the vault by hand change no payout and cannot keep it from closing', async () => {
      const r = await split();
      await b.transfer(attacker, r.vault, 1);
      await b.payOut(r, 'rider');
      await b.payOut(r, 'driver');
      expect(await b.balance(r.vault)).to.equal(1);
      await b.refused(b.close(r), 'PayerAccountMissing');
      await b.refused(b.close(r, { payerUsdc: b.ata(attacker.publicKey) }), 'ConstraintTokenOwner');
      await b.close(r, { payerUsdc: b.ata(payer.publicKey) });
      expect(await b.exists(r.vault)).to.equal(false);
    });
  });

  it('random fares and offers: each side gets its exact share', async () => {
    for (let i = 0; i < 12; i++) {
      const fare = 7_000_000 + Math.floor(Math.random() * 24_300) * 10_000;
      const refund = Math.floor(Math.random() * (fare / 10_000 + 1)) * 10_000;
      const r = await b.rideIn('agreeing', fare);
      await b.offer(driver, r, refund);
      await b.acceptOffer(rider, r, refund);
      const paid = [await b.balance(b.ata(rider.publicKey)), await b.balance(b.ata(driver.publicKey))];
      if (refund > 0) await b.payOut(r, 'rider');
      if (refund < fare) await b.payOut(r, 'driver');
      expect((await b.balance(b.ata(rider.publicKey))) - paid[0], `${refund} of ${fare}`).to.equal(refund);
      expect((await b.balance(b.ata(driver.publicKey))) - paid[1]).to.equal(fare - refund);
      await b.close(r);
    }
  });

  it('a ride names the version of its layout and keeps room for later fields', async () => {
    const ride = await b.fetch(await b.rideIn('panel'));
    expect(ride.version).to.equal(1);
    expect(ride.reserved).to.deep.equal(Array(64).fill(0));
  });

  it('no instruction lets the admin touch a ride', async () => {
    const withConfig = b.rides.idl.instructions.filter((ix) => ix.accounts.some((a) => a.name === 'config')).map((ix) => ix.name);
    expect(withConfig.sort()).to.deep.equal(['acceptAdmin', 'bookRide', 'initializeConfig', 'proposeAdmin', 'setPaused']);
    const r = await b.rideIn('ended');
    for (const name of ['confirm', 'cancelRide', 'askPanel', 'startTrip']) await b.refused(b.act(name, b.admin, r), 'Unauthorized');
    await b.refused(b.act('openDispute', b.admin, r, new BN(FARE)), 'Unauthorized');
  });
});
