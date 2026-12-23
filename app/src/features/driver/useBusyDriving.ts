import { useActiveRide, useLastDrive, useMe, useOffer } from '@/state';
import { underWay } from './underWay';

/** An offer or a ride under way fills the Drive page: there is one thing to do, so the tabs step aside. Same order as in Drive.tsx. */
export function useBusyDriving(): boolean {
  const me = useMe();
  const active = useActiveRide('driver');
  const over = useLastDrive();
  const ownRide = useActiveRide('rider');
  const offer = useOffer();
  if (!me?.onboarded) return false;
  if (active && underWay(active)) return true;
  return !over && !ownRide && me.mode === 'driver' && Boolean(offer);
}
