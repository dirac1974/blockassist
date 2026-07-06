// CONTRACT-005 dispute program tests (arbiter-resolved bond escrow).

import * as anchor from '@coral-xyz/anchor';
import { Program, BN } from '@coral-xyz/anchor';
import {
  createMint, createAssociatedTokenAccount, mintTo, getAccount as getTokenAccount,
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { PublicKey, Keypair, SystemProgram, SYSVAR_RENT_PUBKEY } from '@solana/web3.js';
import { assert, expect } from 'chai';
import { randomBytes } from 'crypto';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DisputeProgram = Program<any>;

describe('dispute', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const program = anchor.workspace.dispute as DisputeProgram;

  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const arbiter = Keypair.generate();
  let usdcMint: PublicKey;
  let customerUsdc: PublicKey;
  let assistantUsdc: PublicKey;

  before(async () => {
    for (const kp of [customer, assistant, arbiter]) {
      const tx = await provider.connection.requestAirdrop(kp.publicKey, 2 * anchor.web3.LAMPORTS_PER_SOL);
      await provider.connection.confirmTransaction(tx, 'confirmed');
    }
    usdcMint = await createMint(provider.connection, customer, customer.publicKey, null, 6);
    customerUsdc = await createAssociatedTokenAccount(provider.connection, customer, usdcMint, customer.publicKey);
    assistantUsdc = await createAssociatedTokenAccount(provider.connection, assistant, usdcMint, assistant.publicKey);
    await mintTo(provider.connection, customer, usdcMint, customerUsdc, customer, 100_000_000n);
  });

  async function raise(orderId: Buffer, bond: anchor.BN): Promise<{ disputePda: PublicKey; bondVault: PublicKey }> {
    const [disputePda] = PublicKey.findProgramAddressSync(
      [Buffer.from('dispute'), orderId],
      program.programId,
    );
    const bondVault = getAssociatedTokenAddressSync(usdcMint, disputePda, true);
    await program.methods
      .raiseDispute([...orderId], bond)
      .accounts({
        customer: customer.publicKey,
        assistant: assistant.publicKey,
        arbiter: arbiter.publicKey,
        dispute: disputePda,
        usdcMint,
        customerUsdc,
        bondVaultUsdc: bondVault,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .signers([customer])
      .rpc();
    return { disputePda, bondVault };
  }

  it('raises a dispute, custodies the bond, and resolves for the customer', async () => {
    const orderId = randomBytes(32);
    const bond = new BN(10_000_000); // $10 minimum

    const before = await getTokenAccount(provider.connection, customerUsdc);
    const { disputePda, bondVault } = await raise(orderId, bond);

    const vault = await getTokenAccount(provider.connection, bondVault);
    expect(Number(vault.amount)).to.equal(10_000_000);

    await program.methods.resolveDispute(true)
      .accounts({
        arbiter: arbiter.publicKey,
        dispute: disputePda,
        bondVaultUsdc: bondVault,
        customerUsdc,
        assistantUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([arbiter])
      .rpc();

    const after = await getTokenAccount(provider.connection, customerUsdc);
    // Bond returned to the customer (net zero movement across raise+resolve).
    expect(Number(after.amount)).to.equal(Number(before.amount));

    const dispute = await program.account.dispute.fetch(disputePda);
    expect((dispute.status as { resolved?: object }).resolved).to.not.be.undefined;
    expect((dispute.winner as PublicKey).equals(customer.publicKey)).to.equal(true);
  });

  it('rejects a bond below the minimum', async () => {
    const orderId = randomBytes(32);
    await expectError(raise(orderId, new BN(1_000_000)), 'BondTooLow');
  });

  it('rejects resolve_dispute from a non-arbiter', async () => {
    const orderId = randomBytes(32);
    const { disputePda, bondVault } = await raise(orderId, new BN(10_000_000));

    await expectError(
      program.methods.resolveDispute(false)
        .accounts({
          arbiter: customer.publicKey,
          dispute: disputePda,
          bondVaultUsdc: bondVault,
          customerUsdc,
          assistantUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([customer]).rpc(),
      'Unauthorized',
    );
  });

  it('awards the bond to the assistant when the dispute is dismissed', async () => {
    const orderId = randomBytes(32);
    const { disputePda, bondVault } = await raise(orderId, new BN(10_000_000));

    const before = await getTokenAccount(provider.connection, assistantUsdc);
    await program.methods.resolveDispute(false)
      .accounts({
        arbiter: arbiter.publicKey,
        dispute: disputePda,
        bondVaultUsdc: bondVault,
        customerUsdc,
        assistantUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([arbiter]).rpc();
    const after = await getTokenAccount(provider.connection, assistantUsdc);

    expect(Number(after.amount) - Number(before.amount)).to.equal(10_000_000);
    const dispute = await program.account.dispute.fetch(disputePda);
    expect((dispute.winner as PublicKey).equals(assistant.publicKey)).to.equal(true);
  });
});

async function expectError(promise: Promise<unknown>, codeFragment: string): Promise<void> {
  try {
    await promise;
  } catch (e) {
    const msg = (e as Error).message ?? String(e);
    if (msg.includes(codeFragment)) return;
    throw new Error(`Expected error containing "${codeFragment}", got: ${msg}`);
  }
  throw new Error(`Expected error containing "${codeFragment}", but call succeeded`);
}
