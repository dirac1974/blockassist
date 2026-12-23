import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { EvidenceFile, Side } from './evidence';
import type { CaseSummary } from './sla';
import type { Route } from './guards';

// Browser client with the anon key only. Everything the console reads is gated by RLS on the
// signed-in mediator's JWT (staff_roles.mediator); there is no service-role path.
export function makeSupabase(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
}

const secs = (t: string | null): number | null => (t ? Math.floor(Date.parse(t) / 1000) : null);
const big = (v: number | string | null): bigint | null => (v === null || v === undefined ? null : BigInt(v));

interface OrderRow {
  id: string;
  customer_wallet: string;
  assistant_wallet: string | null;
  customer_profile_id: string | null;
  assistant_profile_id: string | null;
  amount_usdc_base: number | string | null;
  disputed_at: string | null;
  state: string;
}

interface DisputeRow {
  escrow_pda: string;
  order_uuid: string | null;
  opener_wallet: string | null;
  bond_amount_usdc_base: number | string | null;
  customer_evidence_hash: string | null;
  assistant_evidence_hash: string | null;
  opened_at: string | null;
  evidence_deadline: string | null;
  ruling_deadline: string | null;
  orders: OrderRow | null;
}

export function summaryFromMirror(r: DisputeRow): CaseSummary | null {
  const o = r.orders;
  const openedAt = secs(r.opened_at);
  const evidenceDeadline = secs(r.evidence_deadline);
  const rulingDeadline = secs(r.ruling_deadline);
  if (!o || !o.assistant_wallet || openedAt === null || evidenceDeadline === null || rulingDeadline === null) return null;
  return {
    escrow: r.escrow_pda,
    orderUuid: r.order_uuid,
    customer: o.customer_wallet,
    assistant: o.assistant_wallet,
    opener: r.opener_wallet ?? '',
    amountBase: big(o.amount_usdc_base),
    bondBase: big(r.bond_amount_usdc_base),
    disputedAt: secs(o.disputed_at),
    openedAt,
    evidenceDeadline,
    rulingDeadline,
    customerEvidence: r.customer_evidence_hash,
    assistantEvidence: r.assistant_evidence_hash,
    source: 'supabase',
  };
}

const ORDER_COLS = 'id, customer_wallet, assistant_wallet, customer_profile_id, assistant_profile_id, amount_usdc_base, disputed_at, state';

export async function listOpenDisputes(sb: SupabaseClient): Promise<CaseSummary[]> {
  const { data, error } = await sb
    .from('disputes')
    .select(`escrow_pda, order_uuid, opener_wallet, bond_amount_usdc_base, customer_evidence_hash, assistant_evidence_hash, opened_at, evidence_deadline, ruling_deadline, orders (${ORDER_COLS})`)
    .eq('status', 'opened');
  if (error) throw new Error(`disputes: ${error.message}`);
  return ((data ?? []) as unknown as DisputeRow[]).map(summaryFromMirror).filter((c): c is CaseSummary => c !== null);
}

export async function isMediator(sb: SupabaseClient, profileId: string): Promise<boolean> {
  const { data, error } = await sb.from('staff_roles').select('role').eq('profile_id', profileId).eq('role', 'mediator');
  if (error) throw new Error(`staff_roles: ${error.message}`);
  return (data ?? []).length > 0;
}

export interface Party {
  wallet: string;
  displayName: string | null;
}

export interface ChatMessage {
  id: number;
  side: Side;
  body: string;
  createdAt: string;
}

export interface CaseRecords {
  orderUuid: string | null;
  customer: Party;
  assistant: Party;
  evidence: EvidenceFile[];
  chat: ChatMessage[] | null;
  chatError: string | null;
}

const sideOf = (o: OrderRow, profileId: string): Side =>
  profileId === o.customer_profile_id ? 'customer' : profileId === o.assistant_profile_id ? 'assistant' : 'unknown';

