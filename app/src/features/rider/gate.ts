import type { Href } from 'expo-router';
import { useEffect } from 'react';
import type { Ride } from '@blockassist/core';
import { useActiveRide, useMe, useServices } from '@/state';
import { sideOf } from '../problem/sides';
import { useKeepPage } from '@/features/account/SignInFirst';
import { clearDraft } from './draft';
import { goingOn } from './rideStatus';

export const livePath = (id: string): Href => ({ pathname: '/ride/live/[id]', params: { id } });
export const donePath = (id: string): Href => ({ pathname: '/ride/done/[id]', params: { id } });
export const receiptPath = (id: string): Href => ({ pathname: '/receipt/[id]', params: { id } });
export const problemPath = (id: string): Href => ({ pathname: '/problem/[id]', params: { id } });

/** The page that says how things stand with a ride of the rider. */
export function ridePath(ride: Ride): Href {
  const { id, state } = ride;
  if (goingOn(ride)) return livePath(id);
  if (state === 'ended' || state === 'safety_hold') return donePath(id);
  if (state === 'agreeing' || state === 'panel') return problemPath(id);
  return receiptPath(id);
}

/** These pages are the rider's. Somebody who drove this ride, and has its address, belongs on their own side. */
export function useDriversPage(ride: Ride | null): Href | null {
  const me = useMe();
  if (!ride || sideOf(ride, me?.id) === 'rider') return null;
  return goingOn(ride) ? '/drive' : '/drive/earnings';
}

/** Where somebody has to be instead of booking a ride: the welcome page, or the ride that is going on. */
export function useElsewhere(): Href | null {
  const me = useMe();
  const riding = useActiveRide('rider');
  const { signIn } = useServices();
  const nobody = !me?.onboarded;
  useKeepPage(nobody);
  const erased = nobody && !signIn.returning(); // right after "Start over" the tab with "Where to?" is still there, behind the page
  useEffect(() => { if (erased) clearDraft(); }, [erased]);
  if (nobody) return '/welcome';
  return riding ? livePath(riding.id) : null;
}
