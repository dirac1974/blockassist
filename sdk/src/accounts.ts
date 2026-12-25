import type { BN } from '@coral-xyz/anchor';
import type { Commitment, Connection, PublicKey } from '@solana/web3.js';
import type { ProgramIds } from './config.js';
import { VOTE_NOT_OPENED } from './constants.js';
import { configPda } from './pda.js';
import { compiledIdl, type ProgramName } from './programs.js';

// Matches escrow `EscrowState` variant for variant, in on-chain order (Borsh index 0..7).
export enum EscrowStatus {
  Initialized = 'Initialized',
  Funded = 'Funded',
  InProgress = 'InProgress',
  AwaitingAcceptance = 'AwaitingAcceptance',
  Completed = 'Completed',
  Disputed = 'Disputed',
  Refunded = 'Refunded',
  Cancelled = 'Cancelled',
}
export const ESCROW_STATUS_ORDER: readonly EscrowStatus[] = [
  EscrowStatus.Initialized,
  EscrowStatus.Funded,
  EscrowStatus.InProgress,
  EscrowStatus.AwaitingAcceptance,
  EscrowStatus.Completed,
  EscrowStatus.Disputed,
  EscrowStatus.Refunded,
  EscrowStatus.Cancelled,
];

export enum ListingStatus {
  Open = 'Open',
  Accepted = 'Accepted',
  Cancelled = 'Cancelled',
  Expired = 'Expired',
}
export const LISTING_STATUS_ORDER: readonly ListingStatus[] = [
  ListingStatus.Open,
  ListingStatus.Accepted,
  ListingStatus.Cancelled,
  ListingStatus.Expired,
];

export enum FinalizeMode {
  Manual = 'Manual',
  Optimistic = 'Optimistic',
}

// Matches rides `RideState` variant for variant, in on-chain order.
export enum RideStatus {
  Booked = 'Booked',
  OnTheWay = 'OnTheWay',
  Arrived = 'Arrived',
  InTrip = 'InTrip',
  Ended = 'Ended',
  Agreeing = 'Agreeing',
  Panel = 'Panel',
  Settled = 'Settled',
  Cancelled = 'Cancelled',
}
export const RIDE_STATUS_ORDER: readonly RideStatus[] = [
  RideStatus.Booked,
  RideStatus.OnTheWay,
  RideStatus.Arrived,
  RideStatus.InTrip,
  RideStatus.Ended,
  RideStatus.Agreeing,
  RideStatus.Panel,
  RideStatus.Settled,
  RideStatus.Cancelled,
];

// What ended a ride (rides `SettledBy`, in events only).
export enum RideSettledBy {
  Cancel = 'Cancel',
  Rider = 'Rider',
  Clock = 'Clock',
  Agreement = 'Agreement',
  Panel = 'Panel',
  Fallback = 'Fallback',
  Concession = 'Concession',
}

export enum RideParty {
  Rider = 'Rider',
  Driver = 'Driver',
}

// Amounts are USDC base units (bigint); timestamps are unix seconds (bigint, 0 = not set).
export interface EscrowAccount {
  customer: PublicKey;
  assistant: PublicKey;
  expectedAssistant: PublicKey;
  orderId: Uint8Array;
  listingId: Uint8Array;
  orderHash: Uint8Array;
  termsHash: Uint8Array;
  deliverableHash: Uint8Array;
  usdcMint: PublicKey;
  amount: bigint;
  status: EscrowStatus;
  createdAt: bigint;
  fundedAt: bigint;
  acceptedAt: bigint;
  deliveredAt: bigint;
  disputedAt: bigint;
  resolvedAt: bigint;
  bump: number;
}

export interface ListingAccount {
  lister: PublicKey;
  taker: PublicKey;
  listingId: Uint8Array;
  termsHash: Uint8Array;
  usdcMint: PublicKey;
  priceUsdcBase: bigint;
  title: string;
  status: ListingStatus;
  createdAt: bigint;
  expiresAt: bigint;
  acceptedAt: bigint;
  feeAmount: bigint;
  bump: number;
}

export interface CaseAccount {
  escrow: PublicKey;
  customer: PublicKey;
  assistant: PublicKey;
  opener: PublicKey;
  usdcMint: PublicKey;
  bondAmount: bigint;
  customerEvidence: Uint8Array;
  assistantEvidence: Uint8Array;
  openedAt: bigint;
  evidenceDeadline: bigint;
  rulingDeadline: bigint;
  // Locked collateral account, or null (on-chain default key) when none was locked.
  collateral: PublicKey | null;
  bump: number;
}

