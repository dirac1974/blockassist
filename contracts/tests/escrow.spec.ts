// CONTRACT-002 / CONTRACT-004 escrow program tests (local validator).
//
// Time-gated positive paths (finalize_optimistic, reclaim_expired,
// expire_dispute, the timer-race rejections) live in escrow-time.spec.ts under
// bankrun. Ruling paths (resolve_dispute via the dispute program) live in
// dispute.spec.ts.

import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccount,
  getAssociatedTokenAddressSync,
  transfer,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import {
  Programs,
  OrderRef,
  pda,
  airdrop,
  setupProtocol,
  fundUsdc,
  tokenBalance,
  accountExists,
  createListing,
  initEscrow,
  fundEscrow,
  acceptEscrow,
  acceptEscrowIx,
  markDelivered,
  disputeEscrow,
  openOrder,
  expectError,
  workspacePrograms,
  cpiEvents,
  LISTING_FEE,
} from './helpers';

describe('escrow', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const p: Programs = workspacePrograms();

  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const stranger = Keypair.generate();
  let usdcMint: PublicKey;
  let customerUsdc: PublicKey;
  let assistantUsdc: PublicKey;
  let strangerUsdc: PublicKey;

  before(async () => {
    usdcMint = await setupProtocol(provider);
    for (const kp of [customer, assistant, stranger]) await airdrop(provider, kp.publicKey, 5);
    customerUsdc = await fundUsdc(provider, usdcMint, customer.publicKey, 500_000_000);
    assistantUsdc = await fundUsdc(provider, usdcMint, assistant.publicKey, 10_000_000);
    strangerUsdc = await fundUsdc(provider, usdcMint, stranger.publicKey, 10_000_000);
  });

  const order = (amount: number) =>
    openOrder(p, usdcMint, customer, customerUsdc, assistant, assistantUsdc, new BN(amount));

  function acceptDelivery(o: OrderRef) {
    return p.escrow.methods
      .acceptDelivery()
      .accountsPartial({
        customer: customer.publicKey,
        escrow: o.escrow,
        vaultUsdc: o.vault,
        assistantUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([customer])
      .rpc();
  }

  it('init → fund → accept (real listing) → deliver → manual accept → close_settled', async () => {
    const amount = 10_000_000;
    const listerBefore = await tokenBalance(provider, assistantUsdc);
    const { order: o, listing } = await order(amount);

    // Listing accepted through the escrow CPI: fee refunded, listing + fee vault closed.
    expect(await tokenBalance(provider, assistantUsdc)).to.equal(listerBefore);
    expect(await accountExists(provider, listing.listing)).to.equal(false);
    expect(await accountExists(provider, listing.feeVault)).to.equal(false);

    let esc = await p.escrow.account.escrow.fetch(o.escrow);
    expect(esc.state.inProgress).to.not.equal(undefined);
    expect((esc.assistant as PublicKey).equals(assistant.publicKey)).to.equal(true);

    await markDelivered(p, assistant, o);
    esc = await p.escrow.account.escrow.fetch(o.escrow);
    expect(Buffer.from(esc.deliverableHash as number[]).equals(Buffer.alloc(32))).to.equal(false);

    const before = await tokenBalance(provider, assistantUsdc);
    await acceptDelivery(o);
    expect((await tokenBalance(provider, assistantUsdc)) - before).to.equal(amount);
    esc = await p.escrow.account.escrow.fetch(o.escrow);
    expect(esc.state.completed).to.not.equal(undefined);

    // F2: permissionless rent reclaim; rent goes to the customer.
    const lamportsBefore = await provider.connection.getBalance(customer.publicKey);
    await p.escrow.methods
      .closeSettled()
      .accountsPartial({
        cranker: stranger.publicKey,
        escrow: o.escrow,
        customer: customer.publicKey,
        vaultUsdc: o.vault,
        recipientUsdc: assistantUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([stranger])
      .rpc();
    expect(await accountExists(provider, o.escrow)).to.equal(false);
    expect(await accountExists(provider, o.vault)).to.equal(false);
    expect(await provider.connection.getBalance(customer.publicKey)).to.be.greaterThan(lamportsBefore);
  });

  it('events are emitted through emit_cpi! and every escrow event names the escrow account', async () => {
    const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(2_000_000));
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(2_000_000));
    const sig = await p.escrow.methods
      .fundEscrow()
      .accountsPartial({ customer: customer.publicKey, escrow: o.escrow, customerUsdc, vaultUsdc: o.vault, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([customer])
      .rpc();
    const events = await cpiEvents(provider, p.escrow, sig);
    expect(events.map((e) => e.name)).to.deep.equal(['escrowEvent', 'escrowFunded']);
    for (const e of events) expect((e.data.escrow as PublicKey).equals(o.escrow), e.name).to.equal(true);
    expect(events[0].data.from.initialized).to.not.equal(undefined);
    expect(events[0].data.to.funded).to.not.equal(undefined);
    expect((events[1].data.amount as BN).toNumber()).to.equal(2_000_000);
    // Nothing is left in the logs for log-only parsers to find.
    const tx = await provider.connection.getTransaction(sig, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    expect((tx?.meta?.logMessages ?? []).filter((l) => l.startsWith('Program data:'))).to.deep.equal([]);
  });

  it('rejects fund_escrow on an already-funded escrow', async () => {
    const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(5_000_000));
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(5_000_000));
    await fundEscrow(p, customer, customerUsdc, o);
    await expectError(fundEscrow(p, customer, customerUsdc, o), 'InvalidStateTransition', 6000);
  });

  it('rejects a mint other than the configured USDC mint (init_escrow)', async () => {
    const fakeMint = await createMint(provider.connection, customer, customer.publicKey, null, 6);
    const orderId = randomBytes(32);
    const escrow = pda.escrow(orderId, customer.publicKey, p.escrow.programId);
    await expectError(
      p.escrow.methods
        .initEscrow([...orderId], [...randomBytes(32)], [...randomBytes(32)], [...randomBytes(32)], new BN(1_000_000), assistant.publicKey)
        .accountsPartial({
          customer: customer.publicKey,
          config: pda.config(p.escrow.programId),
          escrow,
          usdcMint: fakeMint,
          vaultUsdc: getAssociatedTokenAddressSync(fakeMint, escrow, true),
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .signers([customer])
        .rpc(),
      'WrongMint',
      6009,
    );
  });

  it('rejects finalize_optimistic before the challenge window has elapsed', async () => {
    const { order: o } = await order(2_000_000);
    await markDelivered(p, assistant, o);
    await expectError(
      p.escrow.methods
        .finalizeOptimistic()
        .accountsPartial({ cranker: stranger.publicKey, escrow: o.escrow, vaultUsdc: o.vault, assistantUsdc, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([stranger])
        .rpc(),
      'WindowNotElapsed',
      6003,
    );
  });

  it('rejects finalize_optimistic on orders at or above the affirmative-accept threshold', async () => {
    const { order: o } = await order(75_000_000);
    await markDelivered(p, assistant, o);
    await expectError(
      p.escrow.methods
        .finalizeOptimistic()
        .accountsPartial({ cranker: stranger.publicKey, escrow: o.escrow, vaultUsdc: o.vault, assistantUsdc, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([stranger])
        .rpc(),
      'OverThreshold',
      6005,
    );
  });

  it('AUDIT-001 C-1: finalize_optimistic rejects a destination not owned by the assistant (ConstraintTokenOwner)', async () => {
    // The token::authority constraint is checked before the handler, so this
    // fails with ConstraintTokenOwner (2015) regardless of the window; the
    // bankrun spec repeats it after the window has elapsed.
    const { order: o } = await order(2_000_000);
    await markDelivered(p, assistant, o);
    await expectError(
      p.escrow.methods
        .finalizeOptimistic()
        .accountsPartial({ cranker: stranger.publicKey, escrow: o.escrow, vaultUsdc: o.vault, assistantUsdc: strangerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([stranger])
        .rpc(),
      'ConstraintTokenOwner',
      2015,
    );
  });

  it('cancel_pre_fund closes the escrow PDA and the vault, sweeping donations (F1)', async () => {
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, randomBytes(32), new BN(3_000_000));
    // A donation into the vault must not brick the close: it is swept to the customer.
    await transfer(provider.connection, stranger, strangerUsdc, o.vault, stranger, 1n);
    const before = await tokenBalance(provider, customerUsdc);
    await p.escrow.methods
      .cancelPreFund()
      .accountsPartial({ customer: customer.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([customer])
      .rpc();
    expect(await accountExists(provider, o.escrow)).to.equal(false);
    expect(await accountExists(provider, o.vault)).to.equal(false);
    expect((await tokenBalance(provider, customerUsdc)) - before).to.equal(1);
  });

  it('cancel_pre_progress refunds the full vault and closes the escrow (Funded, no assistant yet)', async () => {
    const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(4_000_000));
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(4_000_000));
    const before = await tokenBalance(provider, customerUsdc);
    await fundEscrow(p, customer, customerUsdc, o);
    await p.escrow.methods
      .cancelPreProgress()
      .accountsPartial({ customer: customer.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([customer])
      .rpc();
    expect(await tokenBalance(provider, customerUsdc)).to.equal(before);
    expect(await accountExists(provider, o.escrow)).to.equal(false);
    expect(await accountExists(provider, o.vault)).to.equal(false);
  });

  it('cancel_pre_progress is refused once an assistant has accepted', async () => {
    const { order: o } = await order(4_000_000);
    await expectError(
      p.escrow.methods
        .cancelPreProgress()
        .accountsPartial({ customer: customer.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([customer])
        .rpc(),
      'InvalidStateTransition',
      6000,
    );
  });

  describe('listing link (C)', () => {
    it('rejects accept by a signer who is not the customer-approved assistant, even with their own matching listing', async () => {
      const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(4_000_000));
      const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(4_000_000));
      await fundEscrow(p, customer, customerUsdc, o);

      // Stranger lists under the same listing_id and price (a different PDA: seeds include the lister).
      const strangerListing = await createListing(p, usdcMint, stranger, strangerUsdc, new BN(4_000_000), 3600, listing.listingId);
      await expectError(acceptEscrowIx(p, stranger, strangerUsdc, o, strangerListing).rpc(), 'Unauthorized', 6001);

      await acceptEscrow(p, assistant, assistantUsdc, o, listing);
      const esc = await p.escrow.account.escrow.fetch(o.escrow);
      expect(esc.state.inProgress).to.not.equal(undefined);
    });

    it('rejects accept when escrow.amount != listing price', async () => {
      const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(4_000_000));
      const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(3_999_999));
      await fundEscrow(p, customer, customerUsdc, o);
      await expectError(acceptEscrowIx(p, assistant, assistantUsdc, o, listing).rpc(), 'AmountMismatch', 6002);
    });

    it('rejects accept against a listing with a different listing_id', async () => {
      const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(4_000_000));
      const other = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(4_000_000));
      const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(4_000_000));
      await fundEscrow(p, customer, customerUsdc, o);
      await expectError(acceptEscrowIx(p, assistant, assistantUsdc, o, other).rpc(), 'ListingMismatch', 6010);
    });

    it('a listing can back only one escrow (it closes on accept)', async () => {
      const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(4_000_000));
      const o1 = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(4_000_000));
      const o2 = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(4_000_000));
      await fundEscrow(p, customer, customerUsdc, o1);
      await fundEscrow(p, customer, customerUsdc, o2);
      await acceptEscrow(p, assistant, assistantUsdc, o1, listing);
      await expectError(acceptEscrowIx(p, assistant, assistantUsdc, o2, listing).rpc(), 'AccountNotInitialized', 3012);
    });
  });

  describe('dispute authority (A)', () => {
    async function disputed(): Promise<OrderRef> {
      const { order: o } = await order(6_000_000);
      await disputeEscrow(p, customer, o);
      return o;
    }

    function resolveAs(signer: Keypair, o: OrderRef, refund: boolean, destination: PublicKey) {
      return p.escrow.methods
        .resolveDispute(refund)
        .accountsPartial({
          resolver: signer.publicKey,
          escrow: o.escrow,
          vaultUsdc: o.vault,
          destinationUsdc: destination,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([signer])
        .rpc();
    }

    it('the customer cannot self-resolve a dispute (no arbiter field any more)', async () => {
      const o = await disputed();
      await expectError(resolveAs(customer, o, true, customerUsdc), 'ConstraintSeeds', 2006);
    });

    it('a non-resolver signer cannot call escrow.resolve_dispute', async () => {
      const o = await disputed();
      await expectError(resolveAs(stranger, o, false, assistantUsdc), 'ConstraintSeeds', 2006);
      await expectError(resolveAs(assistant, o, false, assistantUsdc), 'ConstraintSeeds', 2006);
    });

    it('only a party can dispute', async () => {
      const { order: o } = await order(6_000_000);
      await expectError(disputeEscrow(p, stranger, o), 'Unauthorized', 6001);
    });

    it('records disputed_at on dispute', async () => {
      const o = await disputed();
      const esc = await p.escrow.account.escrow.fetch(o.escrow);
      expect(esc.state.disputed).to.not.equal(undefined);
      expect((esc.disputedAt as BN).toNumber()).to.be.greaterThan(0);
    });

    it('expire_dispute is refused inside the response window', async () => {
      const o = await disputed();
      await expectError(
        p.escrow.methods
          .expireDispute()
          .accountsPartial({ cranker: stranger.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
          .signers([stranger])
          .rpc(),
        'WindowNotElapsed',
        6003,
      );
    });
  });

  it('mark_delivered rejects an all-zero deliverable hash', async () => {
    const { order: o } = await order(2_000_000);
    await expectError(
      p.escrow.methods
        .markDelivered([...Buffer.alloc(32)])
        .accountsPartial({ assistant: assistant.publicKey, escrow: o.escrow })
        .signers([assistant])
        .rpc(),
      'BadOrderHash',
      6006,
    );
  });

  it('a vault ATA pre-created by a third party does not block init_escrow (init_if_needed)', async () => {
    const orderId = randomBytes(32);
    const escrow = pda.escrow(orderId, customer.publicKey, p.escrow.programId);
    await createAssociatedTokenAccount(provider.connection, stranger, usdcMint, escrow, undefined, undefined, undefined, true);
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, randomBytes(32), new BN(1_000_000), orderId);
    expect(await accountExists(provider, o.escrow)).to.equal(true);
  });

  it('the listing fee is refunded on accept', async () => {
    const before = await tokenBalance(provider, assistantUsdc);
    const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(1_000_000));
    expect(before - (await tokenBalance(provider, assistantUsdc))).to.equal(LISTING_FEE);
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, new BN(1_000_000));
    await fundEscrow(p, customer, customerUsdc, o);
    await acceptEscrow(p, assistant, assistantUsdc, o, listing);
    expect(await tokenBalance(provider, assistantUsdc)).to.equal(before);
  });
});
