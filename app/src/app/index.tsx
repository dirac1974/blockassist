import { Redirect } from 'expo-router';
import { SignInFirst } from '@/features/account/SignInFirst';
import { useActiveRide, useMe } from '@/state';

/** Decides where a person lands: first visit, a ride under way, or the start page of their side. */
export default function Index() {
  const me = useMe();
  const riding = useActiveRide('rider');
  if (!me?.onboarded) return <SignInFirst />;
  if (me.mode === 'driver') return <Redirect href="/drive" />;
  return riding ? <Redirect href={{ pathname: '/ride/live/[id]', params: { id: riding.id } }} /> : <Redirect href="/ride" />;
}
