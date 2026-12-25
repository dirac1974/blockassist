// End-to-end against a local validator with the programs deployed upgradeable, the wallet
// as upgrade authority (see .github/workflows/ci-contracts.yml). Skipped unless
// BLOCKASSIST_RPC_URL is set:
//   BLOCKASSIST_RPC_URL=http://127.0.0.1:8899 ANCHOR_WALLET=~/.config/solana/id.json npm run test:integration
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token';
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, type TransactionInstruction } from '@solana/web3.js';
import { beforeAll, describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';

const RPC = process.env.BLOCKASSIST_RPC_URL;
const T = 120_000;

const sha256 = (bytes: Uint8Array): Uint8Array => createHash('sha256').update(bytes).digest();
const sha = (s: string): Uint8Array => sha256(Buffer.from(s));

describe.runIf(!!RPC)('localnet integration', () => {
  const connection = new Connection(RPC ?? 'http://127.0.0.1:8899', 'confirmed');
  const client = new sdk.BlockAssistClient(sdk.clusterConfig('localnet', { rpcUrl: RPC }), connection);
  const ids = client.ids;
  const walletPath = process.env.ANCHOR_WALLET ?? join(homedir(), '.config', 'solana', 'id.json');
  let wallet: Keypair;
  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const mediator = Keypair.generate();
  const cranker = Keypair.generate();
  const operator = Keypair.generate();
  const approver = Keypair.generate();
  let usdcMint: PublicKey;

  const send = (ixs: TransactionInstruction[], ...signers: Keypair[]) => client.send(ixs, signers);
  const balance = async (owner: PublicKey): Promise<bigint> => {
    const info = await connection.getTokenAccountBalance(sdk.usdcAta(usdcMint, owner)).catch(() => null);
    return info ? BigInt(info.value.amount) : 0n;
  };
  const exists = async (k: PublicKey) => (await connection.getAccountInfo(k)) !== null;
  const escrowStatus = async (k: PublicKey) => (await client.getEscrow(k)).status;
  const events = (sig: string) => client.getEvents(sig);

  async function listingAndEscrow(price: bigint) {
    const l = await client.createListing({ lister: assistant.publicKey, title: 'Airport pickup', termsHash: sha('terms'), priceUsdcBase: price });
    await send(l.instructions, assistant);
    const e = await client.createAndFundEscrow({
      customer: customer.publicKey,
      lister: assistant.publicKey,
      listingId: l.listingId,
      orderHash: sha('order'),
      termsHash: sha('terms'),
    });
    const sig = await send(e.instructions, customer);
    return { ...l, ...e, fundSig: sig };
  }

  async function inProgress(price: bigint) {
    const o = await listingAndEscrow(price);
    await send((await client.acceptListing({ assistant: assistant.publicKey, escrow: o.escrow })).instructions, assistant);
    return o;
  }

  beforeAll(async () => {
    wallet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(walletPath, 'utf8'))));
    for (const kp of [wallet, customer, assistant, mediator, cranker]) {
      const sig = await connection.requestAirdrop(kp.publicKey, 10 * LAMPORTS_PER_SOL);
      await connection.confirmTransaction(sig, 'confirmed');
    }
    const existing = await sdk.fetchEscrowConfig(connection, ids);
    usdcMint = existing?.usdcMint ?? (await createMint(connection, wallet, wallet.publicKey, null, sdk.USDC_DECIMALS));
    const admin = { authority: wallet.publicKey, usdcMint, admin: wallet.publicKey };
    const init: TransactionInstruction[] = [];
    if (!existing) init.push(sdk.escrowInitializeConfigIx(ids, admin));
    if (!(await sdk.fetchMarketplaceConfig(connection, ids)))
      init.push(sdk.marketplaceInitializeConfigIx(ids, { ...admin, feeTreasury: wallet.publicKey }));
    if (!(await sdk.fetchCollateralConfig(connection, ids))) init.push(sdk.collateralInitializeConfigIx(ids, admin));
    if (!(await sdk.fetchRidesConfig(connection, ids))) init.push(sdk.ridesInitializeConfigIx(ids, admin));
    if (!(await sdk.fetchDisputeConfig(connection, ids)))
      init.push(sdk.disputeInitializeConfigIx(ids, { ...admin, mediator: mediator.publicKey }));
    else init.push(sdk.setMediatorIx(ids, { admin: wallet.publicKey, mediator: mediator.publicKey }));
    await send(init, wallet);
    // On its own: with the approver's signature all of them no longer fit into one transaction.
    if (!(await sdk.fetchJuryConfig(connection, ids))) {
      const roles = { admin: wallet.publicKey, operator: operator.publicKey, approver: approver.publicKey };
      await send([sdk.juryInitializeConfigIx(ids, { authority: wallet.publicKey, ...roles })], wallet, approver);
    }
    expect((await sdk.fetchDisputeConfig(connection, ids))?.mediator.equals(mediator.publicKey)).toBe(true);
    expect((await client.getUsdcMint()).equals(usdcMint)).toBe(true);

    for (const [kp, usd] of [
      [customer, '500'],
      [assistant, '100'],
    ] as const) {
      const ata = await getOrCreateAssociatedTokenAccount(connection, wallet, usdcMint, kp.publicKey);
      await mintTo(connection, wallet, usdcMint, ata.address, wallet, sdk.usdToBase(usd));
    }
  }, T);

  it('registry: register and update a profile', async () => {
    await send([sdk.registerAssistantIx(ids, { assistant: assistant.publicKey, metadataHash: sha('profile') })], assistant);
    await send([sdk.updateProfileIx(ids, { assistant: assistant.publicKey, metadataHash: sha('profile2'), active: true })], assistant);
    const p = await sdk.fetchAssistantProfile(connection, ids, sdk.registryProfilePda(ids, assistant.publicKey));
    expect(p?.active).toBe(true);
    expect(Buffer.from(p!.metadataHash)).toEqual(Buffer.from(sha('profile2')));
  }, T);

  it('collateral: deposit (creates the account) and withdraw', async () => {
    const before = await balance(assistant.publicKey);
    const dep = await client.depositCollateral({ assistant: assistant.publicKey, amount: sdk.usdToBase('50') });
    expect(dep.instructions).toHaveLength(2);
    await send(dep.instructions, assistant);
    await send((await client.withdrawCollateral({ assistant: assistant.publicKey, amount: sdk.usdToBase('5') })).instructions, assistant);
    const c = await sdk.fetchCollateral(connection, ids, dep.collateral);
    expect(c?.balance).toBe(sdk.usdToBase('45'));
    expect(c?.available).toBe(sdk.usdToBase('45'));
    expect(before - (await balance(assistant.publicKey))).toBe(sdk.usdToBase('45'));
    expect((await client.depositCollateral({ assistant: assistant.publicKey, amount: 1n })).instructions).toHaveLength(1);
  }, T);

  it('listing: create and cancel refunds the fee and closes the listing', async () => {
    const before = await balance(assistant.publicKey);
    const l = await client.createListing({ lister: assistant.publicKey, title: 'Grocery run', termsHash: sha('t'), priceUsdcBase: 1_000_000n });
    await send(l.instructions, assistant);
    const listing = await sdk.fetchListing(connection, ids, l.listing);
    expect(listing?.status).toBe(sdk.ListingStatus.Open);
    expect(listing?.title).toBe('Grocery run');
    expect(before - (await balance(assistant.publicKey))).toBe(sdk.LISTING_FEE_USDC_BASE);
    await send((await client.cancelListing({ lister: assistant.publicKey, listingId: l.listingId })).instructions, assistant);
    expect(await balance(assistant.publicKey)).toBe(before);
    expect(await exists(l.listing)).toBe(false);
  }, T);

  it('happy path: list -> fund -> accept -> deliver -> accept delivery -> close', async () => {
    const price = sdk.usdToBase('25');
    const customerStart = await balance(customer.publicKey);
    const assistantStart = await balance(assistant.publicKey);

    const o = await listingAndEscrow(price);
    expect(await escrowStatus(o.escrow)).toBe(sdk.EscrowStatus.Funded);
    expect(o.amount).toBe(price);
    const funded = await events(o.fundSig);
    expect(funded.map((e) => e.name)).toEqual(['escrowEvent', 'escrowEvent', 'escrowFunded']);
    const last = funded[1];
    if (last.name !== 'escrowEvent') throw new Error('expected escrowEvent');
    expect([last.data.from, last.data.to]).toEqual([sdk.EscrowStatus.Initialized, sdk.EscrowStatus.Funded]);
    // Every escrow event names its escrow (emit_cpi!, parsed from inner instructions).
    for (const e of funded) expect((e.data as { escrow: PublicKey }).escrow.equals(o.escrow)).toBe(true);
    const tx = await connection.getTransaction(o.fundSig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    expect(tx?.meta?.logMessages?.some((l) => l.startsWith('Program data: '))).toBe(false);
    expect(sdk.parseCpiEvents(ids, sdk.innerInstructions(tx!))).toHaveLength(3);

    await send((await client.acceptListing({ assistant: assistant.publicKey, escrow: o.escrow })).instructions, assistant);
    expect(await escrowStatus(o.escrow)).toBe(sdk.EscrowStatus.InProgress);
    expect(await exists(o.listing)).toBe(false);

    const deliverableHash = sha('deliverable');
    await send((await client.markDelivered({ assistant: assistant.publicKey, escrow: o.escrow, deliverableHash })).instructions, assistant);
    const delivered = await client.getEscrow(o.escrow);
    expect(delivered.status).toBe(sdk.EscrowStatus.AwaitingAcceptance);
    expect(Buffer.from(delivered.deliverableHash)).toEqual(Buffer.from(deliverableHash));

    const sig = await send((await client.acceptDelivery({ customer: customer.publicKey, escrow: o.escrow })).instructions, customer);
    expect(await escrowStatus(o.escrow)).toBe(sdk.EscrowStatus.Completed);
    const fin = (await events(sig)).find((e) => e.name === 'escrowFinalized');
    expect(fin?.data).toEqual({ escrow: o.escrow, amount: price, mode: sdk.FinalizeMode.Manual });

    await send((await client.closeSettled({ cranker: cranker.publicKey, escrow: o.escrow })).instructions, cranker);
    expect(await exists(o.escrow)).toBe(false);
    expect(await exists(o.vault)).toBe(false);
    expect(customerStart - (await balance(customer.publicKey))).toBe(price);
    expect((await balance(assistant.publicKey)) - assistantStart).toBe(price);
  }, T);

  it('cancel before progress refunds the customer', async () => {
    const start = await balance(customer.publicKey);
    const o = await listingAndEscrow(sdk.usdToBase('3'));
    await send((await client.cancelPreProgress({ customer: customer.publicKey, escrow: o.escrow })).instructions, customer);
    expect(await exists(o.escrow)).toBe(false);
    expect(await balance(customer.publicKey)).toBe(start);
    await send((await client.cancelListing({ lister: assistant.publicKey, listingId: o.listingId })).instructions, assistant);
  }, T);

  it('dispute: open case (locks collateral), evidence, mediator refunds the customer, close', async () => {
    const price = sdk.usdToBase('20');
    const o = await inProgress(price);
    await send((await client.markDelivered({ assistant: assistant.publicKey, escrow: o.escrow, deliverableHash: sha('d') })).instructions, assistant);
    await send((await client.disputeDelivery({ disputer: customer.publicKey, escrow: o.escrow })).instructions, customer);
    expect(await escrowStatus(o.escrow)).toBe(sdk.EscrowStatus.Disputed);

    const beforeCase = await balance(customer.publicKey);
    const opened = await client.openCase({ opener: customer.publicKey, escrow: o.escrow });
    const openSig = await send(opened.instructions, customer);
    expect(beforeCase - (await balance(customer.publicKey))).toBe(sdk.MIN_BOND_USDC_BASE);
    const names = (await events(openSig)).map((e) => `${e.program}.${e.name}`);
    expect(names).toEqual(['collateral.collateralLocked', 'dispute.caseOpened']);

    const c = await client.getCase(o.escrow);
    const collateral = sdk.collateralPda(ids, assistant.publicKey);
    expect(c.collateral?.equals(collateral)).toBe(true);
    expect((await sdk.fetchCollateral(connection, ids, collateral))?.lockCount).toBe(1);

    await send((await client.submitEvidence({ submitter: customer.publicKey, escrow: o.escrow, evidenceHash: sha('photo') })).instructions, customer);
    await send((await client.submitEvidence({ submitter: assistant.publicKey, escrow: o.escrow, evidenceHash: sha('receipt') })).instructions, assistant);

    const ruled = await client.rule({ mediator: mediator.publicKey, escrow: o.escrow, refundCustomer: true });
    expect(ruled.winner.equals(customer.publicKey)).toBe(true);
    const ruleSig = await send(ruled.instructions, mediator);
    expect((await balance(customer.publicKey)) - beforeCase).toBe(price);
    expect(await escrowStatus(o.escrow)).toBe(sdk.EscrowStatus.Refunded);
    expect(await exists(opened.case)).toBe(false);
    const col = await sdk.fetchCollateral(connection, ids, collateral);
    expect([col?.lockCount, col?.lockedAmount]).toEqual([0, 0n]);
    const ruleEvents = (await events(ruleSig)).map((e) => `${e.program}.${e.name}`);
    expect(ruleEvents).toEqual(
      expect.arrayContaining(['escrow.escrowEvent', 'escrow.escrowResolved', 'collateral.collateralUnlocked', 'dispute.caseRuled']),
    );

    await send((await client.closeSettled({ cranker: cranker.publicKey, escrow: o.escrow })).instructions, cranker);
    expect(await exists(o.escrow)).toBe(false);
  }, T);

  it('ride: sponsor pays the rent, rider and driver own no SOL; confirm pays the driver', async () => {
    const [rider, driver, sponsor] = [Keypair.generate(), Keypair.generate(), cranker];
    const riderAta = await getOrCreateAssociatedTokenAccount(connection, wallet, usdcMint, rider.publicKey);
    await mintTo(connection, wallet, usdcMint, riderAta.address, wallet, sdk.usdToBase('30'));
    const fare = sdk.usdToBase('14.20');
    const termsHash = sha('32 random bytes and the terms');

    const o = await client.bookRide({ payer: sponsor.publicKey, rider: rider.publicKey, driver: driver.publicKey, fare, termsHash });
    const booked = await events(await send(o.instructions, sponsor, rider));
    expect(booked.map((e) => e.name)).toEqual(['rideBooked']);
    expect(await balance(rider.publicKey)).toBe(sdk.usdToBase('15.80'));
    expect((await client.getRide(o.ride)).status).toBe(sdk.RideStatus.Booked);

    const step = (kp: Keypair, i: TransactionInstruction) => send([i], sponsor, kp);
    const by = (kp: Keypair) => ({ signer: kp.publicKey, ride: o.ride });
    await step(driver, sdk.acceptRideIx(ids, { driver: driver.publicKey, ride: o.ride, fare, termsHash }));
    await step(driver, sdk.markArrivedIx(ids, by(driver)));
    await step(rider, sdk.startTripIx(ids, by(rider)));
    await step(driver, sdk.endTripIx(ids, by(driver)));
    expect((await client.getRide(o.ride)).status).toBe(sdk.RideStatus.Ended);

    const paid = await client.confirmAndPay({ rider: rider.publicKey, ride: o.ride, feePayer: sponsor.publicKey });
    const ev = await events(await send(paid.instructions, sponsor, rider));
    expect(ev.map((e) => e.name)).toEqual(['rideMoved', 'rideSettled', 'ridePaid']);
    expect(ev[1].data).toEqual({ ride: o.ride, by: sdk.RideSettledBy.Rider, riderAmount: 0n, driverAmount: fare });
    expect(await balance(driver.publicKey)).toBe(fare);

    await send((await client.closeRide({ signer: sponsor.publicKey, ride: o.ride })).instructions, sponsor);
    expect(await exists(o.ride)).toBe(false);
    expect(await exists(o.vault)).toBe(false);
    for (const kp of [rider, driver]) expect(await connection.getBalance(kp.publicKey)).toBe(0);
  }, T);

  it('ride: a signed offer divides the fare and pays both sides', async () => {
    const [rider, driver] = [customer, assistant];
    const start = [await balance(rider.publicKey), await balance(driver.publicKey)];
    const [fare, refund] = [sdk.usdToBase('20'), sdk.usdToBase('3.33')];
    const termsHash = sha('other terms');
    const o = await client.bookRide({ payer: rider.publicKey, rider: rider.publicKey, driver: driver.publicKey, fare, termsHash });
    await send(o.instructions, rider);
    const by = (kp: Keypair) => ({ signer: kp.publicKey, ride: o.ride });
    await send([sdk.acceptRideIx(ids, { driver: driver.publicKey, ride: o.ride, fare, termsHash }), sdk.markArrivedIx(ids, by(driver))], driver);
    await send([sdk.startTripIx(ids, by(rider)), sdk.endTripIx(ids, by(rider))], rider);
    const opened = await events(await send([sdk.openRideDisputeIx(ids, { ...by(rider), asked: refund * 2n })], rider));
    expect(opened.map((e) => e.name)).toEqual(['rideMoved', 'disputeOpened']);
    await send([sdk.makeOfferIx(ids, { ...by(driver), refund })], driver);
    expect((await client.getRide(o.ride)).driverOffer).toBe(refund);
    await expect(send([sdk.acceptOfferIx(ids, { ...by(rider), refund: refund * 2n })], rider)).rejects.toThrow(/0x1777/);
    await send([sdk.acceptOfferIx(ids, { ...by(rider), refund })], rider);

    const payouts = await client.payOutRide({ signer: cranker.publicKey, ride: o.ride });
    expect(payouts.map((p) => p.to)).toEqual([sdk.RideParty.Rider, sdk.RideParty.Driver]);
    for (const p of payouts) await send(p.instructions, cranker);
    expect(await client.payOutRide({ signer: cranker.publicKey, ride: o.ride })).toEqual([]);
    await send((await client.closeRide({ signer: cranker.publicKey, ride: o.ride })).instructions, cranker);
    expect((await balance(rider.publicKey)) - start[0]).toBe(refund - fare);
    expect((await balance(driver.publicKey)) - start[1]).toBe(fare - refund);
  }, T);

  // The beacon that decides it comes 25 hours later; draw-validator.spec.ts goes on from there.
  it('ride: a dispute that asks for a panel names its beacon, and has none without lists', async () => {
    const [rider, driver] = [customer, assistant];
    const fare = sdk.usdToBase('10');
    const termsHash = sha('panel terms');
    const o = await client.bookRide({ payer: rider.publicKey, rider: rider.publicKey, driver: driver.publicKey, fare, termsHash });
    await send(o.instructions, rider);
    const { ride } = o;
    const by = (kp: Keypair) => ({ signer: kp.publicKey, ride });
    await send([sdk.acceptRideIx(ids, { driver: driver.publicKey, ride, fare, termsHash }), sdk.markArrivedIx(ids, by(driver))], driver);
    await send([sdk.startTripIx(ids, by(rider)), sdk.endTripIx(ids, by(rider))], rider);
    await send([sdk.openRideDisputeIx(ids, { ...by(rider), asked: fare }), sdk.askPanelIx(ids, by(rider))], rider);

    const { bookedAt, disputedAt } = await client.getRide(ride);
    expect(await client.getPanel(ride)).toBeNull();
    expect(await client.getDrawBeacon(ride)).toEqual({ round: 0, beacon: sdk.beaconAt(disputedAt + 25n * 3_600n) });
    expect(await client.getPoolFor(bookedAt)).toBeNull();
    const draw = { payer: cranker.publicKey, ride, round: 0, signature: new Uint8Array(64) };
    await expect(client.drawPanel(draw)).rejects.toThrow(/no lists were public/);
  }, T);

  it('jury lists: the operator submits them, the approver reviews and signs them; from then on they stay', async () => {
    const people = () => Array.from({ length: 21 }, () => Keypair.generate().publicKey);
    const [riders, drivers] = [people(), people()];
    const accounts = { payer: cranker.publicKey, operator: operator.publicKey, epoch: 0n };
    await send([sdk.startPoolIx(ids, accounts)], cranker, operator);
    const discarded = await send([sdk.closePoolIx(ids, { signer: operator.publicKey, epoch: 0n, payer: cranker.publicKey, draft: true })], cranker, operator);
    expect(await events(discarded)).toEqual([{ program: 'jury', name: 'poolClosed', data: { epoch: 0n } }]);
    expect(await sdk.fetchPool(connection, ids, 0n)).toBeNull();

    await send([sdk.startPoolIx(ids, accounts)], cranker, operator);
    for (const ix of sdk.addToPoolIxs(ids, { ...accounts, riders, drivers })) await send([ix], cranker, operator);
    expect((await sdk.fetchPool(connection, ids, 0n))?.postedAt).toBeNull();
    const eligibility = Uint8Array.from(sha('who may be a reviewer'));
    expect(await client.reviewSubmittedPool(sha256), 'not submitted yet').toBeNull();
    const submitted = await send([sdk.submitPoolIx(ids, { ...accounts, eligibility })], cranker, operator);

    const review = (await client.reviewSubmittedPool(sha256))!;
    // Before the approver signs, everybody can see that lists are waiting, and which.
    const waiting = { epoch: 0n, riders: 21, drivers: 21, operator: operator.publicKey, content: Uint8Array.from(review.content) };
    expect(await events(submitted)).toEqual([{ program: 'jury', name: 'poolSubmitted', data: waiting }]);
    const texts = (keys: PublicKey[]) => keys.map(String).sort();
    expect([review.riders, review.drivers].map((c) => texts(c.joined))).toEqual([texts(riders), texts(drivers)]);
    expect(review).toMatchObject({ previous: null, notBefore: 0n, riders: { left: [], slowEnough: true }, drivers: { left: [], slowEnough: true } });
    expect(review.draft.content).toEqual(Uint8Array.from(review.content));
    const approval = { approver: approver.publicKey, epoch: 0n, content: review.content };
    await expect(send([sdk.approvePoolIx(ids, { ...approval, content: sha('other lists') })], cranker, approver)).rejects.toThrow(/0x1788|WrongContent/);
    const sig = await send([sdk.approvePoolIx(ids, approval)], cranker, approver);
    const pool = (await sdk.fetchPool(connection, ids, 0n))!;
    expect(await events(sig)).toEqual([{ program: 'jury', name: 'poolPosted', data: { epoch: 0n, riders: 21, drivers: 21, postedAt: pool.postedAt, operator: operator.publicKey, approver: approver.publicKey, eligibility, content: Uint8Array.from(review.content) } }]);
    const sorted = (keys: PublicKey[]) => keys.map((key) => key.toBuffer().toString('hex')).sort();
    expect([pool.riders, pool.drivers].map((keys) => keys.map((key) => key.toBuffer().toString('hex')))).toEqual([sorted(riders), sorted(drivers)]);
    expect((await sdk.fetchJuryConfig(connection, ids))?.poolsPosted).toBe(1n);

    const [late] = sdk.addToPoolIxs(ids, { ...accounts, riders: [], drivers: people() });
    await expect(send([late], cranker, operator)).rejects.toThrow(/0x1785|PoolSubmitted/);
    expect(await client.reviewSubmittedPool(sha256)).toBeNull();
    // They serve rides booked 72 hours later, not before.
    expect(await client.getPoolFor(pool.postedAt! + 259_199n)).toBeNull();
    expect((await client.getPoolFor(pool.postedAt! + 259_200n))?.epoch).toBe(0n);
  }, T);

  it('pause: entry refused, exits still work, admin-only, PauseChanged emitted', async () => {
    const setPaused = async (program: sdk.PausableProgram, paused: boolean) =>
      send((await client.setPaused({ program, admin: wallet.publicKey, paused })).instructions, wallet);
    const o = await listingAndEscrow(sdk.usdToBase('2'));
    const start = await balance(customer.publicKey);

    await expect(
      send([sdk.setPausedIx('escrow', ids, { admin: customer.publicKey, paused: true })], customer),
    ).rejects.toThrow();

    const sig = await setPaused('escrow', true);
    await setPaused('collateral', true);
    try {
      expect(await client.pauseStatus()).toEqual({ escrow: true, marketplace: false, collateral: true, dispute: false, rides: false });
      const ev = await events(sig);
      expect(ev.map((e) => `${e.program}.${e.name}`)).toEqual(['escrow.pauseChanged']);

      const l = await client.createListing({ lister: assistant.publicKey, title: 'Paused', termsHash: sha('t'), priceUsdcBase: 1_000_000n });
      await send(l.instructions, assistant); // marketplace is not paused
      const e = await client.createAndFundEscrow({
        customer: customer.publicKey,
        lister: assistant.publicKey,
        listingId: l.listingId,
        orderHash: sha('o'),
        termsHash: sha('t'),
      });
      await expect(send(e.instructions, customer)).rejects.toThrow(/0x1774|Paused/);
      await expect(send((await client.acceptListing({ assistant: assistant.publicKey, escrow: o.escrow })).instructions, assistant)).rejects.toThrow();
      await expect(
        send((await client.depositCollateral({ assistant: assistant.publicKey, amount: 1n })).instructions, assistant),
      ).rejects.toThrow(/0x1778|Paused/);

      // Exits: the customer cancels and is refunded; the assistant withdraws collateral and cancels listings.
      await send((await client.cancelPreProgress({ customer: customer.publicKey, escrow: o.escrow })).instructions, customer);
      expect((await balance(customer.publicKey)) - start).toBe(sdk.usdToBase('2'));
      expect(await exists(o.escrow)).toBe(false);
      await send((await client.withdrawCollateral({ assistant: assistant.publicKey, amount: 1n })).instructions, assistant);
      for (const id of [o.listingId, l.listingId]) {
        await send((await client.cancelListing({ lister: assistant.publicKey, listingId: id })).instructions, assistant);
      }
    } finally {
      await setPaused('escrow', false);
      await setPaused('collateral', false);
    }
    expect(await client.pauseStatus()).toEqual({ escrow: false, marketplace: false, collateral: false, dispute: false, rides: false });
  }, T);

  it('two-step admin: propose, accept, hand back', async () => {
    const next = Keypair.generate();
    await connection.confirmTransaction(await connection.requestAirdrop(next.publicKey, LAMPORTS_PER_SOL), 'confirmed');
    await send((await client.proposeAdmin({ program: 'marketplace', admin: wallet.publicKey, newAdmin: next.publicKey })).instructions, wallet);
    let cfg = await sdk.fetchMarketplaceConfig(connection, ids);
    expect(cfg?.admin.equals(wallet.publicKey)).toBe(true);
    expect(cfg?.pendingAdmin?.equals(next.publicKey)).toBe(true);
    const sig = await send((await client.acceptAdmin({ program: 'marketplace', newAdmin: next.publicKey })).instructions, next);
    const ev = await events(sig);
    expect(ev.map((e) => e.name)).toEqual(['adminChanged']);
    cfg = await sdk.fetchMarketplaceConfig(connection, ids);
    expect(cfg?.admin.equals(next.publicKey)).toBe(true);
    expect(cfg?.pendingAdmin).toBeNull();
    await send([sdk.proposeAdminIx('marketplace', ids, { admin: next.publicKey, newAdmin: wallet.publicKey })], next);
    await send([sdk.acceptAdminIx('marketplace', ids, { newAdmin: wallet.publicKey })], wallet);
    expect((await sdk.fetchMarketplaceConfig(connection, ids))?.admin.equals(wallet.publicKey)).toBe(true);
  }, T);
});