export async function loadCaseRecords(sb: SupabaseClient, escrow: string): Promise<CaseRecords | null> {
  const { data: order, error } = await sb.from('orders').select(ORDER_COLS).eq('escrow_pda', escrow).maybeSingle();
  if (error) throw new Error(`orders: ${error.message}`);
  if (!order) return null;
  const o = order as unknown as OrderRow;
  const profileIds = [o.customer_profile_id, o.assistant_profile_id].filter((x): x is string => !!x);
  const [profiles, evidence, chat] = await Promise.all([
    profileIds.length ? sb.from('profiles').select('id, display_name').in('id', profileIds) : Promise.resolve({ data: [], error: null }),
    sb.from('evidence_objects').select('id, uploader_profile_id, kind, storage_path, sha256, size_bytes, mime_type, created_at').eq('order_uuid', o.id).order('created_at'),
    sb.from('order_messages').select('id, sender_profile_id, body, created_at').eq('order_uuid', o.id).order('created_at'),
  ]);
  if (evidence.error) throw new Error(`evidence_objects: ${evidence.error.message}`);
  const names = new Map(((profiles.data ?? []) as { id: string; display_name: string | null }[]).map((p) => [p.id, p.display_name]));
  type EvRow = { id: string; uploader_profile_id: string; kind: 'deliverable' | 'dispute'; storage_path: string; sha256: string; size_bytes: number; mime_type: string; created_at: string };
  type MsgRow = { id: number; sender_profile_id: string; body: string; created_at: string };
  return {
    orderUuid: o.id,
    customer: { wallet: o.customer_wallet, displayName: o.customer_profile_id ? names.get(o.customer_profile_id) ?? null : null },
    assistant: { wallet: o.assistant_wallet ?? '', displayName: o.assistant_profile_id ? names.get(o.assistant_profile_id) ?? null : null },
    evidence: ((evidence.data ?? []) as EvRow[]).map((r) => ({
      id: r.id,
      side: sideOf(o, r.uploader_profile_id),
      kind: r.kind,
      storagePath: r.storage_path,
      recordedSha256: r.sha256,
      sizeBytes: Number(r.size_bytes),
      mimeType: r.mime_type,
      createdAt: r.created_at,
    })),
    chat: chat.error ? null : ((chat.data ?? []) as MsgRow[]).map((m) => ({ id: m.id, side: sideOf(o, m.sender_profile_id), body: m.body, createdAt: m.created_at })),
    chatError: chat.error ? chat.error.message : null,
  };
}

export async function downloadEvidence(sb: SupabaseClient, path: string): Promise<Uint8Array> {
  const { data, error } = await sb.storage.from('evidence').download(path);
  if (error || !data) throw new Error(`download ${path}: ${error?.message ?? 'no data'}`);
  return new Uint8Array(await data.arrayBuffer());
}

export interface RulingRecord {
  escrow: string;
  mediatorWallet: string;
  refundCustomer: boolean;
  amountBase: string;
  recipientWallet: string;
  reason: string;
  route: Route;
  evidenceCheck: Record<string, string>;
}

export type RecordResult = { ok: true; id: number } | { ok: false; missingTable: boolean; message: string };

// Needs the mediator_rulings table (console/supabase/proposed/mediator_rulings.sql); until it exists
// the console refuses to rule, so no ruling is ever made without its written reason on record.
export async function recordRuling(sb: SupabaseClient, r: RulingRecord): Promise<RecordResult> {
  const { data, error } = await sb
    .from('mediator_rulings')
    .insert({
      escrow_pda: r.escrow,
      mediator_wallet: r.mediatorWallet,
      refund_customer: r.refundCustomer,
      amount_usdc_base: r.amountBase,
      recipient_wallet: r.recipientWallet,
      reason: r.reason.trim(),
      route: r.route,
      evidence_check: r.evidenceCheck,
    })
    .select('id')
    .single();
  if (error) {
    const missingTable = error.code === '42P01' || error.code === 'PGRST205' || /mediator_rulings/.test(error.message) && /not find|does not exist/.test(error.message);
    return { ok: false, missingTable, message: error.message };
  }
  return { ok: true, id: (data as { id: number }).id };
}

export async function attachSignature(sb: SupabaseClient, id: number, signature: string): Promise<void> {
  const { error } = await sb.from('mediator_rulings').update({ signature }).eq('id', id);
  if (error) throw new Error(`mediator_rulings: ${error.message}`);
}
