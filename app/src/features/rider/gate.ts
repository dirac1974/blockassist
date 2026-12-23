import type { Href } from 'expo-router';
import { useActiveRide, useMe } from '@/state';

export const livePath = (id: string): Href => ({ pathname: '/ride/live/[id]', params: { id } });
export const donePath = (id: string): Href => ({ pathname: '/ride/done/[id]', params: { id } });
export const receiptPath = (id: string): Href => ({ pathname: '/receipt/[id]', params: { id } });
export const problemPath = (id: string): Href => ({ pathname: '/problem/[id]', params: { id } });

/** Where somebody has to be instead of booking a ride: the welcome page, or the ride that is going on. */
export function useElsewhere(): Href | null {
  const me = useMe();
  const riding = useActiveRide('rider');
  if (!me?.onboarded) return '/welcome';
  return riding ? livePath(riding.id) : null;
}