export interface CollateralAccount {
  assistant: PublicKey;
  usdcMint: PublicKey;
  totalDeposited: bigint;
  totalWithdrawn: bigint;
  totalSlashed: bigint;
  lockedAmount: bigint;
  lockCount: number;
  pendingSlashAmount: bigint;
  pendingSlashStartedAt: bigint;
  pendingSlashDisputeId: Uint8Array;
  bump: number;
  // totalDeposited - totalWithdrawn - totalSlashed
  balance: bigint;
  // balance - lockedAmount (floored at 0)
  available: bigint;
}

export interface CollateralLockAccount {
  collateral: PublicKey;
  case: PublicKey;
  amount: bigint;
  payer: PublicKey;
  lockedAt: bigint;
  bump: number;
}

export interface AssistantProfileAccount {
  assistant: PublicKey;
  metadataHash: Uint8Array;
  active: boolean;
  registeredAt: bigint;
  bump: number;
}

export interface RideAccount {
  // Layout of the account, 1 today.
  version: number;
  rider: PublicKey;
  driver: PublicKey;
  // Paid the rent and gets it back from close_ride.
  payer: PublicKey;
  rideId: Uint8Array;
  termsHash: Uint8Array;
  usdcMint: PublicKey;
  fare: bigint;
  status: RideStatus;
  bookedAt: bigint;
  acceptedAt: bigint;
  arrivedAt: bigint;
  startedAt: bigint;
  endedAt: bigint;
  endedByTimeout: boolean;
  disputedAt: bigint;
  settledAt: bigint;
  // How much of the fare would go back to the rider; null when that side has not offered.
  riderOffer: bigint | null;
  driverOffer: bigint | null;
  highestDriverOffer: bigint | null;
  // Owed and not yet paid out.
  riderDue: bigint;
  driverDue: bigint;
  bump: number;
}

// The five neighbors who divide one disputed fare.
export interface PanelAccount {
  ride: PublicKey;
  disputedAt: bigint;
  payer: PublicKey;
  round: number;
  reviewers: PublicKey[];
  // Sealed votes by seat; null until cast.
  commitments: (Uint8Array | null)[];
  // Opened votes by seat: 0..4 a refund choice, VOTE_CANNOT_TELL, or null while not opened.
  votes: (number | null)[];
  commitDeadline: bigint;
  openingDeadline: bigint;
  bump: number;
}

export interface JuryConfigAccount {
  admin: PublicKey;
  pendingAdmin: PublicKey | null;
  // Seats panels; cannot vote or move money.
  operator: PublicKey;
  // null when no change is proposed.
  pendingOperator: PublicKey | null;
  bump: number;
}

// The other configs: admin, pendingAdmin (null when no transfer is proposed), paused (entry actions only).
export interface AdminConfig {
  admin: PublicKey;
  pendingAdmin: PublicKey | null;
  paused: boolean;
}
export interface EscrowConfigAccount extends AdminConfig {
  usdcMint: PublicKey;
  bump: number;
}
export interface MarketplaceConfigAccount extends AdminConfig {
  usdcMint: PublicKey;
  feeTreasury: PublicKey;
  bump: number;
}
export interface CollateralConfigAccount extends AdminConfig {
  usdcMint: PublicKey;
  bump: number;
}
export interface DisputeConfigAccount extends AdminConfig {
  mediator: PublicKey;
  usdcMint: PublicKey;
  bump: number;
}
export interface RidesConfigAccount extends AdminConfig {
  usdcMint: PublicKey;
  bump: number;
}

// ---------------------------------------------------------------- conversion helpers

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const big = (v: BN): bigint => BigInt(v.toString());
const optionalBig = (v: BN | null): bigint | null => (v === null ? null : big(v));
const bytes = (v: number[]): Uint8Array => Uint8Array.from(v);
// The on-chain default (all-zero) key means "none".
function optionalKey(k: PublicKey): PublicKey | null {
  return k.toBytes().every((b) => b === 0) ? null : k;
}

function enumVariant<T>(v: Raw, order: readonly T[], what: string): T {
  const key = Object.keys(v)[0];
  const found = order.find((o) => String(o).toLowerCase() === key?.toLowerCase());
  if (found === undefined) throw new Error(`unknown ${what} variant ${key}`);
  return found;
}

function decodeRaw(program: ProgramName, accountName: string, data: Uint8Array): Raw {
  return compiledIdl(program).coder.accounts.decode(accountName, Buffer.from(data)) as Raw;
}

// ---------------------------------------------------------------- decoders (data incl. 8-byte discriminator)

export function decodeEscrow(data: Uint8Array): EscrowAccount {
  const r = decodeRaw('escrow', 'escrow', data);
  return {
    customer: r.customer,
    assistant: r.assistant,
    expectedAssistant: r.expectedAssistant,
    orderId: bytes(r.orderId),
    listingId: bytes(r.listingId),
    orderHash: bytes(r.orderHash),
    termsHash: bytes(r.termsHash),
    deliverableHash: bytes(r.deliverableHash),
    usdcMint: r.usdcMint,
    amount: big(r.amount),
    status: enumVariant(r.state, ESCROW_STATUS_ORDER, 'EscrowState'),
    createdAt: big(r.createdAt),
    fundedAt: big(r.fundedAt),
    acceptedAt: big(r.acceptedAt),
    deliveredAt: big(r.deliveredAt),
    disputedAt: big(r.disputedAt),
    resolvedAt: big(r.resolvedAt),
    bump: r.bump,
  };
}

