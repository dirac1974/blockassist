import { Linking, StyleSheet, Text } from 'react-native';
import { explorerTxUrl } from '../lib/solana';

export function TxStatus({ busy, error, lastSignature }: { busy: string | null; error: string | null; lastSignature: string | null }): JSX.Element | null {
  if (busy) return <Text style={styles.busy}>{busy}… approve in your wallet and wait for confirmation.</Text>;
  if (error) return <Text style={styles.error}>{error}</Text>;
  if (lastSignature) {
    return (
      <Text style={styles.ok} onPress={() => void Linking.openURL(explorerTxUrl(lastSignature))}>
        Confirmed: {lastSignature.slice(0, 8)}… (view on explorer)
      </Text>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  busy: { color: '#555', fontSize: 12, marginTop: 6 },
  error: { color: '#b00020', fontSize: 12, marginTop: 6 },
  ok: { color: '#1b5e20', fontSize: 12, marginTop: 6, textDecorationLine: 'underline' },
});
