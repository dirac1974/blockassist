import {
  ListingStatus as SdkListingStatus,
  compiledIdl,
  decodeEscrow,
  decodeListing,
  type EscrowAccount,
  type ListingAccount,
  type ProgramIds,
  type ProgramName,
} from '@blockassist/sdk';
import type { Connection, GetProgramAccountsFilter, PublicKey } from '@solana/web3.js';
import { base58Encode, bytesToHex } from '../lib/base58';
import type { Listing, Order } from '../types';
import { listingStatusFromSdk, orderStatusFromEscrow } from './escrow-status';

// On-chain fallbacks (no Supabase): getProgramAccounts filtered by the Anchor account discriminator.
export function accountDiscriminator(program: ProgramName, account: string): Uint8Array {
  const acc = (compiledIdl(program).idl.accounts ?? []).find((a) => a.name === account);
  if (!acc) throw new Error(`${program}: no account ${account}`);
  return Uint8Array.from(acc.discriminator);
}

// Escrow layout after the 8-byte discriminator: customer (32), assistant (32), expected_assistant (32).
export const ESCROW_CUSTOMER_OFFSET = 8;
export const ESCROW_EXPECTED_ASSISTANT_OFFSET = 8 + 32 + 32;

const ZERO_KEY = '11111111111111111111111111111111';
const secToMs = (s: bigint): number => Number(s) * 1000;
const isZero = (b: Uint8Array): boolean => b.every((x) => x === 0);

export function listingFromAccount(pda: string, a: ListingAccount): Listing {
  return {
    pda,
    listingIdHex: bytesToHex(a.listingId),
    lister: a.lister.toBase58(),
    title: a.title,
    priceUsdcBase: a.priceUsdcBase,
    termsHashHex: bytesToHex(a.termsHash),
    status: listingStatusFromSdk(a.status),
    createdAt: secToMs(a.createdAt),
    expiresAt: secToMs(a.expiresAt),
    source: 'chain',
  };
}

export function orderFromAccount(pda: string, e: EscrowAccount): Order {
  const assistant = e.assistant.toBase58();
  return {
    escrow: pda,
    orderUuid: null,
    orderIdHex: bytesToHex(e.orderId),
    listingIdHex: bytesToHex(e.listingId),
    customer: e.customer.toBase58(),
    assistant: assistant === ZERO_KEY ? null : assistant,
    expectedAssistant: e.expectedAssistant.toBase58(),
    amountUsdcBase: e.amount,
    status: orderStatusFromEscrow(e.status),
    deliverableHashHex: isZero(e.deliverableHash) ? null : bytesToHex(e.deliverableHash),
    orderHashHex: bytesToHex(e.orderHash),
    createdAt: secToMs(e.createdAt),
    deliveredAt: secToMs(e.deliveredAt),
    disputedAt: secToMs(e.disputedAt),
    updatedAt: Math.max(secToMs(e.createdAt), secToMs(e.fundedAt), secToMs(e.acceptedAt), secToMs(e.deliveredAt), secToMs(e.disputedAt), secToMs(e.resolvedAt)),
    source: 'chain',
  };
}

type Gpa = Pick<Connection, 'getProgramAccounts'>;

async function scan<T>(
  connection: Gpa,
  programId: PublicKey,
  disc: Uint8Array,
  extra: GetProgramAccountsFilter[],
  decode: (pda: string, data: Uint8Array) => T,
): Promise<T[]> {
  const accounts = await connection.getProgramAccounts(programId, {
    filters: [{ memcmp: { offset: 0, bytes: base58Encode(disc) } }, ...extra],
  });
  const out: T[] = [];
  for (const { pubkey, account } of accounts) {
    try {
      out.push(decode(pubkey.toBase58(), account.data));
    } catch {
      // not decodable with this IDL version: skip
    }
  }
  return out;
}

export async function scanOpenListings(connection: Gpa, ids: ProgramIds, nowMs: number = Date.now()): Promise<Listing[]> {
  const all = await scan(connection, ids.marketplace, accountDiscriminator('marketplace', 'listing'), [], (pda, d) =>
    listingFromAccount(pda, decodeListing(d)),
  );
  return all
    .filter((l) => l.status === listingStatusFromSdk(SdkListingStatus.Open) && l.expiresAt > nowMs)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function scanOrdersFor(connection: Gpa, ids: ProgramIds, wallet: string): Promise<Order[]> {
  const disc = accountDiscriminator('escrow', 'escrow');
  const decode = (pda: string, d: Uint8Array): Order => orderFromAccount(pda, decodeEscrow(d));
  const [asCustomer, asAssistant] = await Promise.all([
    scan(connection, ids.escrow, disc, [{ memcmp: { offset: ESCROW_CUSTOMER_OFFSET, bytes: wallet } }], decode),
    scan(connection, ids.escrow, disc, [{ memcmp: { offset: ESCROW_EXPECTED_ASSISTANT_OFFSET, bytes: wallet } }], decode),
  ]);
  const byPda = new Map<string, Order>();
  for (const o of [...asCustomer, ...asAssistant]) byPda.set(o.escrow, o);
  return [...byPda.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}
