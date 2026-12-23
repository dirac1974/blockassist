import type { Href } from 'expo-router';
import { useEffect } from 'react';
import { useActiveRide, useMe } from '@/state';
import { clearDraft } from './draft';

export const livePath = (id: string): Href => ({ pathname: '/ride/live/[id]', params: { id } });
export const donePath = (id: string): Href => ({ pathname: '/ride/done/[id]', params: { id } });
export const receiptPath = (id: string): Href => ({ pathname: '/receipt/[id]', params: { id } });
export const problemPath = (id: string): Href => ({ pathname: '/problem/[id]', params: { id } });

/** Where somebody has to be instead of booking a ride: the welcome page, or the ride that is going on. */
export function useElsewhere(): Href | null {
  const me = useMe();
  const riding = useActiveRide('rider');
  const nobody = !me?.onboarded; // also right after "Start over": the tab with "Where to?" is still there, behind the page
  useEffect(() => { if (nobody) clearDraft(); }, [nobody]);
  if (nobody) return '/welcome';
  return riding ? livePath(riding.id) : null;
}
