import { View, Text, StyleSheet, Platform } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';

// Privy passkey sign-in lands in the mobile end-to-end phase; until then the
// button is disabled rather than pretending to sign the user in.
export default function SignInScreen(): JSX.Element {

  return (
    <View style={styles.container}>
      <Card title="Sign in">
        <Text style={styles.copy}>
          Sign in with a passkey. Your device's biometric unlock authorizes BlockAssist on this device only.
        </Text>
        <Button label="Sign in with passkey (coming soon)" disabled />
        <Text style={styles.footnote}>
          {Platform.OS === 'ios'
            ? 'Backed by iCloud Keychain.'
            : Platform.OS === 'android'
              ? 'Backed by Google Password Manager (or your chosen credential manager).'
              : 'Passkey support varies by platform.'}
        </Text>
      </Card>

      <Card title="Account recovery">
        <Text style={styles.copy}>
          If you lose your device, recovery options depend on the credential manager. Add a recovery email
          under Profile → Settings before this becomes an emergency.
        </Text>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  copy: { color: '#333', marginBottom: 8 },
  footnote: { fontSize: 12, color: '#666', marginTop: 8 },
});
