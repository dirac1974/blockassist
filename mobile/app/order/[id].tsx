import { AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE, CHALLENGE_WINDOW_SECS, MIN_BOND_USDC_BASE } from '@blockassist/sdk';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { StatusPill } from '../../components/StatusPill';
import { TxStatus } from '../../components/TxStatus';
import { useResource } from '../../hooks/useResource';
import { useTxAction } from '../../hooks/useTxAction';
import { formatRemaining, timeAgo } from '../../lib/format';
import { formatUsdcBase } from '../../lib/money';
import { pickEvidencePhoto } from '../../lib/pick-photo';
import { useSession, type Session } from '../../lib/session';
import { explorerAddressUrl } from '../../lib/solana';
import { actionsFor, roleFor, type OrderAction } from '../../services/escrow-status';
import { uploadEvidence } from '../../services/evidence';
import { fetchOrder, fetchOrderNotes, hasOpenCase, subscribeOrder } from '../../services/marketplace-data';
import type { Order } from '../../types';

const LABELS: Record<OrderAction, { label: string; variant?: 'secondary' | 'danger' }> = {
  cancel: { label: 'Cancel and refund', variant: 'danger' },
  acceptListing: { label: 'Accept this order' },
  markDelivered: { label: 'Mark delivered (attach photo)' },
  acceptDelivery: { label: 'Accept and release payment' },
  disputeDelivery: { label: 'Dispute', variant: 'danger' },
  openCase: { label: `Open case (bond ${formatUsdcBase(MIN_BOND_USDC_BASE)})`, variant: 'secondary' },
  submitEvidence: { label: 'Submit evidence (attach photo)', variant: 'secondary' },
};

async function evidenceHash(session: Session, order: Order, kind: 'deliverable' | 'dispute'): Promise<Uint8Array | null> {
  if (!session.data.useDb || !session.profileId) throw new Error('evidence upload needs the backend (sign in with Supabase configured)');
  if (!order.orderUuid) throw new Error('the order is not in the backend mirror yet; try again in a minute');
  const photo = await pickEvidencePhoto();
  if (!photo) return null;
  const r = await uploadEvidence(session.data.db, { orderUuid: order.orderUuid, uploaderId: session.profileId, kind, files: [photo] });
  return r.manifestHash;
}

async function perform(session: Session, order: Order, action: OrderAction): Promise<string | null> {
  const a = session.actions;
  if (!a) throw new Error('sign in first');
  switch (action) {
    case 'cancel':
      return a.cancel(order.escrow);
    case 'acceptListing':
      return a.acceptOrder(order.escrow);
    case 'markDelivered': {
      const h = await evidenceHash(session, order, 'deliverable');
      return h ? a.markDelivered(order.escrow, h) : null;
    }
    case 'acceptDelivery':
      return a.acceptDelivery(order.escrow);
    case 'disputeDelivery':
      return a.disputeDelivery(order.escrow);
    case 'openCase':
      return (await a.openCase(order.escrow)).signature;
    case 'submitEvidence': {
      const h = await evidenceHash(session, order, 'dispute');
      return h ? a.submitEvidence(order.escrow, h) : null;
    }
  }
}

