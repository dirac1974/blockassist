import { RefreshControl, SectionList, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { StatusPill } from '../../components/StatusPill';
import { useResource } from '../../hooks/useResource';
import { timeAgo } from '../../lib/format';
import { formatUsdcBase } from '../../lib/money';
import { useSession } from '../../lib/session';
import { isActive, roleFor } from '../../services/escrow-status';
import { fetchMyOrders } from '../../services/marketplace-data';

export default function OrdersScreen(): JSX.Element {
  const router = useRouter();
  const session = useSession();
  const wallet = session.walletAddress;
  const orders = useResource(async () => (wallet ? fetchMyOrders(session.data, wallet) : []), `orders:${wallet}:${session.data.useDb}`);

  if (!wallet) {
    return (
      <View style={styles.empty}>
        <Text style={styles.muted}>Sign in to see your orders.</Text>
        <Button label="Sign in" onPress={() => router.push('/sign-in')} />
      </View>
    );
  }

  const all = orders.data ?? [];
  const sections = [
    { title: 'Active', data: all.filter((o) => isActive(o.status)) },
    { title: 'Past', data: all.filter((o) => !isActive(o.status)) },
  ];

  return (
    <SectionList
      sections={sections}
      keyExtractor={(item) => item.escrow}
      refreshControl={<RefreshControl refreshing={orders.loading} onRefresh={orders.reload} />}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      ListHeaderComponent={orders.error ? <Text style={styles.error}>{orders.error}</Text> : null}
      renderSectionHeader={({ section: { title, data } }) => (
        <Text style={styles.sectionHeader}>
          {title} ({data.length})
        </Text>
      )}
      renderItem={({ item }) => (
        <Card title={`Order ${item.orderIdHex.slice(0, 8)}`} onPress={() => router.push(`/order/${item.escrow}`)} right={<StatusPill status={item.status} />}>
          <Text style={styles.row}>
            {formatUsdcBase(item.amountUsdcBase)} · you are the {roleFor(item, wallet)}
          </Text>
          <Text style={styles.muted}>{item.updatedAt ? `updated ${timeAgo(item.updatedAt)}` : ''}</Text>
        </Card>
      )}
      ListEmptyComponent={orders.loading ? null : <Text style={styles.muted}>No orders yet.</Text>}
    />
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
  sectionHeader: { fontSize: 16, fontWeight: '700', marginTop: 8, marginBottom: 4 },
  row: { fontSize: 14 },
  muted: { color: '#666', fontSize: 12 },
  error: { color: '#b00020', fontSize: 12 },
});
