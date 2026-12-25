import { ScrollView, View, Text, StyleSheet, TextInput } from 'react-native';
import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { TierBadge } from '../../components/TierBadge';
import { TxStatus } from '../../components/TxStatus';
import { useResource } from '../../hooks/useResource';
import { useTxAction } from '../../hooks/useTxAction';
import { formatUsdcBase, parseUsdInput } from '../../lib/money';
import { useSession } from '../../lib/session';
import { getClient } from '../../lib/solana';
import { fetchCollateralSummary, fetchUsdcBalance } from '../../services/balances';

export default function ProfileScreen(): JSX.Element {
  const router = useRouter();
  const session = useSession();
  const wallet = session.walletAddress;
  const tx = useTxAction();
  const [amount, setAmount] = useState('');
  const amountBase = parseUsdInput(amount);

  const balances = useResource(async () => {
    if (!wallet) return null;
    const client = getClient();
    const [usdc, collateral] = await Promise.all([
      fetchUsdcBalance(client.connection, await client.getUsdcMint(), wallet),
      fetchCollateralSummary(client.connection, client.ids, wallet),
    ]);
    return { usdc, collateral };
  }, `balances:${wallet}`);

  const move = async (kind: 'deposit' | 'withdraw'): Promise<void> => {
    if (!session.actions || amountBase === null) return;
    const a = session.actions;
    const sig = await tx.run(kind === 'deposit' ? 'Depositing collateral' : 'Withdrawing collateral', () =>
      kind === 'deposit' ? a.depositCollateral(amountBase) : a.withdrawCollateral(amountBase),
    );
    if (sig) {
      setAmount('');
      balances.reload();
    }
  };

  // Placeholders until the reputation backend lands.
  const tier = 'Bronze' as const;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Profile</Text>

      <Card title="Account">
        {session.signedIn ? (
          <>
            <Row label="Signed in" value={session.email ?? 'yes'} />
            <Row label="Wallet" value={wallet ? `${wallet.slice(0, 4)}…${wallet.slice(-4)}` : session.walletStatus} />
            <Row label="Backend" value={session.backend === 'ready' ? (session.walletLinked ? 'connected, wallet linked' : 'connected') : session.backend} />
            {session.error && <Text style={styles.error}>{session.error}</Text>}
            {session.backend === 'error' && <Button label="Retry backend sign-in" variant="secondary" onPress={session.retryBackend} />}
          </>
        ) : (
          <Button label="Sign in" onPress={() => router.push('/sign-in')} disabled={!session.privyConfigured} />
        )}
      </Card>

      {wallet && (
        <Card title="Wallet (devnet)">
          <Row label="USDC balance" value={balances.data ? formatUsdcBase(balances.data.usdc) : '—'} />
          <Row label="Collateral" value={balances.data?.collateral ? formatUsdcBase(balances.data.collateral.balance) : formatUsdcBase(0n)} />
          {balances.data?.collateral && balances.data.collateral.locked > 0n && (
            <Row label="Locked in disputes" value={formatUsdcBase(balances.data.collateral.locked)} />
          )}
          {balances.error && <Text style={styles.error}>{balances.error}</Text>}
          <Button label="Refresh" variant="secondary" onPress={balances.reload} />
          <Text style={styles.label}>Collateral amount (USDC)</Text>
          <TextInput value={amount} onChangeText={setAmount} style={styles.input} keyboardType="decimal-pad" placeholder="0.00" />
          <Button label="Deposit collateral" variant="secondary" disabled={amountBase === null || !!tx.busy} onPress={() => void move('deposit')} />
          <Button
            label="Withdraw collateral"
            variant="secondary"
            disabled={amountBase === null || !!tx.busy || !balances.data?.collateral || amountBase > balances.data.collateral.available}
            onPress={() => void move('withdraw')}
          />
          <TxStatus {...tx} />
        </Card>
      )}

      <Card title="Reputation">
        <View style={styles.tierRow}>
          <TierBadge tier={tier} />
          <Text style={styles.muted}>Reputation scores (coming soon)</Text>
        </View>
      </Card>

      <Card title="Visitor">
        <Link href="/tourist-onboarding" asChild>
          <Button label="Tourist Mode" variant="secondary" />
        </Link>
        <Link href="/tipping-calculator" asChild>
          <Button label="Tipping calculator" variant="secondary" />
        </Link>
        <Link href="/safety" asChild>
          <Button label="Safety & buddy check-in" variant="secondary" />
        </Link>
      </Card>

      <Card title="Settings">
        <Button label="Manage passkey (coming soon)" variant="secondary" disabled />
        <Button label="Recovery email (coming soon)" variant="secondary" disabled />
        <Button label="Sign out" variant="danger" disabled={!session.signedIn} onPress={() => void session.signOut()} />
      </Card>

      <Text style={styles.footer}>Token (governance/yield) features deferred — see docs/alternatives/no-token-spec.md.</Text>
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
  heading: { fontSize: 24, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowLabel: { color: '#444' },
  rowValue: { fontWeight: '600' },
  label: { fontWeight: '600', marginTop: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 6, padding: 10, fontSize: 16 },
  tierRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  muted: { color: '#666' },
  error: { color: '#b00020', fontSize: 12 },
  footer: { fontSize: 11, color: '#888', marginTop: 16, textAlign: 'center' },
});
