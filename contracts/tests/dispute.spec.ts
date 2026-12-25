// CONTRACT-004 dispute program tests: mediator-resolved cases linked to escrow.
//
// Timeout paths (close_expired_case, escrow expire_dispute) run under bankrun
// in escrow-time.spec.ts.

import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccount,
  getAssociatedTokenAddressSync,
  mintTo,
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
  setMediator,
  fundUsdc,
  tokenBalance,
  accountExists,
  openOrder,
  markDelivered,
  disputeEscrow,
  expectError,
  workspacePrograms,
  mediator,
  MIN_BOND,
} from './helpers';

describe('dispute', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const p: Programs = workspacePrograms();

  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const bonded = Keypair.generate(); // an assistant with a collateral account
  const bonded2 = Keypair.generate(); // a second one, for concurrent locks
  const stranger = Keypair.generate();
  let usdcMint: PublicKey;
  let customerUsdc: PublicKey;
  let assistantUsdc: PublicKey;
  let bondedUsdc: PublicKey;
  let bonded2Usdc: PublicKey;
  let strangerUsdc: PublicKey;

  const configKey = () => pda.config(p.dispute.programId);
  const resolver = () => pda.resolver(p.dispute.programId);

  before(async () => {
    usdcMint = await setupProtocol(provider);
    for (const kp of [customer, assistant, bonded, bonded2, stranger]) await airdrop(provider, kp.publicKey, 5);
    customerUsdc = await fundUsdc(provider, usdcMint, customer.publicKey, 1_000_000_000);
    assistantUsdc = await fundUsdc(provider, usdcMint, assistant.publicKey, 100_000_000);
    bondedUsdc = await fundUsdc(provider, usdcMint, bonded.publicKey, 100_000_000);
    strangerUsdc = await fundUsdc(provider, usdcMint, stranger.publicKey, 100_000_000);
    bonded2Usdc = await fundUsdc(provider, usdcMint, bonded2.publicKey, 100_000_000);

    // `bonded` and `bonded2` post collateral so open_case must lock it.
    await postCollateral(bonded, bondedUsdc, 20_000_000);
    await postCollateral(bonded2, bonded2Usdc, 30_000_000);
  });

  async function postCollateral(asst: Keypair, asstUsdc: PublicKey, amount: number): Promise<void> {
    const collateral = pda.collateral(asst.publicKey, p.collateral.programId);
    const vault = getAssociatedTokenAddressSync(usdcMint, collateral, true);
    await p.collateral.methods
      .initCollateral()
      .accountsPartial({
        assistant: asst.publicKey,
        config: pda.config(p.collateral.programId),
        collateral,
        usdcMint,
        vaultUsdc: vault,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([asst])
      .rpc();
    await p.collateral.methods
      .deposit(new BN(amount))
      .accountsPartial({ assistant: asst.publicKey, collateral, assistantUsdc: asstUsdc, vaultUsdc: vault, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([asst])
      .rpc();
  }

  function usdcOf(asst: Keypair): PublicKey {
    if (asst === bonded) return bondedUsdc;
    if (asst === bonded2) return bonded2Usdc;
    return assistantUsdc;
  }

  interface Case {
    order: OrderRef;
    asst: Keypair;
    caseKey: PublicKey;
    bondVault: PublicKey;
    collateral: PublicKey;
    lock: PublicKey;
  }

  async function disputedOrder(asst: Keypair = assistant, amount = 20_000_000): Promise<OrderRef> {
    const { order } = await openOrder(p, usdcMint, customer, customerUsdc, asst, usdcOf(asst), new BN(amount));
    await markDelivered(p, asst, order);
    await disputeEscrow(p, customer, order);
    return order;
  }

  function caseRefs(order: OrderRef, asst: Keypair): Case {
    const caseKey = pda.case(order.escrow, p.dispute.programId);
    const collateral = pda.collateral(asst.publicKey, p.collateral.programId);
    return {
      order,
      asst,
      caseKey,
      bondVault: getAssociatedTokenAddressSync(usdcMint, caseKey, true),
      collateral,
      lock: pda.lock(collateral, caseKey, p.collateral.programId),
    };
  }

  function openCaseIx(opener: Keypair, openerUsdc: PublicKey, c: Case, bond = MIN_BOND, mint = usdcMint) {
    return p.dispute.methods
      .openCase(new BN(bond))
      .accountsPartial({
        opener: opener.publicKey,
        config: configKey(),
        escrow: c.order.escrow,
        case: c.caseKey,
        usdcMint: mint,
        openerUsdc,
        bondVaultUsdc: getAssociatedTokenAddressSync(mint, c.caseKey, true),
        resolver: resolver(),
        assistantCollateral: c.collateral,
        collateralVault: getAssociatedTokenAddressSync(mint, c.collateral, true),
        collateralLock: c.lock,
        collateralProgram: p.collateral.programId,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([opener])
      .rpc();
  }

  function evidence(submitter: Keypair, c: Case, hash: Buffer = randomBytes(32)) {
    return p.dispute.methods
      .submitEvidence([...hash])
      .accountsPartial({ submitter: submitter.publicKey, case: c.caseKey })
      .signers([submitter])
      .rpc();
  }

  function ruleIx(signer: Keypair, c: Case, opener: PublicKey, refund: boolean, winnerUsdc: PublicKey, withCollateral = false) {
    return p.dispute.methods
      .rule(refund)
      .accountsPartial({
        mediator: signer.publicKey,
        config: configKey(),
        case: c.caseKey,
        opener,
        escrow: c.order.escrow,
        escrowVaultUsdc: c.order.vault,
        winnerUsdc,
        bondVaultUsdc: c.bondVault,
        resolver: resolver(),
        assistantCollateral: withCollateral ? c.collateral : null,
        collateralLock: withCollateral ? c.lock : null,
        escrowProgram: p.escrow.programId,
        collateralProgram: p.collateral.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([signer])
      .rpc();
  }

  describe('config', () => {
    it('only the admin can set the mediator', async () => {
      await expectError(
        p.dispute.methods
          .setMediator(stranger.publicKey)
          .accountsPartial({ admin: stranger.publicKey, config: configKey() })
          .signers([stranger])
          .rpc(),
        'Unauthorized',
        6002,
      );
    });

    it('rejects the default pubkey as mediator', async () => {
      await expectError(setMediator(p, provider, PublicKey.default), 'InvalidKey', 6010);
    });

    it('initialize_config cannot be called again', async () => {
      await expectError(
        p.dispute.methods
          .initializeConfig(stranger.publicKey, stranger.publicKey)
          .accountsPartial({
            authority: stranger.publicKey,
            config: configKey(),
            usdcMint,
            program: p.dispute.programId,
            programData: pda.programData(p.dispute.programId),
            systemProgram: SystemProgram.programId,
          })
          .signers([stranger])
          .rpc(),
        'already in use',
      );
    });
  });

  describe('open_case', () => {
    it('requires the escrow to be Disputed', async () => {
      const { order } = await openOrder(p, usdcMint, customer, customerUsdc, assistant, assistantUsdc, new BN(5_000_000));
      await expectError(openCaseIx(customer, customerUsdc, caseRefs(order, assistant)), 'EscrowNotDisputed', 6004);
    });

    it('a stranger cannot open (squat) the case PDA of someone else’s escrow', async () => {
      const order = await disputedOrder();
      await expectError(openCaseIx(stranger, strangerUsdc, caseRefs(order, assistant)), 'Unauthorized', 6002);
    });

    it('rejects a bond below the minimum', async () => {
      const order = await disputedOrder();
      await expectError(openCaseIx(customer, customerUsdc, caseRefs(order, assistant), MIN_BOND - 1), 'BondTooLow', 6001);
    });

    it('rejects a bond in a mint other than the configured USDC mint', async () => {
      const order = await disputedOrder();
      const fakeMint = await createMint(provider.connection, customer, customer.publicKey, null, 6);
      const fakeUsdc = await createAssociatedTokenAccount(provider.connection, customer, fakeMint, customer.publicKey);
      await mintTo(provider.connection, customer, fakeMint, fakeUsdc, customer, 100_000_000n);
      await expectError(openCaseIx(customer, fakeUsdc, caseRefs(order, assistant), MIN_BOND, fakeMint), 'WrongMint', 6009);
    });

    // Refusing the case meant that no ruling was possible at all, and a dispute without a ruling
    // refunds the customer: a mediator who shopped on the platform won every dispute.
    it('a mediator who is a party cannot block the case; a replacement mediator can rule against them', async () => {
      const amount = 20_000_000;
      const order = await disputedOrder(assistant, amount);
      const c = caseRefs(order, assistant);
      const replacement = Keypair.generate();
      await airdrop(provider, replacement.publicKey);
      await setMediator(p, provider, customer.publicKey);
      try {
        await openCaseIx(assistant, assistantUsdc, c);
        await evidence(customer, c);
        await evidence(assistant, c);
        await expectError(ruleIx(customer, c, assistant.publicKey, true, customerUsdc), 'MediatorIsParty', 6005);

        await setMediator(p, provider, replacement.publicKey);
        const before = await tokenBalance(provider, assistantUsdc);
        await ruleIx(replacement, c, assistant.publicKey, false, assistantUsdc);
        expect((await tokenBalance(provider, assistantUsdc)) - before).to.equal(amount + MIN_BOND);
      } finally {
        await setMediator(p, provider, mediator.publicKey);
      }
    });

    it('only one case per escrow', async () => {
      const order = await disputedOrder();
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);
      await expectError(openCaseIx(assistant, assistantUsdc, c), 'already in use');
    });
  });

  describe('evidence and ruling', () => {
    it('evidence: only parties, non-zero hash', async () => {
      const order = await disputedOrder();
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);
      await expectError(evidence(stranger, c), 'Unauthorized', 6002);
      await expectError(evidence(customer, c, Buffer.alloc(32)), 'EmptyEvidence', 6011);
      await evidence(customer, c);
      const cs = await p.dispute.account.case.fetch(c.caseKey);
      expect(Buffer.from(cs.customerEvidence as number[]).equals(Buffer.alloc(32))).to.equal(false);
    });

    it('a party cannot rule; the mediator cannot rule before the evidence deadline unless both submitted', async () => {
      const order = await disputedOrder();
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);

      await expectError(ruleIx(customer, c, customer.publicKey, true, customerUsdc), 'Unauthorized', 6002);
      await expectError(ruleIx(mediator, c, customer.publicKey, true, customerUsdc), 'EvidenceWindowOpen', 6006);
      await evidence(customer, c);
      await expectError(ruleIx(mediator, c, customer.publicKey, true, customerUsdc), 'EvidenceWindowOpen', 6006);
    });

    it('a mediator later set to a party cannot rule on the case', async () => {
      const order = await disputedOrder();
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);
      await evidence(customer, c);
      await evidence(assistant, c);
      await setMediator(p, provider, assistant.publicKey);
      try {
        await expectError(ruleIx(assistant, c, customer.publicKey, false, assistantUsdc), 'MediatorIsParty', 6005);
      } finally {
        await setMediator(p, provider, mediator.publicKey);
      }
    });

    it('the payout destination must belong to the ruling winner', async () => {
      const order = await disputedOrder();
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);
      await evidence(customer, c);
      await evidence(assistant, c);
      await expectError(ruleIx(mediator, c, customer.publicKey, true, strangerUsdc), 'Unauthorized', 6002);
    });

    it('customer opens and wins: escrow refunded + bond back, case and bond vault closed', async () => {
      const amount = 20_000_000;
      const order = await disputedOrder(assistant, amount);
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);
      await evidence(customer, c);
      await evidence(assistant, c);

      const before = await tokenBalance(provider, customerUsdc);
      await ruleIx(mediator, c, customer.publicKey, true, customerUsdc);
      expect((await tokenBalance(provider, customerUsdc)) - before).to.equal(amount + MIN_BOND);

      const esc = await p.escrow.account.escrow.fetch(order.escrow);
      expect(esc.state.refunded).to.not.equal(undefined);
      expect(await accountExists(provider, c.caseKey)).to.equal(false);
      expect(await accountExists(provider, c.bondVault)).to.equal(false);

      // Escrow rent reclaim after the ruling.
      await p.escrow.methods
        .closeSettled()
        .accountsPartial({
          cranker: stranger.publicKey,
          escrow: order.escrow,
          customer: customer.publicKey,
          vaultUsdc: order.vault,
          recipientUsdc: customerUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([stranger])
        .rpc();
      expect(await accountExists(provider, order.escrow)).to.equal(false);
    });

    it('customer opens and loses: escrow released and the bond goes to the assistant', async () => {
      const amount = 20_000_000;
      const order = await disputedOrder(assistant, amount);
      const c = caseRefs(order, assistant);
      await openCaseIx(customer, customerUsdc, c);
      await evidence(customer, c);
      await evidence(assistant, c);

      const before = await tokenBalance(provider, assistantUsdc);
      await ruleIx(mediator, c, customer.publicKey, false, assistantUsdc);
      expect((await tokenBalance(provider, assistantUsdc)) - before).to.equal(amount + MIN_BOND);
      const esc = await p.escrow.account.escrow.fetch(order.escrow);
      expect(esc.state.completed).to.not.equal(undefined);
    });

    it('assistant with collateral opens: collateral locked (withdraw refused) until the ruling releases it', async () => {
      const amount = 20_000_000;
      const order = await disputedOrder(bonded, amount);
      const c = caseRefs(order, bonded);
      const collateralVault = getAssociatedTokenAddressSync(usdcMint, c.collateral, true);
      const withdraw = () =>
        p.collateral.methods
          .withdraw(new BN(1_000_000))
          .accountsPartial({
            assistant: bonded.publicKey,
            collateral: c.collateral,
            vaultUsdc: collateralVault,
            assistantUsdc: bondedUsdc,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .signers([bonded])
          .rpc();

      await openCaseIx(bonded, bondedUsdc, c);
      let col = await p.collateral.account.collateral.fetch(c.collateral);
      expect(col.lockCount).to.equal(1);
      expect((col.lockedAmount as BN).toNumber()).to.equal(amount);
      await expectError(withdraw(), 'Locked', 6006);

      await evidence(customer, c);
      await evidence(bonded, c);

      // Collateral accounts are required to settle a case that locked them.
      await expectError(ruleIx(mediator, c, bonded.publicKey, false, bondedUsdc, false), 'CollateralAccountsMissing', 6012);

      const before = await tokenBalance(provider, bondedUsdc);
      await ruleIx(mediator, c, bonded.publicKey, false, bondedUsdc, true);
      expect((await tokenBalance(provider, bondedUsdc)) - before).to.equal(amount + MIN_BOND);

      col = await p.collateral.account.collateral.fetch(c.collateral);
      expect(col.lockCount).to.equal(0);
      expect(await accountExists(provider, c.lock)).to.equal(false);
      await withdraw();
    });
  });

  describe('collateral locks by amount (SEC-F-004)', () => {
    const collateral = () => pda.collateral(bonded2.publicKey, p.collateral.programId);
    const vault = () => getAssociatedTokenAddressSync(usdcMint, collateral(), true);
    const withdraw = (amount: number) =>
      p.collateral.methods
        .withdraw(new BN(amount))
        .accountsPartial({
          assistant: bonded2.publicKey,
          collateral: collateral(),
          vaultUsdc: vault(),
          assistantUsdc: bonded2Usdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([bonded2])
        .rpc();
    const state = async () => {
      const col = await p.collateral.account.collateral.fetch(collateral());
      return { lockCount: col.lockCount as number, locked: (col.lockedAmount as BN).toNumber(), balance: await tokenBalance(provider, vault()) };
    };

    async function openBonded2(amount: number): Promise<Case> {
      const order = await disputedOrder(bonded2, amount);
      const c = caseRefs(order, bonded2);
      await openCaseIx(customer, customerUsdc, c);
      await evidence(customer, c);
      await evidence(bonded2, c);
      return c;
    }

    it('concurrent locks: withdraw down to the locked sum, locks capped at the balance, unlock subtracts', async () => {
      expect(await state()).to.deep.equal({ lockCount: 0, locked: 0, balance: 30_000_000 });

      const a = await openBonded2(10_000_000);
      const b = await openBonded2(15_000_000);
      expect(await state()).to.deep.equal({ lockCount: 2, locked: 25_000_000, balance: 30_000_000 });
      const lockB = await p.collateral.account.collateralLock.fetch(b.lock);
      expect((lockB.amount as BN).toNumber()).to.equal(15_000_000);

      // 30 - 6 = 24 < 25 locked: refused. 30 - 5 = 25: allowed.
      await expectError(withdraw(6_000_000), 'Locked', 6006);
      await withdraw(5_000_000);
      expect(await state()).to.deep.equal({ lockCount: 2, locked: 25_000_000, balance: 25_000_000 });

      // A 40 USDC order locks at most the 25 USDC balance.
      const big = await openBonded2(40_000_000);
      const lockBig = await p.collateral.account.collateralLock.fetch(big.lock);
      expect((lockBig.amount as BN).toNumber()).to.equal(25_000_000);
      expect(await state()).to.deep.equal({ lockCount: 3, locked: 50_000_000, balance: 25_000_000 });
      await expectError(withdraw(1), 'Locked', 6006);

      // Unlocks subtract the recorded amounts; withdrawal reopens as they settle.
      await ruleIx(mediator, a, customer.publicKey, true, customerUsdc, true);
      expect(await state()).to.deep.equal({ lockCount: 2, locked: 40_000_000, balance: 25_000_000 });
      await ruleIx(mediator, big, customer.publicKey, false, bonded2Usdc, true);
      expect(await state()).to.deep.equal({ lockCount: 1, locked: 15_000_000, balance: 25_000_000 });
      await expectError(withdraw(10_000_001), 'Locked', 6006);
      await withdraw(10_000_000);
      await ruleIx(mediator, b, customer.publicKey, true, customerUsdc, true);
      expect(await state()).to.deep.equal({ lockCount: 0, locked: 0, balance: 15_000_000 });
      await withdraw(15_000_000);
      await expectError(withdraw(1), 'InsufficientBalance', 6003);
    });
  });
});
