// Shared test helpers (not a spec file).
//
// Every program pins the USDC mint in a Config PDA that only the program's
// upgrade authority can initialise. Under `anchor test` the programs are
// deployed upgradeable with the provider wallet as upgrade authority
// (Anchor.toml [test] upgradeable = true), so setupProtocol() initialises all
// configs once per test run with one local mint, and every spec shares it.
// Bankrun specs cannot use the upgrade path (programs load non-upgradeable), so
// they write the config accounts directly with configAccount().

import * as anchor from '@coral-xyz/anchor';
import { Program, BN } from '@coral-xyz/anchor';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from '@solana/spl-token';
import { Keypair, PublicKey, SystemProgram, VersionedTransactionResponse } from '@solana/web3.js';
import { createHash, randomBytes } from 'crypto';

// IDL types are generated at `anchor build`; until the specs import them, the
// account namespace is untyped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyProgram = Program<any> & { account: any };

export interface Programs {
  escrow: AnyProgram;
  marketplace: AnyProgram;
  dispute: AnyProgram;
  collateral: AnyProgram;
  rides: AnyProgram;
  jury: AnyProgram;
}

export type ConfigProgram = keyof Programs;
// The jury has no pause switch: a dispute that is already open must go on.
export type PausableProgram = Exclude<ConfigProgram, 'jury'>;
export const PAUSABLE_PROGRAMS: PausableProgram[] = ['escrow', 'marketplace', 'collateral', 'dispute', 'rides'];
export const CONFIG_PROGRAMS: ConfigProgram[] = [...PAUSABLE_PROGRAMS, 'jury'];

export const BPF_LOADER_UPGRADEABLE = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
export const LISTING_FEE = 50_000;
export const CHALLENGE_WINDOW_SECS = 72 * 60 * 60;
export const WORK_TIMEOUT_SECS = 7 * 24 * 60 * 60;
export const DISPUTE_RESPONSE_WINDOW_SECS = 14 * 24 * 60 * 60;
export const EVIDENCE_WINDOW_SECS = 48 * 60 * 60;
export const MIN_BOND = 10_000_000;

// Shared across every spec in the run (ts-mocha loads all specs in one process).
export const mediator = Keypair.generate();
export const feeTreasury = Keypair.generate();
export const juryOperator = Keypair.generate();
export const juryApprover = Keypair.generate();

const seed = (s: string): Buffer => Buffer.from(s);

export const pda = {
  config: (programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('config')], programId)[0],
  escrow: (orderId: Buffer, customer: PublicKey, programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('escrow'), orderId, customer.toBuffer()], programId)[0],
  listing: (listingId: Buffer, lister: PublicKey, programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('listing'), listingId, lister.toBuffer()], programId)[0],
  case: (escrow: PublicKey, programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('dispute'), escrow.toBuffer()], programId)[0],
  resolver: (programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('resolver')], programId)[0],
  collateral: (assistant: PublicKey, programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('collateral'), assistant.toBuffer()], programId)[0],
  lock: (collateral: PublicKey, caseKey: PublicKey, programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('lock'), collateral.toBuffer(), caseKey.toBuffer()], programId)[0],
  programData: (programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([programId.toBuffer()], BPF_LOADER_UPGRADEABLE)[0],
  eventAuthority: (programId: PublicKey): PublicKey =>
    PublicKey.findProgramAddressSync([seed('__event_authority')], programId)[0],
};

export function workspacePrograms(): Programs {
  return {
    escrow: anchor.workspace.escrow as AnyProgram,
    marketplace: anchor.workspace.marketplace as AnyProgram,
    dispute: anchor.workspace.dispute as AnyProgram,
    collateral: anchor.workspace.collateral as AnyProgram,
    rides: anchor.workspace.rides as AnyProgram,
    jury: anchor.workspace.jury as AnyProgram,
  };
}

export async function airdrop(provider: anchor.AnchorProvider, to: PublicKey, sol = 2): Promise<void> {
  const sig = await provider.connection.requestAirdrop(to, sol * anchor.web3.LAMPORTS_PER_SOL);
  await provider.connection.confirmTransaction(sig, 'confirmed');
}

function walletPayer(provider: anchor.AnchorProvider): Keypair {
  return (provider.wallet as anchor.Wallet).payer;
}

