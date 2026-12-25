// CONTRACT-002 / CONTRACT-004 time-gated paths (bankrun).
//
// finalize_optimistic, reclaim_expired, expire_dispute and the timer-race
// rejections only differ once a real window has elapsed. A live validator
// cannot fast-forward wall-clock time, so these run under solana-bankrun,
// which lets us warp the Clock sysvar.
//
// Programs load non-upgradeable under bankrun, so initialize_config (upgrade
// authority only) cannot run; the config PDAs are written directly instead.
// Writing them with paused = true is how the last test checks that every
// time-gated exit still works while all four programs are paused.
//
// Requires `anchor build` to have produced target/idl/*.json first.

import { Program, BN } from '@coral-xyz/anchor';
import { startAnchor, Clock, ProgramTestContext } from 'solana-bankrun';
import { BankrunProvider } from 'anchor-bankrun';
import {
  createMint,
  createAssociatedTokenAccount,
  mintTo,
  getAccount as getTokenAccount,
} from 'spl-token-bankrun';
import { PublicKey, Keypair, SystemProgram } from '@solana/web3.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import {
  Programs,
  OrderRef,
  pda,
  configAccount,
  configBump,
  openOrder,
  createListing,
  markDelivered,
  disputeEscrow,
  expectError,
  CHALLENGE_WINDOW_SECS,
  WORK_TIMEOUT_SECS,
  DISPUTE_RESPONSE_WINDOW_SECS,
  EVIDENCE_WINDOW_SECS,
  MIN_BOND,
  LISTING_FEE,
} from './helpers';

/* eslint-disable @typescript-eslint/no-var-requires */
const escrowIdl = require('../target/idl/escrow.json');
const marketplaceIdl = require('../target/idl/marketplace.json');
const disputeIdl = require('../target/idl/dispute.json');
const collateralIdl = require('../target/idl/collateral.json');
const ridesIdl = require('../target/idl/rides.json');
const juryIdl = require('../target/idl/jury.json');
/* eslint-enable @typescript-eslint/no-var-requires */