export function decodeListing(data: Uint8Array): ListingAccount {
  const r = decodeRaw('marketplace', 'listing', data);
  return {
    lister: r.lister,
    taker: r.taker,
    listingId: bytes(r.listingId),
    termsHash: bytes(r.termsHash),
    usdcMint: r.usdcMint,
    priceUsdcBase: big(r.priceUsdcBase),
    title: r.title,
    status: enumVariant(r.state, LISTING_STATUS_ORDER, 'ListingState'),
    createdAt: big(r.createdAt),
    expiresAt: big(r.expiresAt),
    acceptedAt: big(r.acceptedAt),
    feeAmount: big(r.feeAmount),
    bump: r.bump,
  };
}

export function decodeCase(data: Uint8Array): CaseAccount {
  const r = decodeRaw('dispute', 'case', data);
  const collateral: PublicKey = r.collateral;
  return {
    escrow: r.escrow,
    customer: r.customer,
    assistant: r.assistant,
    opener: r.opener,
    usdcMint: r.usdcMint,
    bondAmount: big(r.bondAmount),
    customerEvidence: bytes(r.customerEvidence),
    assistantEvidence: bytes(r.assistantEvidence),
    openedAt: big(r.openedAt),
    evidenceDeadline: big(r.evidenceDeadline),
    rulingDeadline: big(r.rulingDeadline),
    collateral: optionalKey(collateral),
    bump: r.bump,
  };
}

export function decodeCollateral(data: Uint8Array): CollateralAccount {
  const r = decodeRaw('collateral', 'collateral', data);
  const totalDeposited = big(r.totalDeposited);
  const totalWithdrawn = big(r.totalWithdrawn);
  const totalSlashed = big(r.totalSlashed);
  const lockedAmount = big(r.lockedAmount);
  const balance = totalDeposited - totalWithdrawn - totalSlashed;
  return {
    assistant: r.assistant,
    usdcMint: r.usdcMint,
    totalDeposited,
    totalWithdrawn,
    totalSlashed,
    lockedAmount,
    lockCount: r.lockCount,
    pendingSlashAmount: big(r.pendingSlashAmount),
    pendingSlashStartedAt: big(r.pendingSlashStartedAt),
    pendingSlashDisputeId: bytes(r.pendingSlashDisputeId),
    bump: r.bump,
    balance,
    available: balance > lockedAmount ? balance - lockedAmount : 0n,
  };
}

export function decodeCollateralLock(data: Uint8Array): CollateralLockAccount {
  const r = decodeRaw('collateral', 'collateralLock', data);
  return { collateral: r.collateral, case: r.case, amount: big(r.amount), payer: r.payer, lockedAt: big(r.lockedAt), bump: r.bump };
}

export function decodeAssistantProfile(data: Uint8Array): AssistantProfileAccount {
  const r = decodeRaw('registry', 'assistantProfile', data);
  return { assistant: r.assistant, metadataHash: bytes(r.metadataHash), active: r.active, registeredAt: big(r.registeredAt), bump: r.bump };
}

export function decodeRide(data: Uint8Array): RideAccount {
  const r = decodeRaw('rides', 'ride', data);
  return {
    version: r.version,
    rider: r.rider,
    driver: r.driver,
    payer: r.payer,
    rideId: bytes(r.rideId),
    termsHash: bytes(r.termsHash),
    usdcMint: r.usdcMint,
    fare: big(r.fare),
    status: enumVariant(r.state, RIDE_STATUS_ORDER, 'RideState'),
    bookedAt: big(r.bookedAt),
    acceptedAt: big(r.acceptedAt),
    arrivedAt: big(r.arrivedAt),
    startedAt: big(r.startedAt),
    endedAt: big(r.endedAt),
    endedByTimeout: r.endedByTimeout,
    disputedAt: big(r.disputedAt),
    settledAt: big(r.settledAt),
    riderOffer: optionalBig(r.riderOffer),
    driverOffer: optionalBig(r.driverOffer),
    highestDriverOffer: optionalBig(r.highestDriverOffer),
    riderDue: big(r.riderDue),
    driverDue: big(r.driverDue),
    bump: r.bump,
  };
}