let protocol: Promise<PublicKey> | null = null;

// Initialise the configs (idempotent within a run) and return the pinned
// USDC mint. The provider wallet is the upgrade authority, config admin and
// mint authority; `mediator` is set as the dispute mediator.
export function setupProtocol(provider: anchor.AnchorProvider): Promise<PublicKey> {
  if (!protocol) protocol = doSetupProtocol(provider);
  return protocol;
}

async function doSetupProtocol(provider: anchor.AnchorProvider): Promise<PublicKey> {
  const p = workspacePrograms();
  const wallet = walletPayer(provider);
  await airdrop(provider, mediator.publicKey, 1);

  const existing = await p.escrow.account.escrowConfig.fetchNullable(pda.config(p.escrow.programId));
  const usdcMint: PublicKey = existing
    ? (existing.usdcMint as PublicKey)
    : await createMint(provider.connection, wallet, wallet.publicKey, null, 6);

  const common = (program: AnyProgram) => ({
    authority: wallet.publicKey,
    config: pda.config(program.programId),
    usdcMint,
    program: program.programId,
    programData: pda.programData(program.programId),
    systemProgram: SystemProgram.programId,
  });

  if (!existing) {
    await p.escrow.methods.initializeConfig(wallet.publicKey).accountsPartial(common(p.escrow)).rpc();
  }
  if (!(await p.marketplace.account.marketplaceConfig.fetchNullable(pda.config(p.marketplace.programId)))) {
    await p.marketplace.methods
      .initializeConfig(wallet.publicKey, feeTreasury.publicKey)
      .accountsPartial(common(p.marketplace))
      .rpc();
  }
  if (!(await p.collateral.account.collateralConfig.fetchNullable(pda.config(p.collateral.programId)))) {
    await p.collateral.methods.initializeConfig(wallet.publicKey).accountsPartial(common(p.collateral)).rpc();
  }
  if (!(await p.rides.account.ridesConfig.fetchNullable(pda.config(p.rides.programId)))) {
    await p.rides.methods.initializeConfig(wallet.publicKey).accountsPartial(common(p.rides)).rpc();
  }
  if (!(await p.jury.account.juryConfig.fetchNullable(pda.config(p.jury.programId)))) {
    await p.jury.methods
      .initializeConfig(wallet.publicKey, juryOperator.publicKey)
      .accountsPartial({
        authority: wallet.publicKey,
        approver: juryApprover.publicKey,
        program: p.jury.programId,
        programData: pda.programData(p.jury.programId),
      })
      .signers([juryApprover])
      .rpc();
  }
  if (!(await p.dispute.account.disputeConfig.fetchNullable(pda.config(p.dispute.programId)))) {
    await p.dispute.methods
      .initializeConfig(wallet.publicKey, mediator.publicKey)
      .accountsPartial(common(p.dispute))
      .rpc();
  } else {
    await setMediator(p, provider, mediator.publicKey);
  }
  return usdcMint;
}

export async function setMediator(p: Programs, provider: anchor.AnchorProvider, key: PublicKey): Promise<void> {
  await p.dispute.methods
    .setMediator(key)
    .accountsPartial({ admin: provider.wallet.publicKey, config: pda.config(p.dispute.programId) })
    .rpc();
}

// Admin-signed set_paused on one program's config (the provider wallet is every config's admin).
export async function setPaused(p: Programs, provider: anchor.AnchorProvider, program: PausableProgram, paused: boolean): Promise<string> {
  return p[program].methods
    .setPaused(paused)
    .accountsPartial({ admin: provider.wallet.publicKey, config: pda.config(p[program].programId) })
    .rpc();
}

// Runs `body` with the listed programs paused and always unpauses them afterwards.
export async function whilePaused(
  p: Programs,
  provider: anchor.AnchorProvider,
  programs: PausableProgram[],
  body: () => Promise<void>,
): Promise<void> {
  for (const program of programs) await setPaused(p, provider, program, true);
  try {
    await body();
  } finally {
    for (const program of programs) await setPaused(p, provider, program, false);
  }
}

// sha256("anchor:event")[..8] little-endian: the tag of an emit_cpi! self-invocation.
const EVENT_IX_TAG = Buffer.from('e445a52e51cb9a1d', 'hex');