describe('escrow (time-gated, bankrun)', () => {
  let context: ProgramTestContext;
  let provider: BankrunProvider;
  let p: Programs;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let banks: any; // BanksClient

  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const attacker = Keypair.generate();
  const mediator = Keypair.generate();
  let usdcMint: PublicKey;
  let customerUsdc: PublicKey;
  let assistantUsdc: PublicKey;
  let attackerUsdc: PublicKey;

  before(async () => {
    context = await startAnchor(
      '',
      [],
      [customer, assistant, attacker, mediator].map((kp) => seedAccount(kp.publicKey)),
    );
    provider = new BankrunProvider(context);
    p = {
      escrow: new Program(escrowIdl, provider),
      marketplace: new Program(marketplaceIdl, provider),
      dispute: new Program(disputeIdl, provider),
      collateral: new Program(collateralIdl, provider),
      rides: new Program(ridesIdl, provider),
      jury: new Program(juryIdl, provider),
    };
    banks = context.banksClient;

    const payer = context.payer;
    usdcMint = await createMint(banks, payer, payer.publicKey, null, 6);
    customerUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, customer.publicKey);
    assistantUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, assistant.publicKey);
    attackerUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, attacker.publicKey);
    await mintTo(banks, payer, usdcMint, customerUsdc, payer, 1_000_000_000);
    await mintTo(banks, payer, usdcMint, assistantUsdc, payer, 10_000_000);

    treasuryUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, payer.publicKey);
    writeConfigs(false);
  });

  let treasuryUsdc: PublicKey;

  // Config layouts: admin, pending_admin, [mediator,] usdc_mint, [fee_treasury,] paused, bump.
  function writeConfigs(paused: boolean): void {
    const admin = context.payer.publicKey.toBuffer();
    const none = PublicKey.default.toBuffer();
    const flag = Buffer.from([paused ? 1 : 0]);
    const set = (programId: PublicKey, name: string, fields: Buffer[]) =>
      context.setAccount(pda.config(programId), configAccount(name, [...fields, flag, configBump(programId)], programId));
    set(p.escrow.programId, 'EscrowConfig', [admin, none, usdcMint.toBuffer()]);
    set(p.marketplace.programId, 'MarketplaceConfig', [admin, none, usdcMint.toBuffer(), admin]);
    set(p.collateral.programId, 'CollateralConfig', [admin, none, usdcMint.toBuffer()]);
    set(p.dispute.programId, 'DisputeConfig', [admin, none, mediator.publicKey.toBuffer(), usdcMint.toBuffer()]);
  }

  async function warpBySeconds(secs: number): Promise<void> {
    const clock = await banks.getClock();
    context.setClock(
      new Clock(
        clock.slot,
        clock.epochStartTimestamp,
        clock.epoch,
        clock.leaderScheduleEpoch,
        clock.unixTimestamp + BigInt(secs),
      ),
    );
  }

  const balance = async (account: PublicKey): Promise<number> => Number((await getTokenAccount(banks, account)).amount);
  const exists = async (account: PublicKey): Promise<boolean> => (await banks.getAccount(account)) !== null;
  const order = async (amount: number): Promise<OrderRef> =>
    (await openOrder(p, usdcMint, customer, customerUsdc, assistant, assistantUsdc, new BN(amount))).order;

  function finalize(cranker: Keypair, o: OrderRef, destination: PublicKey) {
    return p.escrow.methods
      .finalizeOptimistic()
      .accountsPartial({ cranker: cranker.publicKey, escrow: o.escrow, vaultUsdc: o.vault, assistantUsdc: destination, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([cranker])
      .rpc();
  }

  it('finalize_optimistic after the challenge window; a mis-owned destination is still rejected (C-1, ConstraintTokenOwner)', async () => {
    const o = await order(2_000_000);
    await markDelivered(p, assistant, o);
    await warpBySeconds(CHALLENGE_WINDOW_SECS + 60);

    // Past the window, so only the destination check can stop the attacker.
    await expectError(finalize(attacker, o, attackerUsdc), 'ConstraintTokenOwner', 2015);

    const before = await balance(assistantUsdc);
    await finalize(customer, o, assistantUsdc);
    expect((await balance(assistantUsdc)) - before).to.equal(2_000_000);
    const esc = await p.escrow.account.escrow.fetch(o.escrow);
    expect(esc.state.completed).to.not.equal(undefined);
  });

  it('dispute_delivery after the challenge window is rejected for below-threshold orders', async () => {
    const o = await order(2_000_000);
    await markDelivered(p, assistant, o);
    await warpBySeconds(CHALLENGE_WINDOW_SECS + 60);
    await expectError(disputeEscrow(p, customer, o), 'WindowElapsed', 6008);
  });

  it('after the work timeout: mark_delivered and InProgress disputes are rejected, reclaim_expired refunds', async () => {
    const o = await order(3_000_000);
    await warpBySeconds(WORK_TIMEOUT_SECS + 60);

    await expectError(markDelivered(p, assistant, o), 'WindowElapsed', 6008);
    await expectError(disputeEscrow(p, assistant, o), 'WindowElapsed', 6008);

    const before = await balance(customerUsdc);
    await p.escrow.methods
      .reclaimExpired()
      .accountsPartial({ customer: customer.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([customer])
      .rpc();
    expect((await balance(customerUsdc)) - before).to.equal(3_000_000);
    const esc = await p.escrow.account.escrow.fetch(o.escrow);
    expect(esc.state.refunded).to.not.equal(undefined);
  });

  describe('dispute timeouts', () => {
    function caseRefs(o: OrderRef) {
      const caseKey = pda.case(o.escrow, p.dispute.programId);
      const collateral = pda.collateral(assistant.publicKey, p.collateral.programId);
      return {
        caseKey,
        bondVault: getAssociatedTokenAddressSync(usdcMint, caseKey, true),
        collateral,
        lock: pda.lock(collateral, caseKey, p.collateral.programId),
      };
    }

    async function openCase(o: OrderRef, opener: Keypair = customer, openerUsdc: PublicKey = customerUsdc) {
      const c = caseRefs(o);
      await p.dispute.methods
        .openCase(new BN(MIN_BOND))
        .accountsPartial({
          opener: opener.publicKey,
          config: pda.config(p.dispute.programId),
          escrow: o.escrow,
          case: c.caseKey,
          usdcMint,
          openerUsdc,
          bondVaultUsdc: c.bondVault,
          resolver: pda.resolver(p.dispute.programId),
          assistantCollateral: c.collateral,
          collateralVault: getAssociatedTokenAddressSync(usdcMint, c.collateral, true),
          collateralLock: c.lock,
          collateralProgram: p.collateral.programId,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .signers([opener])
        .rpc();
      return c;
    }

    function rule(
      o: OrderRef,
      c: ReturnType<typeof caseRefs>,
      refund: boolean,
      winnerUsdc: PublicKey,
      opener: PublicKey = customer.publicKey,
    ) {
      return p.dispute.methods
        .rule(refund)
        .accountsPartial({
          mediator: mediator.publicKey,
          config: pda.config(p.dispute.programId),
          case: c.caseKey,
          opener,
          escrow: o.escrow,
          escrowVaultUsdc: o.vault,
          winnerUsdc,
          bondVaultUsdc: c.bondVault,
          resolver: pda.resolver(p.dispute.programId),
          assistantCollateral: null,
          collateralLock: null,
          escrowProgram: p.escrow.programId,
          collateralProgram: p.collateral.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([mediator])
        .rpc();
    }

    it('after the evidence deadline the mediator may rule with one-sided evidence', async () => {
      const o = await order(5_000_000);
      await markDelivered(p, assistant, o);
      await disputeEscrow(p, customer, o);
      const c = await openCase(o);
      await p.dispute.methods
        .submitEvidence([...randomBytes(32)])
        .accountsPartial({ submitter: customer.publicKey, case: c.caseKey })
        .signers([customer])
        .rpc();
      await warpBySeconds(EVIDENCE_WINDOW_SECS + 60);

      const before = await balance(customerUsdc);
      await rule(o, c, true, customerUsdc);
      expect((await balance(customerUsdc)) - before).to.equal(5_000_000 + MIN_BOND);
      expect(await exists(c.caseKey)).to.equal(false);
    });

    // The evidence deadline used to be capped at the ruling deadline. A case opened in the last 48
    // hours could then never be ruled while one side stayed silent, and the customer was refunded.
    describe('cases opened late', () => {
      const LAST_OPENING_SECS = DISPUTE_RESPONSE_WINDOW_SECS - 48 * 60 * 60;

      it('a case opened at the last possible moment can still be ruled when the customer stays silent', async () => {
        const amount = 6_000_000;
        const o = await order(amount);
        await disputeEscrow(p, customer, o);
        await warpBySeconds(LAST_OPENING_SECS - 60);
        const c = await openCase(o, assistant, assistantUsdc);
        await p.dispute.methods
          .submitEvidence([...randomBytes(32)])
          .accountsPartial({ submitter: assistant.publicKey, case: c.caseKey })
          .signers([assistant])
          .rpc();
        await expectError(rule(o, c, false, assistantUsdc, assistant.publicKey), 'EvidenceWindowOpen', 6006);

        // Both sides had a day for evidence; the mediator has the day that is left.
        await warpBySeconds(24 * 60 * 60 + 60);
        const before = await balance(assistantUsdc);
        await rule(o, c, false, assistantUsdc, assistant.publicKey);
        expect((await balance(assistantUsdc)) - before).to.equal(amount + MIN_BOND);
      });

      it('a case that would leave no time for evidence and a ruling is refused before a bond is taken', async () => {
        const o = await order(6_000_000);
        await disputeEscrow(p, customer, o);
        await warpBySeconds(LAST_OPENING_SECS + 60);
        const before = await balance(assistantUsdc);
        await expectError(openCase(o, assistant, assistantUsdc), 'CaseTooLate', 6015);
        expect(await balance(assistantUsdc)).to.equal(before);
      });
    });

    it('no ruling within the response window: ruling refused, expire_dispute refunds, close_expired_case returns the bond', async () => {
      const amount = 7_000_000;
      const o = await order(amount);
      await markDelivered(p, assistant, o);
      await disputeEscrow(p, customer, o);
      const c = await openCase(o);

      await warpBySeconds(DISPUTE_RESPONSE_WINDOW_SECS + 60);
      await expectError(rule(o, c, false, assistantUsdc), 'RulingWindowElapsed', 6007);

      const before = await balance(customerUsdc);
      await p.escrow.methods
        .expireDispute()
        .accountsPartial({ cranker: attacker.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([attacker])
        .rpc();
      expect((await balance(customerUsdc)) - before).to.equal(amount);
      const esc = await p.escrow.account.escrow.fetch(o.escrow);
      expect(esc.state.refunded).to.not.equal(undefined);

      await p.dispute.methods
        .closeExpiredCase()
        .accountsPartial({
          cranker: attacker.publicKey,
          case: c.caseKey,
          opener: customer.publicKey,
          openerUsdc: customerUsdc,
          bondVaultUsdc: c.bondVault,
          resolver: pda.resolver(p.dispute.programId),
          assistantCollateral: null,
          collateralLock: null,
          collateralProgram: p.collateral.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([attacker])
        .rpc();
      expect((await balance(customerUsdc)) - before).to.equal(amount + MIN_BOND);
      expect(await exists(c.caseKey)).to.equal(false);
      expect(await exists(c.bondVault)).to.equal(false);
    });

    it('every time-gated exit still works while all four programs are paused (SEC-F-001)', async () => {
      // Set up before the pause (entry actions are what pause blocks).
      const reclaim = await order(1_000_000);
      const optimistic = await order(1_500_000);
      await markDelivered(p, assistant, optimistic);
      const disputed = await order(2_500_000);
      await markDelivered(p, assistant, disputed);
      await disputeEscrow(p, customer, disputed);
      const c = await openCase(disputed);
      const listing = await createListing(p, usdcMint, assistant, assistantUsdc, new BN(9_000_000), 60);

      writeConfigs(true);
      try {
        expect((await p.escrow.account.escrowConfig.fetch(pda.config(p.escrow.programId))).paused).to.equal(true);
        // Entry is refused while paused...
        await expectError(order(1_000_000), 'Paused');
        await warpBySeconds(DISPUTE_RESPONSE_WINDOW_SECS + 60);

        // ...but every exit goes through.
        const custBefore = await balance(customerUsdc);
        await p.escrow.methods
          .reclaimExpired()
          .accountsPartial({ customer: customer.publicKey, escrow: reclaim.escrow, vaultUsdc: reclaim.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
          .signers([customer])
          .rpc();
        await p.escrow.methods
          .expireDispute()
          .accountsPartial({ cranker: attacker.publicKey, escrow: disputed.escrow, vaultUsdc: disputed.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
          .signers([attacker])
          .rpc();
        await p.dispute.methods
          .closeExpiredCase()
          .accountsPartial({
            cranker: attacker.publicKey,
            case: c.caseKey,
            opener: customer.publicKey,
            openerUsdc: customerUsdc,
            bondVaultUsdc: c.bondVault,
            resolver: pda.resolver(p.dispute.programId),
            assistantCollateral: null,
            collateralLock: null,
            collateralProgram: p.collateral.programId,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([attacker])
          .rpc();
        expect((await balance(customerUsdc)) - custBefore).to.equal(1_000_000 + 2_500_000 + MIN_BOND);

        const asstBefore = await balance(assistantUsdc);
        await finalize(attacker, optimistic, assistantUsdc);
        expect((await balance(assistantUsdc)) - asstBefore).to.equal(1_500_000);

        const treasuryBefore = await balance(treasuryUsdc);
        await p.marketplace.methods
          .expireListing()
          .accountsPartial({
            cranker: attacker.publicKey,
            config: pda.config(p.marketplace.programId),
            listing: listing.listing,
            lister: assistant.publicKey,
            feeVaultUsdc: listing.feeVault,
            feeTreasuryUsdc: treasuryUsdc,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([attacker])
          .rpc();
        expect((await balance(treasuryUsdc)) - treasuryBefore).to.equal(LISTING_FEE);
        expect(await exists(listing.listing)).to.equal(false);
      } finally {
        writeConfigs(false);
      }
    });

    it('expire_dispute works without any case having been opened', async () => {
      const o = await order(4_000_000);
      await disputeEscrow(p, customer, o);
      await warpBySeconds(DISPUTE_RESPONSE_WINDOW_SECS + 60);
      const before = await balance(customerUsdc);
      await p.escrow.methods
        .expireDispute()
        .accountsPartial({ cranker: attacker.publicKey, escrow: o.escrow, vaultUsdc: o.vault, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([attacker])
        .rpc();
      expect((await balance(customerUsdc)) - before).to.equal(4_000_000);
    });
  });
});

// A pre-seeded, lamport-funded system account for use as a signer under bankrun.
function seedAccount(pubkey: PublicKey) {
  return {
    address: pubkey,
    info: {
      lamports: 5_000_000_000,
      data: Buffer.alloc(0),
      owner: SystemProgram.programId,
      executable: false,
    },
  };
}
