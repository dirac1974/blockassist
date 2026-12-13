import { ScrollView, Text, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native';
import { Link } from 'expo-router';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { TierBadge } from '../../components/TierBadge';
import ZoneIndicator from '../../components/ZoneIndicator';
import TonightCard from '../../components/TonightCard';
import { getZoneAt, zoneDemandMultiplier } from '../../services/hot-zones';
import { useNightTheme } from '../../hooks/useNightTheme';
import { useUserLocation, resolveLocation } from '../../hooks/useUserLocation';
import { useResource } from '../../hooks/useResource';
import { formatUsdcBase } from '../../lib/money';
import { useSession } from '../../lib/session';
import { getClient } from '../../lib/solana';
import { fetchUsdcBalance } from '../../services/balances';

export default function HomeScreen(): JSX.Element {
  const { theme, night } = useNightTheme();
  const session = useSession();
  const wallet = session.walletAddress;
  const balance = useResource(async () => {
    if (!wallet) return null;
    const client = getClient();
    return fetchUsdcBalance(client.connection, await client.getUsdcMint(), wallet);
  }, `home-balance:${wallet}`);
  // Reputation is not computed yet.
  const tier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | null = null;
  const { location } = useUserLocation();
  const loc = resolveLocation(location);
  const zone = getZoneAt(loc.lat, loc.lng);
  const surge = zoneDemandMultiplier(loc.lat, loc.lng);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={[styles.heading, { color: theme.text }]}>BlockAssist</Text>
      <Text style={[styles.tagline, { color: theme.textMuted }]}>USDC-escrow gig platform on Solana.</Text>

      <View style={styles.indicatorsRow}>
        <ZoneIndicator zone={zone} multiplier={surge} />
        {night && (
          <View style={styles.nightPill} accessibilityLabel="Night mode active">
            <Text style={styles.nightPillText}>🌙 Night mode</Text>
          </View>
        )}
      </View>

      <Card title="Wallet">
        {wallet ? (
          <Text style={styles.balance}>{balance.data != null ? formatUsdcBase(balance.data) : '�'}</Text>
        ) : (
          <Link href="/sign-in" asChild>
            <Button label="Sign in" disabled={!session.privyConfigured} />
          </Link>
        )}
      </Card>

      <Card title="Reputation">
        {tier ? <TierBadge tier={tier} /> : <Text style={styles.muted}>No reputation yet — complete an order to start.</Text>}
      </Card>

      {night && <TonightCard theme={theme} />}

      <Card title="Quick actions">
        <Link href="/marketplace" asChild>
          <Button label="Browse marketplace" variant="secondary" />
        </Link>
        <Link href="/events" asChild>
          <Button label="Las Vegas events" variant="secondary" />
        </Link>
        <Link href="/create-listing" asChild>
          <Button label="Post a listing" variant="secondary" disabled={!wallet} />
        </Link>
        <Link href="/orders" asChild>
          <Button label="My orders" variant="secondary" />
        </Link>
        <Link href="/zones" asChild>
          <Button label="View Las Vegas zones" variant="secondary" />
        </Link>
        <Link href="/safety" asChild>
          <Button label="Safety & buddy" variant="secondary" />
        </Link>
      </Card>
    </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  heading: { fontSize: 28, fontWeight: '700' },
  tagline: { fontSize: 14, marginBottom: 8 },
  balance: { fontSize: 22, fontWeight: '600', marginBottom: 8 },
  muted: { color: '#666' },
  indicatorsRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  nightPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: '#0d1117', borderWidth: 1, borderColor: '#30363d' },
  nightPillText: { color: '#e6edf3', fontSize: 12, fontWeight: '600' },
});