export interface DecodedEvent {
  name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
}

// Events a program emitted with emit_cpi! in a confirmed transaction: inner instructions to the
// program whose data starts with the event tag and whose only account is its event authority.
export async function cpiEvents(
  provider: anchor.AnchorProvider,
  program: AnyProgram,
  signature: string,
): Promise<DecodedEvent[]> {
  await provider.connection.confirmTransaction(signature, 'confirmed');
  const tx = (await provider.connection.getTransaction(signature, {
    commitment: 'confirmed',
    maxSupportedTransactionVersion: 0,
  })) as VersionedTransactionResponse | null;
  if (!tx?.meta) throw new Error(`transaction ${signature} not found`);
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses });
  const authority = pda.eventAuthority(program.programId);
  const out: DecodedEvent[] = [];
  for (const group of tx.meta.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      if (!keys.get(ix.programIdIndex)?.equals(program.programId)) continue;
      const data = Buffer.from(anchor.utils.bytes.bs58.decode(ix.data));
      if (!data.subarray(0, 8).equals(EVENT_IX_TAG)) continue;
      if (ix.accounts.length !== 1 || !keys.get(ix.accounts[0])?.equals(authority)) continue;
      const ev = program.coder.events.decode(data.subarray(8).toString('base64'));
      if (ev) out.push({ name: ev.name, data: ev.data });
    }
  }
  return out;
}

// Create (if needed) owner's ATA for the pinned mint and mint `amount` into it.
export async function fundUsdc(
  provider: anchor.AnchorProvider,
  usdcMint: PublicKey,
  owner: PublicKey,
  amount: number,
): Promise<PublicKey> {
  const wallet = walletPayer(provider);
  const ata = await getOrCreateAssociatedTokenAccount(provider.connection, wallet, usdcMint, owner, true);
  if (amount > 0) {
    await mintTo(provider.connection, wallet, usdcMint, ata.address, wallet, BigInt(amount));
  }
  return ata.address;
}

export async function tokenBalance(provider: anchor.AnchorProvider, account: PublicKey): Promise<number> {
  const b = await provider.connection.getTokenAccountBalance(account);
  return Number(b.value.amount);
}

export async function accountExists(provider: anchor.AnchorProvider, key: PublicKey): Promise<boolean> {
  return (await provider.connection.getAccountInfo(key)) !== null;
}

// Raw config account for bankrun: 8-byte Anchor discriminator + borsh fields.
export function configAccount(name: string, fields: Buffer[], owner: PublicKey) {
  const disc = createHash('sha256').update(`account:${name}`).digest().subarray(0, 8);
  return {
    lamports: 1_000_000_000,
    data: Buffer.concat([disc, ...fields]),
    owner,
    executable: false,
  };
}

export function configBump(programId: PublicKey): Buffer {
  return Buffer.from([PublicKey.findProgramAddressSync([seed('config')], programId)[1]]);
}

// ---------------------------------------------------------------------------
// Order flow helpers (work with AnchorProvider and BankrunProvider alike).
// ---------------------------------------------------------------------------

export interface ListingRef {
  listingId: Buffer;
  listing: PublicKey;
  feeVault: PublicKey;
}

export interface OrderRef {
  orderId: Buffer;
  escrow: PublicKey;
  vault: PublicKey;
  amount: BN;
}

