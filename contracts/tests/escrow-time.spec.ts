// CONTRACT-002 escrow — time-gated paths (bankrun).
//
// finalize_optimistic and reclaim_expired only fire after a real time window
// elapses (the 72h challenge window and the 7-day work timeout respectively).
// A live validator cannot fast-forward wall-clock time, so these positive-path
// tests run under solana-bankrun, which lets us warp the Clock sysvar.
//
// Requires `anchor build` to have produced target/idl/escrow.json first.

import { Program, BN } from '@coral-xyz/anchor';
import { startAnchor, Clock, ProgramTestContext } from 'solana-bankrun';
import { BankrunProvider } from 'anchor-bankrun';
import {
  createMint,
  createAssociatedTokenAccount,
  mintTo,
  getAccount as getTokenAccount,
} from 'spl-token-bankrun';
import { PublicKey, Keypair, SystemProgram, SYSVAR_RENT_PUBKEY } from '@solana/web3.js';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { expect } from 'chai';
import { randomBytes } from 'crypto';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const escrowIdl = require('../target/idl/escrow.json');

const CHALLENGE_WINDOW_SECS = 72 * 60 * 60;
const WORK_TIMEOUT_SECS = 7 * 24 * 60 * 60;

describe('escrow (time-gated, bankrun)', () => {
  let context: ProgramTestContext;
  let provider: BankrunProvider;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let program: Program<any>;
  let banks: any; // BanksClient

  const customer = Keypair.generate();
  const assistant = Keypair.generate();
  const arbiter = Keypair.generate();
  let usdcMint: PublicKey;
  let customerUsdc: PublicKey;
  let assistantUsdc: PublicKey;

  before(async () => {
    // startAnchor('') loads the workspace programs declared in Anchor.toml and
    // funds context.payer. We also seed lamports for our actors.
    context = await startAnchor(
      '',
      [],
      [
        seedAccount(customer.publicKey),
        seedAccount(assistant.publicKey),
        seedAccount(arbiter.publicKey),
      ],
    );
    provider = new BankrunProvider(context);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    program = new Program<any>(escrowIdl, provider);
    banks = context.banksClient;

    const payer = context.payer;
    usdcMint = await createMint(banks, payer, payer.publicKey, null, 6);
    customerUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, customer.publicKey);
    assistantUsdc = await createAssociatedTokenAccount(banks, payer, usdcMint, assistant.publicKey);
    await mintTo(banks, payer, usdcMint, customerUsdc, payer, 100_000_000);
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

  async function initFundAccept(amount: BN): Promise<{ escrowPda: PublicKey; vaultUsdc: PublicKey }> {
    const orderId = randomBytes(32);
    const [escrowPda] = PublicKey.findProgramAddressSync(
      [Buffer.from('escrow'), orderId, customer.publicKey.toBuffer()],
      program.programId,
    );
    const vaultUsdc = getAssociatedTokenAddressSync(usdcMint, escrowPda, true);

    await program.methods
      .initEscrow(
        [...orderId], [...randomBytes(32)], [...randomBytes(32)], [...randomBytes(32)],
        amount, assistant.publicKey, arbiter.publicKey,
      )
      .accounts({
        customer: customer.publicKey, escrow: escrowPda, usdcMint, vaultUsdc,
        systemProgram: SystemProgram.programId, tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, rent: SYSVAR_RENT_PUBKEY,
      })
      .signers([customer]).rpc();
    await program.methods.fundEscrow()
      .accounts({ customer: customer.publicKey, escrow: escrowPda, customerUsdc, vaultUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([customer]).rpc();
    await program.methods.acceptListing()
      .accounts({ assistant: assistant.publicKey, escrow: escrowPda })
      .signers([assistant]).rpc();
    return { escrowPda, vaultUsdc };
  }

  it('finalize_optimistic releases to the assistant after the challenge window (positive path)', async () => {
    const amount = new BN(2_000_000); // below the $50 affirmative-accept threshold
    const { escrowPda, vaultUsdc } = await initFundAccept(amount);

    await program.methods.markDelivered()
      .accounts({ assistant: assistant.publicKey, escrow: escrowPda })
      .signers([assistant]).rpc();

    // Warp just past delivered_at + CHALLENGE_WINDOW_SECS.
    await warpBySeconds(CHALLENGE_WINDOW_SECS + 60);

    const before = await getTokenAccount(banks, assistantUsdc);
    // Any signer may crank the optimistic finalize.
    await program.methods.finalizeOptimistic()
      .accounts({
        cranker: customer.publicKey, escrow: escrowPda, vaultUsdc,
        assistantUsdc, tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([customer]).rpc();
    const after = await getTokenAccount(banks, assistantUsdc);

    expect(Number(after.amount) - Number(before.amount)).to.equal(2_000_000);
    const esc = await program.account.escrow.fetch(escrowPda);
    expect(esc.state.completed !== undefined).to.equal(true);
  });

  it('reclaim_expired refunds the customer after the work timeout (WORK_TIMEOUT_SECS)', async () => {
    const amount = new BN(3_000_000);
    const { escrowPda, vaultUsdc } = await initFundAccept(amount);

    // Assistant never delivers; warp past accepted_at + WORK_TIMEOUT_SECS.
    await warpBySeconds(WORK_TIMEOUT_SECS + 60);

    const before = await getTokenAccount(banks, customerUsdc);
    await program.methods.reclaimExpired()
      .accounts({ customer: customer.publicKey, escrow: escrowPda, vaultUsdc, customerUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([customer]).rpc();
    const after = await getTokenAccount(banks, customerUsdc);

    expect(Number(after.amount) - Number(before.amount)).to.equal(3_000_000);
    const esc = await program.account.escrow.fetch(escrowPda);
    expect(esc.state.refunded !== undefined).to.equal(true);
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
