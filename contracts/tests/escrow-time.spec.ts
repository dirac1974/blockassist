// CONTRACT-002 / CONTRACT-004 time-gated paths (bankrun).
//
// finalize_optimistic, reclaim_expired, expire_dispute and the timer-race
// rejections only differ once a real window has elapsed. A live validator
// cannot fast-forward wall-clock time, so these run under solana-bankrun,
// which lets us warp the Clock sysvar.
//
// Programs load non-upgradeable under bankrun, so initialize_config (upgrade
// authority only) cannot run; the config PDAs are written directly instead.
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
  markDelivered,
  disputeEscrow,
  expectError,
  CHALLENGE_WINDOW_SECS,
  WORK_TIMEOUT_SECS,
  DISPUTE_RESPONSE_WINDOW_SECS,
  EVIDENCE_WINDOW_SECS,
  MIN_BOND,
} from './helpers';

/* eslint-disable @typescript-eslint/no-var-requires */
const escrowIdl = require('../target/idl/escrow.json');
const marketplaceIdl = require('../target/idl/marketplace.json');
const disputeIdl = require('../target/idl/dispute.json');
const collateralIdl = require('../target/idl/collateral.json');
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
    };
    banks = context.banksClient;

    const payer = context.payer;
    usdcMint = await createMint(banks, payer, payer.publicKey, null, 6);
    customerUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, customer.publicKey);
    assistantUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, assistant.publicKey);
    attackerUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, attacker.publicKey);
    await mintTo(banks, payer, usdcMint, customerUsdc, payer, 1_000_000_000);
    await mintTo(banks, payer, usdcMint, assistantUsdc, payer, 10_000_000);

    const admin = payer.publicKey;
    const set = (programId: PublicKey, name: string, fields: Buffer[]) =>
      context.setAccount(pda.config(programId), configAccount(name, [...fields, configBump(programId)], programId));
    set(p.escrow.programId, 'EscrowConfig', [usdcMint.toBuffer()]);
    set(p.marketplace.programId, 'MarketplaceConfig', [admin.toBuffer(), usdcMint.toBuffer(), admin.toBuffer()]);
    set(p.collateral.programId, 'CollateralConfig', [usdcMint.toBuffer()]);
    set(p.dispute.programId, 'DisputeConfig', [admin.toBuffer(), mediator.publicKey.toBuffer(), usdcMint.toBuffer()]);
  });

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

    async function openCase(o: OrderRef) {
      const c = caseRefs(o);
      await p.dispute.methods
        .openCase(new BN(MIN_BOND))
        .accountsPartial({
          opener: customer.publicKey,
          config: pda.config(p.dispute.programId),
          escrow: o.escrow,
          case: c.caseKey,
          usdcMint,
          openerUsdc: customerUsdc,
          bondVaultUsdc: c.bondVault,
          resolver: pda.resolver(p.dispute.programId),
          assistantCollateral: c.collateral,
          collateralLock: c.lock,
          collateralProgram: p.collateral.programId,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .signers([customer])
        .rpc();
      return c;
    }

    function rule(o: OrderRef, c: ReturnType<typeof caseRefs>, refund: boolean, winnerUsdc: PublicKey) {
      return p.dispute.methods
        .rule(refund)
        .accountsPartial({
          mediator: mediator.publicKey,
          config: pda.config(p.dispute.programId),
          case: c.caseKey,
          opener: customer.publicKey,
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
