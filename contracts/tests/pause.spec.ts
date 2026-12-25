// CONTRACT-005 pause (SEC-F-001), both sides of the design rule:
//   - pause blocks entry / forward actions only: init_escrow, fund_escrow, accept_listing
//     (escrow and marketplace), create_listing, deposit, open_case;
//   - pause never blocks an exit, refund, delivery, dispute or settlement.
// The rides program's own pause test is in rides.spec.ts.
// Time-gated exits (reclaim_expired, expire_dispute, close_expired_case, finalize_optimistic,
// expire_listing) are checked under a full pause in escrow-time.spec.ts (bankrun).

import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import {
  Programs,
  OrderRef,
  PAUSABLE_PROGRAMS,
  pda,
  airdrop,
  setupProtocol,
  setPaused,
  whilePaused,
  cpiEvents,
  fundUsdc,
  tokenBalance,
  accountExists,
  createListing,
  initEscrow,
  fundEscrow,
  acceptEscrow,
  acceptEscrowIx,
  openOrder,
  markDelivered,
  disputeEscrow,
  expectError,
  workspacePrograms,
  mediator,
  MIN_BOND,
} from './helpers';

const PAUSED = { escrow: 6004, marketplace: 6011, collateral: 6008, dispute: 6013 };

describe('pause', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const p: Programs = workspacePrograms();

  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const stranger = Keypair.generate();
  let usdcMint: PublicKey;
  let customerUsdc: PublicKey;
  let assistantUsdc: PublicKey;

  before(async () => {
    usdcMint = await setupProtocol(provider);
    for (const kp of [customer, assistant, stranger]) await airdrop(provider, kp.publicKey, 5);
    customerUsdc = await fundUsdc(provider, usdcMint, customer.publicKey, 500_000_000);
    assistantUsdc = await fundUsdc(provider, usdcMint, assistant.publicKey, 100_000_000);
  });

  const collateralPda = () => pda.collateral(assistant.publicKey, p.collateral.programId);
  const collateralVault = () => getAssociatedTokenAddressSync(usdcMint, collateralPda(), true);
  const amount = new BN(5_000_000);

  const escrowCall = (method: string, signer: Keypair, accounts: Record<string, PublicKey>) =>
    p.escrow.methods[method]()
      .accountsPartial({ ...accounts, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([signer])
      .rpc();
  const custExit = (method: string, o: OrderRef) =>
    escrowCall(method, customer, { customer: customer.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc });

  function openCase(o: OrderRef) {
    const caseKey = pda.case(o.escrow, p.dispute.programId);
    return p.dispute.methods
      .openCase(new BN(MIN_BOND))
      .accountsPartial({
        opener: customer.publicKey,
        config: pda.config(p.dispute.programId),
        escrow: o.escrow,
        case: caseKey,
        usdcMint,
        openerUsdc: customerUsdc,
        bondVaultUsdc: getAssociatedTokenAddressSync(usdcMint, caseKey, true),
        resolver: pda.resolver(p.dispute.programId),
        assistantCollateral: collateralPda(),
        collateralVault: collateralVault(),
        collateralLock: pda.lock(collateralPda(), caseKey, p.collateral.programId),
        collateralProgram: p.collateral.programId,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([customer])
      .rpc();
  }

  const withdraw = (n: number) =>
    p.collateral.methods
      .withdraw(new BN(n))
      .accountsPartial({ assistant: assistant.publicKey, collateral: collateralPda(), vaultUsdc: collateralVault(), assistantUsdc })
      .signers([assistant])
      .rpc();
  const deposit = (n: number) =>
    p.collateral.methods
      .deposit(new BN(n))
      .accountsPartial({ assistant: assistant.publicKey, collateral: collateralPda(), assistantUsdc, vaultUsdc: collateralVault() })
      .signers([assistant])
      .rpc();

  it('set_paused is admin-only and emits PauseChanged', async () => {
    for (const program of PAUSABLE_PROGRAMS) {
      await expectError(
        p[program].methods
          .setPaused(true)
          .accountsPartial({ admin: stranger.publicKey, config: pda.config(p[program].programId) })
          .signers([stranger])
          .rpc(),
        'Unauthorized',
      );
      const sig = await setPaused(p, provider, program, true);
      try {
        const events = await cpiEvents(provider, p[program], sig);
        expect(events.map((e) => e.name), program).to.deep.equal(['pauseChanged']);
        expect(events[0].data.paused).to.equal(true);
        expect((events[0].data.admin as PublicKey).equals(provider.wallet.publicKey)).to.equal(true);
      } finally {
        await setPaused(p, provider, program, false);
      }
    }
  });

  it('escrow paused: init, fund and accept refused; cancel, deliver, dispute, accept delivery and close go through', async () => {
    const initialized = await initEscrow(p, usdcMint, customer, assistant.publicKey, randomBytes(32), amount);
    const fundedListing = await createListing(p, usdcMint, assistant, assistantUsdc, amount);
    const funded = await initEscrow(p, usdcMint, customer, assistant.publicKey, fundedListing.listingId, amount);
    await fundEscrow(p, customer, customerUsdc, funded);
    const toCancelListing = await createListing(p, usdcMint, assistant, assistantUsdc, amount);
    const toCancel = await initEscrow(p, usdcMint, customer, assistant.publicKey, toCancelListing.listingId, amount);
    await fundEscrow(p, customer, customerUsdc, toCancel);
    const inProgress = (await openOrder(p, usdcMint, customer, customerUsdc, assistant, assistantUsdc, amount)).order;
    const delivered = (await openOrder(p, usdcMint, customer, customerUsdc, assistant, assistantUsdc, amount)).order;
    await markDelivered(p, assistant, delivered);

    await whilePaused(p, provider, ['escrow'], async () => {
      await expectError(initEscrow(p, usdcMint, customer, assistant.publicKey, randomBytes(32), amount), 'Paused', PAUSED.escrow);
      await expectError(fundEscrow(p, customer, customerUsdc, initialized), 'Paused', PAUSED.escrow);
      await expectError(acceptEscrow(p, assistant, assistantUsdc, funded, fundedListing), 'Paused', PAUSED.escrow);

      const before = await tokenBalance(provider, customerUsdc);
      await custExit('cancelPreFund', initialized);
      await custExit('cancelPreProgress', toCancel);
      expect((await tokenBalance(provider, customerUsdc)) - before).to.equal(amount.toNumber());
      expect(await accountExists(provider, initialized.escrow)).to.equal(false);

      await markDelivered(p, assistant, inProgress);
      await disputeEscrow(p, customer, inProgress);

      const asstBefore = await tokenBalance(provider, assistantUsdc);
      await escrowCall('acceptDelivery', customer, { customer: customer.publicKey, escrow: delivered.escrow, vaultUsdc: delivered.vault, assistantUsdc });
      await escrowCall('closeSettled', stranger, {
        cranker: stranger.publicKey,
        escrow: delivered.escrow,
        customer: customer.publicKey,
        vaultUsdc: delivered.vault,
        recipientUsdc: assistantUsdc,
      });
      expect((await tokenBalance(provider, assistantUsdc)) - asstBefore).to.equal(amount.toNumber());
      expect(await accountExists(provider, delivered.escrow)).to.equal(false);
    });

    // Unpaused again: the refused accept now succeeds.
    await acceptEscrow(p, assistant, assistantUsdc, funded, fundedListing);
    expect((await p.escrow.account.escrow.fetch(funded.escrow)).state.inProgress).to.not.equal(undefined);
  });

  it('marketplace paused: create and accept refused; cancel goes through', async () => {
    const listing = await createListing(p, usdcMint, assistant, assistantUsdc, amount);
    const o = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, amount);
    await fundEscrow(p, customer, customerUsdc, o);
    const other = await createListing(p, usdcMint, assistant, assistantUsdc, amount);

    await whilePaused(p, provider, ['marketplace'], async () => {
      await expectError(createListing(p, usdcMint, assistant, assistantUsdc, amount), 'Paused', PAUSED.marketplace);
      // The escrow program is not paused; the marketplace refuses the accept CPI itself.
      await expectError(acceptEscrowIx(p, assistant, assistantUsdc, o, listing).rpc(), 'Paused', PAUSED.marketplace);
      const before = await tokenBalance(provider, assistantUsdc);
      await p.marketplace.methods
        .cancelListing()
        .accountsPartial({ lister: assistant.publicKey, listing: other.listing, feeVaultUsdc: other.feeVault, listerUsdc: assistantUsdc })
        .signers([assistant])
        .rpc();
      expect(await accountExists(provider, other.listing)).to.equal(false);
      expect(await tokenBalance(provider, assistantUsdc)).to.be.greaterThan(before);
      // The customer can still leave the order the listing was meant to fill.
      await custExit('cancelPreProgress', o);
    });
  });

  it('collateral paused: deposit refused; withdraw goes through', async () => {
    await p.collateral.methods
      .initCollateral()
      .accountsPartial({
        assistant: assistant.publicKey,
        config: pda.config(p.collateral.programId),
        collateral: collateralPda(),
        usdcMint,
        vaultUsdc: collateralVault(),
      })
      .signers([assistant])
      .rpc();
    await deposit(20_000_000);
    await whilePaused(p, provider, ['collateral'], async () => {
      await expectError(deposit(1_000_000), 'Paused', PAUSED.collateral);
      await withdraw(2_000_000);
    });
    expect(await tokenBalance(provider, collateralVault())).to.equal(18_000_000);
  });

  it('dispute paused: open_case refused; under a full pause an open case still takes evidence, is ruled, unlocks collateral', async () => {
    const order = async () => {
      const o = (await openOrder(p, usdcMint, customer, customerUsdc, assistant, assistantUsdc, amount)).order;
      await markDelivered(p, assistant, o);
      await disputeEscrow(p, customer, o);
      return o;
    };
    const blocked = await order();
    const open = await order();
    await openCase(open);
    const caseKey = pda.case(open.escrow, p.dispute.programId);
    const lock = pda.lock(collateralPda(), caseKey, p.collateral.programId);
    expect(await accountExists(provider, lock)).to.equal(true);

    await whilePaused(p, provider, ['dispute'], async () => {
      await expectError(openCase(blocked), 'Paused', PAUSED.dispute);
    });

    await whilePaused(p, provider, PAUSABLE_PROGRAMS, async () => {
      for (const party of [customer, assistant]) {
        await p.dispute.methods
          .submitEvidence([...randomBytes(32)])
          .accountsPartial({ submitter: party.publicKey, case: caseKey })
          .signers([party])
          .rpc();
      }
      // Collateral withdraw down to the lock still works while everything is paused.
      const locked = ((await p.collateral.account.collateral.fetch(collateralPda())).lockedAmount as BN).toNumber();
      const balance = await tokenBalance(provider, collateralVault());
      await withdraw(balance - locked);

      const before = await tokenBalance(provider, customerUsdc);
      await p.dispute.methods
        .rule(true)
        .accountsPartial({
          mediator: mediator.publicKey,
          config: pda.config(p.dispute.programId),
          case: caseKey,
          opener: customer.publicKey,
          escrow: open.escrow,
          escrowVaultUsdc: open.vault,
          winnerUsdc: customerUsdc,
          bondVaultUsdc: getAssociatedTokenAddressSync(usdcMint, caseKey, true),
          resolver: pda.resolver(p.dispute.programId),
          assistantCollateral: collateralPda(),
          collateralLock: lock,
          escrowProgram: p.escrow.programId,
          collateralProgram: p.collateral.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([mediator])
        .rpc();
      expect((await tokenBalance(provider, customerUsdc)) - before).to.equal(amount.toNumber() + MIN_BOND);
      expect(await accountExists(provider, lock)).to.equal(false);
      await withdraw(locked);
    });
    expect(await tokenBalance(provider, collateralVault())).to.equal(0);
  });
});
