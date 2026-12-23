import { FlatList, View, Text, StyleSheet, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { StatusPill } from '../../components/StatusPill';
import { useResource } from '../../hooks/useResource';
import { formatUsdcBase } from '../../lib/money';
import { useSession } from '../../lib/session';
import { fetchOpenListings } from '../../services/marketplace-data';

export default function MarketplaceScreen(): JSX.Element {
  const router = useRouter();
  const session = useSession();
  const listings = useResource(() => fetchOpenListings(session.data), `listings:${session.data.useDb}`);

  return (
    <View style={styles.container}>
      <FlatList
        data={listings.data ?? []}
        keyExtractor={(item) => item.pda}
        refreshControl={<RefreshControl refreshing={listings.loading} onRefresh={listings.reload} />}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        ListHeaderComponent={
          <View>
            <Text style={styles.heading}>Marketplace</Text>
            <Text style={styles.muted}>Open listings on Solana devnet{session.data.useDb ? '' : ' (read from chain)'}.</Text>
            {session.walletAddress ? (
              <Button label="Post a listing" variant="secondary" onPress={() => router.push('/create-listing')} />
            ) : (
              <Button label="Sign in to post or order" variant="secondary" onPress={() => router.push('/sign-in')} />
            )}
            {listings.error && <Text style={styles.error}>{listings.error}</Text>}
          </View>
        }
        renderItem={({ item }) => (
          <Card title={item.title} onPress={() => router.push(`/listing/${item.pda}`)} right={<StatusPill status={item.status} />}>
            <Text style={styles.price}>{formatUsdcBase(item.priceUsdcBase)}</Text>
            <Text style={styles.meta}>
              by {item.lister === session.walletAddress ? 'you' : `${item.lister.slice(0, 4)}…${item.lister.slice(-4)}`}
            </Text>
          </Card>
        )}
        ListEmptyComponent={listings.loading ? null : <Text style={styles.muted}>No listings right now.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heading: { fontSize: 24, fontWeight: '700', marginBottom: 4 },
  muted: { color: '#666', marginBottom: 8 },
  error: { color: '#b00020', fontSize: 12 },
  price: { fontSize: 18, fontWeight: '600' },
  meta: { color: '#444' },
});
