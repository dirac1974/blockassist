// CONTRACT-003 / CONTRACT-004 collateral program tests.
//
// slash is halted: it returns SlashHalted even for the dispute resolver PDA,
// and since SEC-F-008 any other signer fails the resolver seeds check first.
// lock_for_dispute / unlock_for_dispute are only callable by the dispute
// program's resolver PDA; the locked path is exercised end-to-end in
// dispute.spec.ts.

import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccount,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import {
  Programs,
  pda,
  airdrop,
  setupProtocol,
  fundUsdc,
  tokenBalance,
  expectError,
  workspacePrograms,
} from './helpers';

describe('collateral', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const p: Programs = workspacePrograms();

  const assistant = Keypair.generate();
  const stranger = Keypair.generate();
  let usdcMint: PublicKey;
  let assistantUsdc: PublicKey;
  let strangerUsdc: PublicKey;
  let collateralPda: PublicKey;
  let vaultUsdc: PublicKey;

  before(async () => {
    usdcMint = await setupProtocol(provider);
    for (const kp of [assistant, stranger]) await airdrop(provider, kp.publicKey);
    assistantUsdc = await fundUsdc(provider, usdcMint, assistant.publicKey, 50_000_000);
    strangerUsdc = await fundUsdc(provider, usdcMint, stranger.publicKey, 0);
    collateralPda = pda.collateral(assistant.publicKey, p.collateral.programId);
    vaultUsdc = getAssociatedTokenAddressSync(usdcMint, collateralPda, true);
  });

  function withdraw(signer: Keypair, dest: PublicKey, amount: number) {
    return p.collateral.methods
      .withdraw(new BN(amount))
      .accountsPartial({
        assistant: signer.publicKey,
        collateral: collateralPda,
        vaultUsdc,
        assistantUsdc: dest,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([signer])
      .rpc();
  }

  it('rejects init_collateral with a mint other than the configured USDC mint', async () => {
    const fakeMint = await createMint(provider.connection, stranger, stranger.publicKey, null, 6);
    const strangerPda = pda.collateral(stranger.publicKey, p.collateral.programId);
    await expectError(
      p.collateral.methods
        .initCollateral()
        .accountsPartial({
          assistant: stranger.publicKey,
          config: pda.config(p.collateral.programId),
          collateral: strangerPda,
          usdcMint: fakeMint,
          vaultUsdc: getAssociatedTokenAddressSync(fakeMint, strangerPda, true),
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .signers([stranger])
        .rpc(),
      'WrongMint',
      6007,
    );
  });

  it('init (vault pre-created by a third party), deposit, partial withdraw; totals track withdrawals', async () => {
    // init_if_needed: a front-run vault ATA does not block init.
    await createAssociatedTokenAccount(provider.connection, stranger, usdcMint, collateralPda, undefined, undefined, undefined, true);

    await p.collateral.methods
      .initCollateral()
      .accountsPartial({
        assistant: assistant.publicKey,
        config: pda.config(p.collateral.programId),
        collateral: collateralPda,
        usdcMint,
        vaultUsdc,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .signers([assistant])
      .rpc();

    await p.collateral.methods
      .deposit(new BN(20_000_000))
      .accountsPartial({
        assistant: assistant.publicKey,
        collateral: collateralPda,
        assistantUsdc,
        vaultUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([assistant])
      .rpc();
    expect(await tokenBalance(provider, vaultUsdc)).to.equal(20_000_000);

    await withdraw(assistant, assistantUsdc, 5_000_000);
    expect(await tokenBalance(provider, vaultUsdc)).to.equal(15_000_000);

    const c = await p.collateral.account.collateral.fetch(collateralPda);
    expect((c.totalDeposited as BN).toNumber()).to.equal(20_000_000);
    expect((c.totalWithdrawn as BN).toNumber()).to.equal(5_000_000);
    expect(c.lockCount).to.equal(0);
  });

  it('rejects withdraw by a non-owner (seeds derive from the signer: ConstraintSeeds)', async () => {
    await expectError(withdraw(stranger, strangerUsdc, 1_000_000), 'ConstraintSeeds', 2006);
  });

  it('lock_for_dispute rejects any signer other than the dispute resolver PDA', async () => {
    const caseKey = Keypair.generate().publicKey;
    await expectError(
      p.collateral.methods
        .lockForDispute(new BN(1_000_000), caseKey)
        .accountsPartial({
          resolver: stranger.publicKey,
          payer: stranger.publicKey,
          collateral: collateralPda,
          vaultUsdc,
          lock: pda.lock(collateralPda, caseKey, p.collateral.programId),
          systemProgram: SystemProgram.programId,
        })
        .signers([stranger])
        .rpc(),
      'ConstraintSeeds',
      2006,
    );
  });

  it('slash rejects any signer other than the dispute resolver PDA (SEC-F-008)', async () => {
    // The resolver PDA can only sign from inside the dispute program, which has
    // no slash path; for it the handler returns SlashHalted (code-only check).
    for (const caller of [assistant, stranger]) {
      await expectError(
        p.collateral.methods
          .slash(new BN(1_000_000), [...randomBytes(32)])
          .accountsPartial({ resolver: caller.publicKey, collateral: collateralPda })
          .signers([caller])
          .rpc(),
        'ConstraintSeeds',
        2006,
      );
    }
  });
});