export default function OrderDetail(): JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const escrow = String(id);
  const session = useSession();
  const tx = useTxAction();
  const [preferChain, setPreferChain] = useState(false);
  const order = useResource(() => fetchOrder(session.data, escrow, { preferChain }), `order:${escrow}:${session.data.useDb}:${preferChain}`);
  const o = order.data ?? null;
  const caseOpen = useResource(
    async () => (o?.status === 'disputed' ? hasOpenCase(session.data, escrow) : false),
    `case:${escrow}:${o?.status ?? ''}:${order.loading}`,
  );
  // The backend shows the notes to the assistant only from acceptance until the order ends, so ask again on every reload.
  const notes = useResource(
    async () => (o ? fetchOrderNotes(session.data, o.orderIdHex) : null),
    `notes:${o?.orderIdHex ?? ''}:${o?.status ?? ''}:${order.loading}`,
  );

  const { reload } = order;
  useEffect(() => subscribeOrder(session.data, escrow, reload), [session.data, escrow, reload]);

  if (!o) {
    return (
      <View style={styles.container}>
        <Text style={styles.heading}>{order.loading ? 'Loading…' : 'Order not found'}</Text>
        <Text style={styles.muted}>{order.error ?? `Escrow ${escrow} has no open account (settled orders are closed on-chain).`}</Text>
      </View>
    );
  }

  const role = roleFor(o, session.walletAddress);
  const actions = actionsFor(o.status, role, { caseOpen: caseOpen.data ?? false });
  const counterparty = role === 'customer' ? (o.assistant ?? o.expectedAssistant) : o.customer;
  const optimistic = o.amountUsdcBase < AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE;
  const challengeEnds = o.deliveredAt ? o.deliveredAt + CHALLENGE_WINDOW_SECS * 1000 : 0;

  const run = async (action: OrderAction): Promise<void> => {
    const sig = await tx.run(LABELS[action].label, () => perform(session, o, action));
    if (sig) {
      setPreferChain(true);
      order.reload();
      caseOpen.reload();
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>Order {o.orderIdHex.slice(0, 8)}</Text>
        <StatusPill status={o.status} />
      </View>

      <Card title="Summary">
        <Row label="You are" value={role} />
        <Row label="Counterparty" value={`${counterparty.slice(0, 4)}…${counterparty.slice(-4)}`} />
        <Row label="Amount (escrowed)" value={formatUsdcBase(o.amountUsdcBase)} />
        <Row label="Updated" value={o.updatedAt ? timeAgo(o.updatedAt) : '—'} />
        <Row label="Source" value={o.source === 'supabase' ? 'backend mirror (live)' : 'on-chain'} />
        {notes.data ? <Text style={styles.description}>{notes.data}</Text> : null}
        {role === 'assistant' && o.status === 'funded' ? (
          <Text style={styles.description}>The customer's notes appear here after you accept the order.</Text>
        ) : null}
      </Card>

      {o.status === 'awaiting_acceptance' && role === 'customer' && (
        <Card title="Action required">
          <Text style={styles.copy}>
            {optimistic
              ? `The assistant marked this delivered. If you do nothing it can be released to them in ${formatRemaining(challengeEnds)}.`
              : 'The assistant marked this delivered. Accept to release the payment, or dispute.'}
          </Text>
        </Card>
      )}

      {actions.length > 0 && (
        <Card title="Actions">
          {actions.map((a) => (
            <Button key={a} label={LABELS[a].label} variant={LABELS[a].variant} disabled={!!tx.busy} onPress={() => void run(a)} />
          ))}
          <TxStatus {...tx} />
        </Card>
      )}
      {o.status === 'disputed' && (
        <Card title="Dispute">
          <Text style={styles.copy}>
            {caseOpen.data
              ? 'A case is open. Each side can submit evidence within 48 hours; a mediator then rules.'
              : 'Open a case to have a mediator rule. The bond is returned to the winner.'}
          </Text>
        </Card>
      )}

      <Card title="On-chain references">
        <Text style={styles.codeLabel}>Escrow PDA</Text>
        <Text style={styles.code} onPress={() => void Linking.openURL(explorerAddressUrl(o.escrow))}>
          {o.escrow}
        </Text>
        <Text style={styles.codeLabel}>Order hash</Text>
        <Text style={styles.code}>{o.orderHashHex ?? '—'}</Text>
        <Text style={styles.codeLabel}>Delivery evidence hash</Text>
        <Text style={styles.code}>{o.deliverableHashHex ?? '—'}</Text>
      </Card>
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  heading: { fontSize: 22, fontWeight: '700', flexShrink: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  muted: { color: '#666' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  rowLabel: { color: '#444' },
  rowValue: { fontWeight: '600' },
  description: { marginTop: 8, color: '#333' },
  copy: { color: '#333', marginBottom: 8 },
  codeLabel: { fontSize: 11, color: '#666', marginTop: 6 },
  code: { fontFamily: 'Menlo', fontSize: 12, color: '#222' },
});
