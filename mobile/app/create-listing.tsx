import { LISTING_FEE_USDC_BASE, MAX_TITLE_LEN } from '@blockassist/sdk';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { TxStatus } from '../components/TxStatus';
import { useTxAction } from '../hooks/useTxAction';
import { formatUsdcBase, parseUsdInput } from '../lib/money';
import { useSession } from '../lib/session';
import { saveListingDetails } from '../services/marketplace-data';

const MAX_DESCRIPTION = 1000;

export default function CreateListingScreen(): JSX.Element {
  const router = useRouter();
  const session = useSession();
  const tx = useTxAction();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceUsdc, setPriceUsdc] = useState('');
  const [city, setCity] = useState('');

  const priceBase = parseUsdInput(priceUsdc);
  const titleBytes = new TextEncoder().encode(title.trim()).length;
  const validTitle = title.trim().length > 2 && titleBytes <= MAX_TITLE_LEN;
  const validDescription = description.trim().length > 5 && description.length <= MAX_DESCRIPTION;
  const validCity = city.trim().length > 1;
  const formComplete = validTitle && validDescription && priceBase !== null && validCity;

  const post = async (): Promise<void> => {
    if (!session.actions || priceBase === null) return;
    const r = await tx.run(
      'Posting listing',
      () =>
        session.actions!.createListing({ title, description, city, priceUsdcBase: priceBase }, (row) =>
          saveListingDetails(session.data, row),
        ),
      (res) => res.signature,
    );
    if (r) router.replace(`/listing/${r.listing}`);
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card title="New listing">
        <Text style={styles.label}>Title (public, on-chain: keep it generic)</Text>
        <TextInput value={title} onChangeText={setTitle} style={styles.input} maxLength={MAX_TITLE_LEN} placeholder="What will you do?" />
        <Text style={styles.counter}>{titleBytes}/{MAX_TITLE_LEN}</Text>

        <Text style={styles.label}>Description</Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          style={[styles.input, styles.multiline]}
          multiline
          numberOfLines={4}
          maxLength={MAX_DESCRIPTION}
          placeholder="Time, place, what success looks like."
        />
        <Text style={styles.counter}>{description.length}/{MAX_DESCRIPTION}</Text>

        <Text style={styles.label}>Price (USDC)</Text>
        <TextInput value={priceUsdc} onChangeText={setPriceUsdc} style={styles.input} keyboardType="decimal-pad" placeholder="0.00" />
        {priceBase === null && priceUsdc.length > 0 && <Text style={styles.error}>Enter a positive USD amount (up to $100,000).</Text>}

        <Text style={styles.label}>City</Text>
        <TextInput value={city} onChangeText={setCity} style={styles.input} placeholder="e.g. Las Vegas" autoCapitalize="words" />

        {session.actions ? (
          <Button label={tx.busy ? 'Posting…' : 'Post listing'} onPress={() => void post()} disabled={!formComplete || !!tx.busy} />
        ) : (
          <Button label="Sign in to post" onPress={() => router.push('/sign-in')} />
        )}
        <TxStatus {...tx} />

        <Text style={styles.footnote}>
          A listing fee of {formatUsdcBase(LISTING_FEE_USDC_BASE)} is held by the listing and refunded when a customer&apos;s order is
          accepted. Only the title and price go on-chain; the description is stored privately for signed-in users and its hash goes on-chain.
        </Text>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  label: { fontWeight: '600', marginTop: 12, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 6, padding: 10, fontSize: 16 },
  multiline: { minHeight: 100, textAlignVertical: 'top' },
  counter: { fontSize: 11, color: '#888', textAlign: 'right' },
  error: { color: '#b00020', fontSize: 12 },
  footnote: { fontSize: 11, color: '#888', marginTop: 12 },
});
