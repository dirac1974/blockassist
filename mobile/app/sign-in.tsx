import { useLoginWithEmail } from '@privy-io/expo';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { errorText } from '../hooks/useResource';
import { useSession } from '../lib/session';

// Privy email one-time code. Privy creates the embedded Solana wallet on first login; the session
// provider then exchanges the Privy token for a Supabase session and links the wallet.
function EmailSignIn(): JSX.Element {
  const router = useRouter();
  const { sendCode, loginWithCode, state } = useLoginWithEmail();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = state.status === 'sending-code' || state.status === 'submitting-code';

  const send = async (): Promise<void> => {
    setError(null);
    try {
      await sendCode({ email: email.trim() });
      setSent(true);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const verify = async (): Promise<void> => {
    setError(null);
    try {
      await loginWithCode({ code: code.trim(), email: email.trim() });
      router.back();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Card title="Sign in">
      <Text style={styles.copy}>We email you a one-time code. A BlockAssist wallet (Solana devnet) is created for you.</Text>
      <TextInput
        value={email}
        onChangeText={setEmail}
        style={styles.input}
        placeholder="you@example.com"
        autoCapitalize="none"
        keyboardType="email-address"
        editable={!sent}
      />
      {!sent ? (
        <Button label={busy ? 'Sending…' : 'Email me a code'} onPress={() => void send()} disabled={busy || !email.includes('@')} />
      ) : (
        <>
          <TextInput value={code} onChangeText={setCode} style={styles.input} placeholder="6-digit code" keyboardType="number-pad" />
          <Button label={busy ? 'Signing in…' : 'Sign in'} onPress={() => void verify()} disabled={busy || code.trim().length < 6} />
          <Button label="Use another email" variant="secondary" onPress={() => setSent(false)} />
        </>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </Card>
  );
}

export default function SignInScreen(): JSX.Element {
  const session = useSession();
  return (
    <View style={styles.container}>
      {session.privyConfigured ? (
        session.signedIn ? (
          <Card title="Signed in">
            <Text style={styles.copy}>{session.email ?? 'Signed in'}</Text>
          </Card>
        ) : (
          <EmailSignIn />
        )
      ) : (
        <Card title="Sign in unavailable">
          <Text style={styles.copy}>This build has no Privy app id (EXPO_PUBLIC_PRIVY_APP_ID). Browsing works; ordering needs sign-in.</Text>
        </Card>
      )}
      <Card title="Passkeys">
        <Button label="Sign in with passkey (coming soon)" disabled />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, gap: 12 },
  copy: { color: '#333', marginBottom: 8 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 6, padding: 10, fontSize: 16, marginBottom: 6 },
  error: { color: '#b00020', fontSize: 12, marginTop: 6 },
});
