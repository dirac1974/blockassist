import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { EVENT_AUTHORITY_SEED, SEEDS } from './constants.js';
import type { ProgramIds } from './config.js';

export const BPF_LOADER_UPGRADEABLE_ID = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');

export type Bytes32 = Uint8Array;

const s = (seed: string): Uint8Array => new TextEncoder().encode(seed);

export function assertBytes32(value: Uint8Array, what: string): Uint8Array {
  if (value.length !== 32) throw new Error(`${what} must be 32 bytes, got ${value.length}`);
  return value;
}

function find(seeds: Uint8Array[], programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(seeds, programId)[0];
}

// `[b"config"]` in every program except registry.
export function configPda(programId: PublicKey): PublicKey {
  return find([s(SEEDS.config)], programId);
}

export function escrowConfigPda(ids: ProgramIds): PublicKey {
  return configPda(ids.escrow);
}
export function marketplaceConfigPda(ids: ProgramIds): PublicKey {
  return configPda(ids.marketplace);
}
export function collateralConfigPda(ids: ProgramIds): PublicKey {
  return configPda(ids.collateral);
}
export function disputeConfigPda(ids: ProgramIds): PublicKey {
  return configPda(ids.dispute);
}

// `[b"escrow", order_id, customer]` (escrow program).
export function escrowPda(ids: ProgramIds, orderId: Bytes32, customer: PublicKey): PublicKey {
  return find([s(SEEDS.escrow), assertBytes32(orderId, 'orderId'), customer.toBytes()], ids.escrow);
}

// The escrow PDA's USDC associated token account.
export function escrowVault(usdcMint: PublicKey, escrow: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(usdcMint, escrow, true);
}

// `[b"listing", listing_id, lister]` (marketplace program).
export function listingPda(ids: ProgramIds, listingId: Bytes32, lister: PublicKey): PublicKey {
  return find([s(SEEDS.listing), assertBytes32(listingId, 'listingId'), lister.toBytes()], ids.marketplace);
}

// The listing PDA's USDC ATA holding the listing fee.
export function listingFeeVault(usdcMint: PublicKey, listing: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(usdcMint, listing, true);
}

// `[b"dispute", escrow]` (dispute program).
export function casePda(ids: ProgramIds, escrow: PublicKey): PublicKey {
  return find([s(SEEDS.dispute), escrow.toBytes()], ids.dispute);
}

// The case PDA's USDC ATA holding the bond.
export function bondVault(usdcMint: PublicKey, caseKey: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(usdcMint, caseKey, true);
}

// `[b"resolver"]` (dispute program): the only signer escrow resolve_dispute and collateral lock/unlock accept.
export function resolverPda(ids: ProgramIds): PublicKey {
  return find([s(SEEDS.resolver)], ids.dispute);
}

// `[b"collateral", assistant]` (collateral program).
export function collateralPda(ids: ProgramIds, assistant: PublicKey): PublicKey {
  return find([s(SEEDS.collateral), assistant.toBytes()], ids.collateral);
}

export function collateralVault(usdcMint: PublicKey, collateral: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(usdcMint, collateral, true);
}

// `[b"lock", collateral, case]` (collateral program).
export function collateralLockPda(ids: ProgramIds, collateral: PublicKey, caseKey: PublicKey): PublicKey {
  return find([s(SEEDS.lock), collateral.toBytes(), caseKey.toBytes()], ids.collateral);
}

// `[b"assistant", assistant]` (registry program).
export function registryProfilePda(ids: ProgramIds, assistant: PublicKey): PublicKey {
  return find([s(SEEDS.assistant), assistant.toBytes()], ids.registry);
}

// `[b"ride", rider, ride_id]` (rides program).
export function ridePda(ids: ProgramIds, rider: PublicKey, rideId: Bytes32): PublicKey {
  return find([s(SEEDS.ride), rider.toBytes(), assertBytes32(rideId, 'rideId')], ids.rides);
}

// The ride PDA's USDC ATA holding the fare.
export function rideVault(usdcMint: PublicKey, ride: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(usdcMint, ride, true);
}

// One dispute: a ride address can be booked, and disputed, again.
export interface DisputeRef {
  ride: PublicKey;
  // Ride.disputedAt
  disputedAt: bigint;
}

// One panel of a dispute: round 0, or 1 for the redraw.
export interface PanelRef extends DisputeRef {
  round: number;
}

function i64Bytes(value: bigint): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, value, true);
  return bytes;
}

// `[b"panel", ride, disputed_at as i64 little-endian, [round]]` (jury program).
export function panelPda(ids: ProgramIds, p: PanelRef): PublicKey {
  return find([s(SEEDS.panel), p.ride.toBytes(), i64Bytes(p.disputedAt), Uint8Array.of(p.round)], ids.jury);
}

// `[b"pool", epoch as u64 little-endian]` (jury program): one posting of both lists.
export function poolPda(ids: ProgramIds, epoch: bigint): PublicKey {
  return find([s(SEEDS.pool), i64Bytes(epoch)], ids.jury);
}

// `[b"claims", reviewer]` (jury program).
export function claimsPda(ids: ProgramIds, reviewer: PublicKey): PublicKey {
  return find([s(SEEDS.claims), reviewer.toBytes()], ids.jury);
}

// `[b"resolver"]` (jury program): the only signer rides resolve_dispute accepts.
export function juryResolverPda(ids: ProgramIds): PublicKey {
  return find([s(SEEDS.resolver)], ids.jury);
}

// `[b"__event_authority"]` (any program): signs the emit_cpi! self-invocation that carries an event.
export function eventAuthorityPda(programId: PublicKey): PublicKey {
  return find([s(EVENT_AUTHORITY_SEED)], programId);
}

// BPF upgradeable loader ProgramData account, required by every initialize_config.
export function programDataPda(programId: PublicKey): PublicKey {
  return find([programId.toBytes()], BPF_LOADER_UPGRADEABLE_ID);
}

export function usdcAta(usdcMint: PublicKey, owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(usdcMint, owner, true);
}