export async function createListing(
  p: Programs,
  usdcMint: PublicKey,
  lister: Keypair,
  listerUsdc: PublicKey,
  price: BN,
  durationSecs = 3600,
  listingId: Buffer = randomBytes(32),
): Promise<ListingRef> {
  const listing = pda.listing(listingId, lister.publicKey, p.marketplace.programId);
  const feeVault = getAssociatedTokenAddressSync(usdcMint, listing, true);
  await p.marketplace.methods
    .createListing([...listingId], 'Test listing', [...randomBytes(32)], price, new BN(durationSecs))
    .accountsPartial({
      lister: lister.publicKey,
      config: pda.config(p.marketplace.programId),
      listing,
      usdcMint,
      listerUsdc,
      feeVaultUsdc: feeVault,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .signers([lister])
    .rpc();
  return { listingId, listing, feeVault };
}

export async function initEscrow(
  p: Programs,
  usdcMint: PublicKey,
  customer: Keypair,
  expectedAssistant: PublicKey,
  listingId: Buffer,
  amount: BN,
  orderId: Buffer = randomBytes(32),
): Promise<OrderRef> {
  const escrow = pda.escrow(orderId, customer.publicKey, p.escrow.programId);
  const vault = getAssociatedTokenAddressSync(usdcMint, escrow, true);
  await p.escrow.methods
    .initEscrow([...orderId], [...listingId], [...randomBytes(32)], [...randomBytes(32)], amount, expectedAssistant)
    .accountsPartial({
      customer: customer.publicKey,
      config: pda.config(p.escrow.programId),
      escrow,
      usdcMint,
      vaultUsdc: vault,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .signers([customer])
    .rpc();
  return { orderId, escrow, vault, amount };
}

export async function fundEscrow(p: Programs, customer: Keypair, customerUsdc: PublicKey, o: OrderRef): Promise<void> {
  await p.escrow.methods
    .fundEscrow()
    .accountsPartial({
      customer: customer.publicKey,
      escrow: o.escrow,
      customerUsdc,
      vaultUsdc: o.vault,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([customer])
    .rpc();
}

export function acceptEscrowIx(p: Programs, assistant: Keypair, assistantUsdc: PublicKey, o: OrderRef, l: ListingRef) {
  return p.escrow.methods
    .acceptListing()
    .accountsPartial({
      assistant: assistant.publicKey,
      escrow: o.escrow,
      listing: l.listing,
      marketplaceConfig: pda.config(p.marketplace.programId),
      listingFeeVault: l.feeVault,
      assistantUsdc,
      marketplaceProgram: p.marketplace.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .signers([assistant]);
}

export async function acceptEscrow(
  p: Programs,
  assistant: Keypair,
  assistantUsdc: PublicKey,
  o: OrderRef,
  l: ListingRef,
): Promise<void> {
  await acceptEscrowIx(p, assistant, assistantUsdc, o, l).rpc();
}

export async function markDelivered(p: Programs, assistant: Keypair, o: OrderRef): Promise<void> {
  await p.escrow.methods
    .markDelivered([...randomBytes(32)])
    .accountsPartial({ assistant: assistant.publicKey, escrow: o.escrow })
    .signers([assistant])
    .rpc();
}

export async function disputeEscrow(p: Programs, disputer: Keypair, o: OrderRef): Promise<void> {
  await p.escrow.methods
    .disputeDelivery()
    .accountsPartial({ disputer: disputer.publicKey, escrow: o.escrow })
    .signers([disputer])
    .rpc();
}

// listing → init → fund → accept: an InProgress escrow bound to a real listing.
export async function openOrder(
  p: Programs,
  usdcMint: PublicKey,
  customer: Keypair,
  customerUsdc: PublicKey,
  assistant: Keypair,
  assistantUsdc: PublicKey,
  amount: BN,
): Promise<{ order: OrderRef; listing: ListingRef }> {
  const listing = await createListing(p, usdcMint, assistant, assistantUsdc, amount);
  const order = await initEscrow(p, usdcMint, customer, assistant.publicKey, listing.listingId, amount);
  await fundEscrow(p, customer, customerUsdc, order);
  await acceptEscrow(p, assistant, assistantUsdc, order, listing);
  return { order, listing };
}

// Asserts the call fails with the named error. Matches the Anchor error name in
// the message or logs, or the numeric code (hex, as raw program errors print).
export async function expectError(promise: Promise<unknown>, name: string, code?: number): Promise<void> {
  try {
    await promise;
  } catch (e) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const err = e as any;
    const text = [
      err?.message ?? String(e),
      ...(err?.logs ?? []),
      ...(err?.transactionLogs ?? []),
      err?.error?.errorCode?.code ?? '',
    ].join('\n');
    if (text.includes(name)) return;
    if (code !== undefined && (text.includes(`0x${code.toString(16)}`) || text.includes(`Error Number: ${code}`))) {
      return;
    }
    throw new Error(`Expected error "${name}"${code !== undefined ? ` (${code})` : ''}, got: ${text}`);
  }
  throw new Error(`Expected error "${name}", but the call succeeded`);
}
