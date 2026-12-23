import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { StatusPill } from '../../components/StatusPill';
import { TxStatus } from '../../components/TxStatus';
import { useResource } from '../../hooks/useResource';
import { useTxAction } from '../../hooks/useTxAction';
import { formatRemaining } from '../../lib/format';
import { formatUsdcBase } from '../../lib/money';
import { useSession } from '../../lib/session';
import { fetchListingByPda, fetchListingDescription, saveOrderDetails } from '../../services/marketplace-data';

export default function ListingDetail(): JSX.Element {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const session = useSession();
  const listing = useResource(() => fetchListingByPda(session.data, String(id)), `listing:${id}:${session.data.useDb}`);
  const description = useResource(
    async () => (listing.data ? fetchListingDescription(session.data, listing.data) : null),
    `desc:${listing.data?.pda ?? ''}:${session.data.useDb}`,
  );
  const tx = useTxAction();
  const [notes, setNotes] = useState('');

  const l = listing.data;
  if (!l) {
    return (
      <View style={styles.container}>
        <Text style={styles.muted}>{listing.loading ? 'Loading…' : (listing.error ?? 'Listing not found.')}</Text>
      </View>
    );
  }
  const mine = l.lister === session.walletAddress;
  const canOrder = l.status === 'open' && l.expiresAt > Date.now() && !!session.actions && !mine;

  const order = async (): Promise<void> => {
    const r = await tx.run(
      'Funding escrow',
      () => session.actions!.placeOrder(l, notes, (row) => saveOrderDetails(session.data, row)),
      (res) => res.signature,
    );
    if (r) router.replace(`/order/${r.escrow}`);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.heading}>{l.title}</Text>
        <StatusPill status={l.status} />
      </View>
      <Card title="Listing">
        <Row label="Price" value={formatUsdcBase(l.priceUsdcBase)} />
        <Row label="Assistant" value={mine ? 'you' : `${l.lister.slice(0, 4)}…${l.lister.slice(-4)}`} />
        <Row label="Expires in" value={formatRemaining(l.expiresAt)} />
        {description.data ? (
          <>
            <Row label="City" value={description.data.city} />
            <Text style={styles.description}>{description.data.description}</Text>
          </>
        ) : null}
      </Card>
      {mine ? (
        <Card title="Your listing">
          <Text style={styles.muted}>Customers who order it appear under Orders; accept there.</Text>
          <Button
            label="Cancel listing"
            variant="danger"
            disabled={l.status !== 'open' || !session.actions || !!tx.busy}
            onPress={() => void tx.run('Cancelling listing', () => session.actions!.cancelListing(l.listingIdHex)).then(listing.reload)}
          />
          <TxStatus {...tx} />
        </Card>
      ) : (
        <Card title="Order">
          <Text style={styles.muted}>
            The price is held in escrow on-chain and released to the assistant only when you accept delivery (or a mediator rules).
          </Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            style={[styles.input, styles.multiline]}
            multiline
            maxLength={1000}
            placeholder="Details for the assistant (only they and you can read this)"
          />
          {session.actions ? (
            <Button
              label={`Order and pay ${formatUsdcBase(l.priceUsdcBase)}`}
              onPress={() => void order()}
              disabled={!canOrder || !!tx.busy}
            />
          ) : (
            <Button label="Sign in to order" onPress={() => router.push('/sign-in')} />
          )}
          <TxStatus {...tx} />
        </Card>
      )}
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
  muted: { color: '#666', marginBottom: 8 },
  description: { marginTop: 8, color: '#333' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  rowLabel: { color: '#444' },
  rowValue: { fontWeight: '600' },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 6, padding: 10, fontSize: 16, marginBottom: 6 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
});
