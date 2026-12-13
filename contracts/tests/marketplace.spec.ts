// CONTRACT-003 / CONTRACT-004 marketplace program tests.
//
// The positive accept path runs through the escrow program (the only allowed
// taker) and is covered in escrow.spec.ts.

import * as anchor from '@coral-xyz/anchor';
import { BN } from '@coral-xyz/anchor';
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createMint,
  createAssociatedTokenAccount,
  getAssociatedTokenAddressSync,
  mintTo,
  transfer,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import {
  Programs,
  ListingRef,
  pda,
  airdrop,
  setupProtocol,
  fundUsdc,
  tokenBalance,
  accountExists,
  createListing,
  expectError,
  workspacePrograms,
  feeTreasury,
  LISTING_FEE,
} from './helpers';

describe('marketplace', () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const p: Programs = workspacePrograms();

  const lister = Keypair.generate();
  const stranger = Keypair.generate();
  let usdcMint: PublicKey;
  let listerUsdc: PublicKey;
  let strangerUsdc: PublicKey;

  before(async () => {
    usdcMint = await setupProtocol(provider);
    for (const kp of [lister, stranger]) await airdrop(provider, kp.publicKey);
    listerUsdc = await fundUsdc(provider, usdcMint, lister.publicKey, 5_000_000);
    strangerUsdc = await fundUsdc(provider, usdcMint, stranger.publicKey, 5_000_000);
  });

  const list = (price = 1_500_000) => createListing(p, usdcMint, lister, listerUsdc, new BN(price));

  function directAccept(taker: Keypair, l: ListingRef) {
    return p.marketplace.methods
      .acceptListing()
      .accountsPartial({
        taker: taker.publicKey,
        listing: l.listing,
        lister: lister.publicKey,
        feeVaultUsdc: l.feeVault,
        listerUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([taker])
      .rpc();
  }

  function cancel(signer: Keypair, signerUsdc: PublicKey, l: ListingRef) {
    return p.marketplace.methods
      .cancelListing()
      .accountsPartial({
        lister: signer.publicKey,
        listing: l.listing,
        feeVaultUsdc: l.feeVault,
        listerUsdc: signerUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([signer])
      .rpc();
  }

  it('create_listing escrows the listing fee', async () => {
    const before = await tokenBalance(provider, listerUsdc);
    const l = await list();
    expect(before - (await tokenBalance(provider, listerUsdc))).to.equal(LISTING_FEE);
    expect(await tokenBalance(provider, l.feeVault)).to.equal(LISTING_FEE);
  });

  it('a stranger cannot accept a listing directly (only the escrow program can)', async () => {
    const l = await list();
    await expectError(directAccept(stranger, l), 'Unauthorized', 6004);
    // The lister cannot accept their own listing directly either.
    await expectError(directAccept(lister, l), 'Unauthorized', 6004);
    expect(await accountExists(provider, l.listing)).to.equal(true);
  });

  it('an escrow-owned account created with a keypair (no Escrow discriminator) cannot accept', async () => {
    const l = await list();
    const fake = Keypair.generate();
    const space = 400;
    const lamports = await provider.connection.getMinimumBalanceForRentExemption(space);
    const tx = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: stranger.publicKey,
        newAccountPubkey: fake.publicKey,
        lamports,
        space,
        programId: p.escrow.programId,
      }),
    );
    await provider.sendAndConfirm(tx, [stranger, fake]);
    await expectError(directAccept(fake, l), 'Unauthorized', 6004);
  });

  it('a stranger cannot cancel (close) a listing', async () => {
    const l = await list();
    // Seeds use the signer as lister, so the derived PDA does not match.
    await expectError(cancel(stranger, strangerUsdc, l), 'ConstraintSeeds', 2006);
    expect(await accountExists(provider, l.listing)).to.equal(true);
  });

  it('cancel_listing refunds the fee and closes the listing + fee vault', async () => {
    const before = await tokenBalance(provider, listerUsdc);
    const l = await list(2_000_000);
    await cancel(lister, listerUsdc, l);
    expect(await tokenBalance(provider, listerUsdc)).to.equal(before);
    expect(await accountExists(provider, l.listing)).to.equal(false);
    expect(await accountExists(provider, l.feeVault)).to.equal(false);
  });

  it('a donation to the fee vault does not brick cancel (full balance swept)', async () => {
    const before = await tokenBalance(provider, listerUsdc);
    const l = await list();
    await transfer(provider.connection, stranger, strangerUsdc, l.feeVault, stranger, 1n);
    await cancel(lister, listerUsdc, l);
    expect((await tokenBalance(provider, listerUsdc)) - before).to.equal(1);
    expect(await accountExists(provider, l.feeVault)).to.equal(false);
  });

  it('expire_listing requires that expires_at has elapsed', async () => {
    const l = await list(500_000);
    const treasuryUsdc = await fundUsdc(provider, usdcMint, feeTreasury.publicKey, 0);
    await expectError(
      p.marketplace.methods
        .expireListing()
        .accountsPartial({
          cranker: stranger.publicKey,
          config: pda.config(p.marketplace.programId),
          listing: l.listing,
          lister: lister.publicKey,
          feeVaultUsdc: l.feeVault,
          feeTreasuryUsdc: treasuryUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([stranger])
        .rpc(),
      'NotYetExpired',
      6003,
    );
  });

  it('rejects a mint other than the configured USDC mint', async () => {
    const fakeMint = await createMint(provider.connection, lister, lister.publicKey, null, 6);
    const fakeUsdc = await createAssociatedTokenAccount(provider.connection, lister, fakeMint, lister.publicKey);
    await mintTo(provider.connection, lister, fakeMint, fakeUsdc, lister, 1_000_000n);
    const listingId = randomBytes(32);
    const listing = pda.listing(listingId, lister.publicKey, p.marketplace.programId);
    await expectError(
      p.marketplace.methods
        .createListing([...listingId], 'Fake mint', [...randomBytes(32)], new BN(1_000_000), new BN(3600))
        .accountsPartial({
          lister: lister.publicKey,
          config: pda.config(p.marketplace.programId),
          listing,
          usdcMint: fakeMint,
          listerUsdc: fakeUsdc,
          feeVaultUsdc: getAssociatedTokenAddressSync(fakeMint, listing, true),
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .signers([lister])
        .rpc(),
      'WrongMint',
      6009,
    );
  });

  it('only the config admin can change the fee treasury', async () => {
    await expectError(
      p.marketplace.methods
        .setFeeTreasury(stranger.publicKey)
        .accountsPartial({ admin: stranger.publicKey, config: pda.config(p.marketplace.programId) })
        .signers([stranger])
        .rpc(),
      'Unauthorized',
      6004,
    );
    // Admin (provider wallet) may; restore afterwards.
    await p.marketplace.methods
      .setFeeTreasury(feeTreasury.publicKey)
      .accountsPartial({ admin: provider.wallet.publicKey, config: pda.config(p.marketplace.programId) })
      .rpc();
    const cfg = await p.marketplace.account.marketplaceConfig.fetch(pda.config(p.marketplace.programId));
    expect((cfg.feeTreasury as PublicKey).equals(feeTreasury.publicKey)).to.equal(true);
  });

  it('initialize_config cannot be called again', async () => {
    await expectError(
      p.marketplace.methods
        .initializeConfig(stranger.publicKey, stranger.publicKey)
        .accountsPartial({
          authority: stranger.publicKey,
          config: pda.config(p.marketplace.programId),
          usdcMint,
          program: p.marketplace.programId,
          programData: pda.programData(p.marketplace.programId),
          systemProgram: SystemProgram.programId,
        })
        .signers([stranger])
        .rpc(),
      'already in use',
    );
  });
});