export function decodePanel(data: Uint8Array): PanelAccount {
  const r = decodeRaw('jury', 'panel', data);
  return {
    ride: r.ride,
    disputedAt: big(r.disputedAt),
    payer: r.payer,
    round: r.round,
    reviewers: r.reviewers,
    commitments: r.commitments.map((c: number[]) => (c.every((b) => b === 0) ? null : bytes(c))),
    votes: r.votes.map((v: number) => (v === VOTE_NOT_OPENED ? null : v)),
    commitDeadline: big(r.commitDeadline),
    openingDeadline: big(r.openingDeadline),
    bump: r.bump,
  };
}

export function decodeJuryConfig(data: Uint8Array): JuryConfigAccount {
  const r = decodeRaw('jury', 'juryConfig', data);
  return { admin: r.admin, pendingAdmin: optionalKey(r.pendingAdmin), operator: r.operator, pendingOperator: optionalKey(r.pendingOperator), bump: r.bump };
}

function adminFields(r: Raw): AdminConfig {
  return { admin: r.admin, pendingAdmin: optionalKey(r.pendingAdmin), paused: r.paused };
}

export function decodeEscrowConfig(data: Uint8Array): EscrowConfigAccount {
  const r = decodeRaw('escrow', 'escrowConfig', data);
  return { ...adminFields(r), usdcMint: r.usdcMint, bump: r.bump };
}
export function decodeMarketplaceConfig(data: Uint8Array): MarketplaceConfigAccount {
  const r = decodeRaw('marketplace', 'marketplaceConfig', data);
  return { ...adminFields(r), usdcMint: r.usdcMint, feeTreasury: r.feeTreasury, bump: r.bump };
}
export function decodeCollateralConfig(data: Uint8Array): CollateralConfigAccount {
  const r = decodeRaw('collateral', 'collateralConfig', data);
  return { ...adminFields(r), usdcMint: r.usdcMint, bump: r.bump };
}
export function decodeDisputeConfig(data: Uint8Array): DisputeConfigAccount {
  const r = decodeRaw('dispute', 'disputeConfig', data);
  return { ...adminFields(r), mediator: r.mediator, usdcMint: r.usdcMint, bump: r.bump };
}

export function decodeRidesConfig(data: Uint8Array): RidesConfigAccount {
  const r = decodeRaw('rides', 'ridesConfig', data);
  return { ...adminFields(r), usdcMint: r.usdcMint, bump: r.bump };
}

// ---------------------------------------------------------------- fetchers (null when the account does not exist)

async function fetchDecoded<T>(
  connection: Connection,
  address: PublicKey,
  owner: PublicKey,
  decode: (d: Uint8Array) => T,
  commitment?: Commitment,
): Promise<T | null> {
  const info = await connection.getAccountInfo(address, commitment);
  if (!info) return null;
  if (!info.owner.equals(owner)) throw new Error(`${address.toBase58()} is owned by ${info.owner.toBase58()}, expected ${owner.toBase58()}`);
  return decode(info.data);
}

export const fetchEscrow = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.escrow, decodeEscrow, commitment);
export const fetchListing = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.marketplace, decodeListing, commitment);
export const fetchCase = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.dispute, decodeCase, commitment);
export const fetchCollateral = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.collateral, decodeCollateral, commitment);
export const fetchCollateralLock = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.collateral, decodeCollateralLock, commitment);
export const fetchAssistantProfile = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.registry, decodeAssistantProfile, commitment);
export const fetchRide = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.rides, decodeRide, commitment);
export const fetchPanel = (c: Connection, ids: ProgramIds, address: PublicKey, commitment?: Commitment) =>
  fetchDecoded(c, address, ids.jury, decodePanel, commitment);
export const fetchJuryConfig = (c: Connection, ids: ProgramIds, commitment?: Commitment) =>
  fetchDecoded(c, configPda(ids.jury), ids.jury, decodeJuryConfig, commitment);
export const fetchEscrowConfig = (c: Connection, ids: ProgramIds, commitment?: Commitment) =>
  fetchDecoded(c, configPda(ids.escrow), ids.escrow, decodeEscrowConfig, commitment);
export const fetchMarketplaceConfig = (c: Connection, ids: ProgramIds, commitment?: Commitment) =>
  fetchDecoded(c, configPda(ids.marketplace), ids.marketplace, decodeMarketplaceConfig, commitment);
export const fetchCollateralConfig = (c: Connection, ids: ProgramIds, commitment?: Commitment) =>
  fetchDecoded(c, configPda(ids.collateral), ids.collateral, decodeCollateralConfig, commitment);
export const fetchDisputeConfig = (c: Connection, ids: ProgramIds, commitment?: Commitment) =>
  fetchDecoded(c, configPda(ids.dispute), ids.dispute, decodeDisputeConfig, commitment);
export const fetchRidesConfig = (c: Connection, ids: ProgramIds, commitment?: Commitment) =>
  fetchDecoded(c, configPda(ids.rides), ids.rides, decodeRidesConfig, commitment);
