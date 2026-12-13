// Polyfills first: web3.js, Anchor (via the SDK), supabase-js and Privy read these globals at load.
import '../lib/polyfills';
import { Stack } from 'expo-router';
import { SessionProvider } from '../lib/session';
// Side-effect import: defines the safety background task at bundle start so a
// headless background-fetch launch finds it.
import '../services/safety-background';

export default function RootLayout(): JSX.Element {
  return (
    <SessionProvider>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ presentation: 'modal', title: 'Sign in' }} />
        <Stack.Screen name="create-listing" options={{ presentation: 'modal', title: 'New listing' }} />
        <Stack.Screen name="listing/[id]" options={{ title: 'Listing' }} />
        <Stack.Screen name="order/[id]" options={{ title: 'Order' }} />
        <Stack.Screen name="zones" options={{ title: 'Demand zones' }} />
        <Stack.Screen name="tourist-onboarding" options={{ presentation: 'modal', title: 'Tourist Mode' }} />
        <Stack.Screen name="safety" options={{ title: 'Safety' }} />
        <Stack.Screen name="tipping-calculator" options={{ title: 'Tipping calculator' }} />
        <Stack.Screen name="safety-contacts" options={{ title: 'Emergency contacts' }} />
        <Stack.Screen name="events" options={{ title: 'Las Vegas events' }} />
      </Stack>
    </SessionProvider>
  );
}
