import {
  casePda,
  decodeCase,
  decodeEscrow,
  disputeIdl,
  fetchDisputeConfig,
  parseTransactionEvents,
  programDataPda,
  type CaseAccount,
  type DisputeConfigAccount,
  type EscrowAccount,
  type ProgramIds,
} from '@blockassist/sdk';
import { PublicKey, type Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { isZero, printable, toHex } from './format';
import type { CaseSummary } from './sla';

// Raw IDL account names are PascalCase ("Case"); the typed IDL is camelCase, so match loosely.
const rawAccounts = disputeIdl.accounts as readonly { name: string; discriminator: readonly number[] }[];
const caseAccount = rawAccounts.find((a) => a.name.toLowerCase() === 'case');
if (!caseAccount) throw new Error('dispute IDL has no Case account');
export const CASE_DISCRIMINATOR = Uint8Array.from(caseAccount.discriminator);

export function summaryFromChain(c: CaseAccount, e: EscrowAccount | null): CaseSummary {
  return {
    escrow: c.escrow.toBase58(),
    orderUuid: null,
    customer: c.customer.toBase58(),
    assistant: c.assistant.toBase58(),
    opener: c.opener.toBase58(),
    amountBase: e ? e.amount : null,
    bondBase: c.bondAmount,
    disputedAt: e && e.disputedAt > 0n ? Number(e.disputedAt) : null,
    openedAt: Number(c.openedAt),
    evidenceDeadline: Number(c.evidenceDeadline),
    rulingDeadline: Number(c.rulingDeadline),
    customerEvidence: isZero(c.customerEvidence) ? null : toHex(c.customerEvidence),
    assistantEvidence: isZero(c.assistantEvidence) ? null : toHex(c.assistantEvidence),
    source: 'chain',
  };
}

// Fallback queue: every Case account the dispute program owns (cases close on ruling / expiry,
// so every account found is open), joined with its escrow for the amount.
export async function scanOpenCases(connection: Connection, ids: ProgramIds): Promise<CaseSummary[]> {
  const accounts = await connection.getProgramAccounts(ids.dispute, {
    filters: [{ memcmp: { offset: 0, bytes: bs58.encode(CASE_DISCRIMINATOR) } }],
  });
  const cases = accounts.map((a) => decodeCase(a.account.data));
  const escrows = cases.length ? await connection.getMultipleAccountsInfo(cases.map((c) => c.escrow)) : [];
  return cases.map((c, i) => {
    const info = escrows[i];
    const e = info && info.owner.equals(ids.escrow) ? decodeEscrow(info.data) : null;
    return summaryFromChain(c, e);
  });
}

export interface ChainCase {
  case: CaseAccount | null;
  escrow: EscrowAccount | null;
}

export async function loadChainCase(connection: Connection, ids: ProgramIds, escrow: PublicKey): Promise<ChainCase> {
  const [caseInfo, escrowInfo] = await connection.getMultipleAccountsInfo([casePda(ids, escrow), escrow]);
  return {
    case: caseInfo && caseInfo.owner.equals(ids.dispute) ? decodeCase(caseInfo.data) : null,
    escrow: escrowInfo && escrowInfo.owner.equals(ids.escrow) ? decodeEscrow(escrowInfo.data) : null,
  };
}

export interface TimelineEntry {
  at: number | null;
  signature: string;
  program: string;
  name: string;
  detail: string;
}

// Events from the most recent transactions touching the escrow and the case PDA, oldest first.
export async function loadTimeline(connection: Connection, ids: ProgramIds, escrow: PublicKey, limit = 25): Promise<TimelineEntry[]> {
  const sigLists = await Promise.all(
    [escrow, casePda(ids, escrow)].map((a) => connection.getSignaturesForAddress(a, { limit })),
  );
  const sigs = [...new Map(sigLists.flat().map((s) => [s.signature, s])).values()];
  const txs = await Promise.all(
    sigs.map((s) => connection.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' })),
  );
  const out: TimelineEntry[] = [];
  txs.forEach((tx, i) => {
    for (const ev of parseTransactionEvents(ids, tx)) {
      out.push({ at: tx?.blockTime ?? sigs[i].blockTime ?? null, signature: sigs[i].signature, program: ev.program, name: ev.name, detail: printable(ev.data) });
    }
  });
  return out.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

export interface AuthorityRow {
  program: string;
  programId: string;
  upgradeAuthority: string | null;
  // 'immutable' = upgrade authority removed; 'missing' = no ProgramData account (not deployed here).
  state: 'upgradeable' | 'immutable' | 'missing';
}

// ProgramData layout (bpf_loader_upgradeable): u32 tag = 3, u64 slot, Option<Pubkey> authority.
export function parseProgramDataAuthority(data: Uint8Array): string | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 13 || view.getUint32(0, true) !== 3) throw new Error('not a ProgramData account');
  if (data[12] === 0) return null;
  return new PublicKey(data.slice(13, 45)).toBase58();
}

export interface AdminInfo {
  config: DisputeConfigAccount | null;
  mediatorIsOnCurve: boolean | null;
  authorities: AuthorityRow[];
}

export async function loadAdminInfo(connection: Connection, ids: ProgramIds): Promise<AdminInfo> {
  const names = Object.keys(ids) as (keyof ProgramIds)[];
  const [config, infos] = await Promise.all([
    fetchDisputeConfig(connection, ids),
    connection.getMultipleAccountsInfo(names.map((n) => programDataPda(ids[n]))),
  ]);
  return {
    config,
    mediatorIsOnCurve: config ? PublicKey.isOnCurve(config.mediator.toBytes()) : null,
    authorities: names.map((n, i) => {
      const info = infos[i];
      if (!info) return { program: n, programId: ids[n].toBase58(), upgradeAuthority: null, state: 'missing' };
      const auth = parseProgramDataAuthority(info.data);
      return { program: n, programId: ids[n].toBase58(), upgradeAuthority: auth, state: auth ? 'upgradeable' : 'immutable' };
    }),
  };
}
